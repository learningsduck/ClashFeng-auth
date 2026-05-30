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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 找到 public 目录 - tsx 运行时 __dirname 是 src/，所以需要返回一层到 auth-server/
const publicDir = path.resolve(__dirname, "..", "public");
console.log("[Debug] __dirname:", __dirname);
console.log("[Debug] publicDir:", publicDir);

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

  if (config.adminInitSecret === "clash-verge-admin-init-2024") {
    console.warn("[Auth Server] WARNING: ADMIN_INIT_SECRET is still using the default value");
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

// 测试路由
app.get("/test", (_req, res) => {
  res.send("<h1>Test OK!</h1>");
});

// 根路径返回 index.html
app.get("/", (_req, res) => {
  try {
    const indexPath = path.join(publicDir, "index.html");
    console.log("[Debug] Reading:", indexPath);
    console.log("[Debug] File exists:", fs.existsSync(indexPath));
    const html = fs.readFileSync(indexPath, "utf-8");
    console.log("[Debug] HTML length:", html.length);
    res.type("html").send(html);
  } catch (err: any) {
    console.error("[Debug] Error:", err);
    res.status(500).send("Error loading admin panel: " + err.message);
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

// IP 全局限流（登录相关接口）
app.get("/auth/captcha", createIpRateLimitMiddleware("auth_captcha", config.ipRate.captcha));
app.post("/auth/login", createIpRateLimitMiddleware("auth_login", config.ipRate.login));
app.post("/auth/sms/send", createIpRateLimitMiddleware("auth_sms_send", config.ipRate.smsSend));
app.post("/auth/sms/login", createIpRateLimitMiddleware("auth_sms_login", config.ipRate.smsLogin));
app.post("/admin/login", createIpRateLimitMiddleware("admin_login", config.ipRate.adminLogin));

// API 路由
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

// 静态文件服务 - 管理后台的其他资源
app.use(express.static(publicDir));

async function start() {
  validateProductionConfig();
  await initDb();
  app.listen(config.port, () => {
    console.log(`[Auth Server] http://localhost:${config.port}`);
    console.log(`\n  管理后台: http://localhost:${config.port}/`);
    console.log(`\n  用户端 API:`);
    console.log(`  - GET  /auth/captcha           获取图形验证码`);
    console.log(`  - POST /auth/sms/send        发送短信验证码`);
    console.log(`  - POST /auth/sms/login       手机号+验证码登录`);
    console.log(`  - POST /auth/login           手机/邮箱+密码登录`);
    console.log(`  - POST /auth/email/send      发送邮箱验证码(绑定)`);
    console.log(`  - POST /auth/email/bind      绑定邮箱并设密码`);
    console.log(`  - POST /auth/password/change 修改密码`);
    console.log(`  - GET  /auth/me              校验 token / 当前用户`);
    console.log(`  - POST /auth/logout          登出`);
    console.log(`  - POST /auth/refresh         刷新 access token`);
    console.log(`  - GET  /subscription         获取会员订阅状态`);
    console.log(`  - GET  /subscription/check   检查会员是否有效`);
    console.log(`  - GET  /subscription/history 充值记录`);
    console.log(`  - GET  /subscription/url    获取订阅链接`);
    console.log(`\n  管理后台 API:`);
    console.log(`  - POST /admin/init           初始化管理员（需 secret_key）`);
    console.log(`  - POST /admin/login          管理员登录`);
    console.log(`  - GET  /admin/me             当前管理员信息`);
    console.log(`  - GET  /admin/stats          统计`);
    console.log(`  - POST /admin/users          添加用户（手机/邮箱至少一项+密码）`);
    console.log(`  - GET  /admin/users          用户列表`);
    console.log(`  - PATCH /admin/users/:id/status  禁用/启用`);
    console.log(`  - POST /admin/users/:id/logout-all 强制下线`);
    console.log(`  - GET  /admin/users/:id      用户详情`);
    console.log(`  - POST /admin/recharge       为用户充值`);
    console.log(`  - GET  /admin/recharge-logs  充值记录`);
    console.log(`  - POST /admin/set-subscribe-url 设置用户订阅链接`);
    console.log(`  - GET  /admin/subscription-pool     订阅汇总列表`);
    console.log(`  - POST /admin/subscription-pool     添加汇总订阅`);
    console.log(`  - POST /admin/subscription-pool/:id/assign  分配订阅给用户`);
  });
}

start().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[Auth Server] 启动失败:", err);
  if (msg.includes("ECONNREFUSED") && msg.includes("3306")) {
    console.error(`
[提示] 无法连接 MySQL（127.0.0.1:3306）。
  1. 若已安装 Docker：在本仓库根目录执行
       docker compose up -d
     等待约 20 秒后执行 npm run db:init，再 npm run dev
  2. 若本机已装 MySQL：在 .env 中配置 MYSQL_*，并创建库 clashwin_auth
  3. 参考 .env.example 中的 MySQL 说明
`);
  }
  process.exit(1);
});
