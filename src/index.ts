import "dotenv/config";
import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { initDb } from "./db/index.js";
import authRoutes from "./routes/auth.js";
import subscriptionRoutes from "./routes/subscription.js";
import adminRoutes from "./routes/admin.js";
import { createIpRateLimitMiddleware } from "./utils/ip-rate-limit.js";
import { adminIpWhitelistMiddleware } from "./middleware/admin-ip-whitelist.js";
import { getApiEndpointsPayload } from "./utils/api-endpoints.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const publicDir = path.resolve(__dirname, "..", "public");
const portalHtmlPath = path.join(publicDir, "portal.html");
const adminPanelHtmlPath = path.join(publicDir, "admin-panel.html");
const adminPanelPath = config.admin.panelPath;

const app = express();

function validateProductionConfig(): void {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) return;

  if ((config.security.insecureJwtSecrets as readonly string[]).includes(config.jwt.secret)) {
    console.error(
      "[Auth Server] FATAL: JWT_SECRET must be set to a secure random value in production (NODE_ENV=production)",
    );
    process.exit(1);
  }

  if (config.admin.panelPath === "/__admin__/") {
    console.warn(
      "[Auth Server] WARNING: ADMIN_PANEL_PATH is default /__admin__/ — set a random path in production",
    );
  }
}

function readHtml(filePath: string): string {
  return fs.readFileSync(filePath, "utf-8");
}

function sendPortal(_req: express.Request, res: express.Response): void {
  try {
    res.type("html").send(readHtml(portalHtmlPath));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).send("Error loading page: " + msg);
  }
}

function sendAdminPanel(_req: express.Request, res: express.Response): void {
  try {
    res.type("html").send(readHtml(adminPanelHtmlPath));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).send("Error loading admin panel: " + msg);
  }
}

if (config.security.requireHttps) {
  app.use((req, res, next) => {
    const proto = req.headers["x-forwarded-proto"];
    if (req.secure || proto === "https" || req.path === "/health") {
      next();
      return;
    }
    res.status(403).json({ code: "HTTPS_REQUIRED", message: "请使用 HTTPS 访问" });
  });
}

app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

/** 客户端主备 API 线路（无敏感信息，供 ClashWin 自动拉取与切换） */
app.get("/public/endpoints.json", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(getApiEndpointsPayload());
});

// 公网根路径：中性门户页（不暴露管理后台）
app.get("/", sendPortal);

// 隐藏路径：管理后台 UI（路径见 install-info.env 的 ADMIN_PANEL_PATH）
const adminBase = adminPanelPath.replace(/\/+$/, "") || "/__admin__";
app.get([adminBase, `${adminBase}/`], sendAdminPanel);

// 禁止直接访问旧入口与静态泄露
app.get(["/index.html", "/admin-panel.html"], (_req, res) => {
  res.status(404).type("html").send("<!DOCTYPE html><title>404</title><p>Not Found</p>");
});

app.get("/auth/captcha", createIpRateLimitMiddleware("auth_captcha", config.ipRate.captcha));
app.post("/auth/login", createIpRateLimitMiddleware("auth_login", config.ipRate.login));
app.post("/auth/sms/send", createIpRateLimitMiddleware("auth_sms_send", config.ipRate.smsSend));
app.post("/auth/sms/login", createIpRateLimitMiddleware("auth_sms_login", config.ipRate.smsLogin));
app.post("/admin/login", createIpRateLimitMiddleware("admin_login", config.ipRate.adminLogin));

app.use("/auth", authRoutes);
app.use("/subscription", subscriptionRoutes);
app.use("/admin", adminIpWhitelistMiddleware, adminRoutes);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[Auth Server] Unhandled error:", err);
  if (!res.headersSent) {
    res.status(500).json({
      code: "SERVER_ERROR",
      message: err instanceof Error ? err.message : "服务器内部错误",
    });
  }
});

async function start() {
  validateProductionConfig();
  await initDb();
  app.listen(config.port, config.bindHost, () => {
    console.log(`[Auth Server] http://${config.bindHost}:${config.port}`);
    console.log(`  公网门户:   http://localhost:${config.port}/`);
    console.log(`  管理后台:   http://localhost:${config.port}${adminPanelPath}`);
    console.log(`  Web 初始化: ${config.admin.disableWebAdminInit ? "已关闭（请用安装脚本管理管理员）" : "开启"}`);
    console.log(`\n  用户端 API: /auth/*  /subscription/*`);
    console.log(`  管理 API:   /admin/*`);
  });
}

start().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[Auth Server] 启动失败:", err);
  if (msg.includes("ECONNREFUSED") && msg.includes("3306")) {
    console.error(`
[提示] 无法连接 MySQL。请确认 Docker MySQL 已启动并已执行 npm run db:init
`);
  }
  process.exit(1);
});
