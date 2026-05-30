import type { Request, Response, NextFunction } from "express";
import { config } from "../config.js";
import { clientIp } from "../utils/client-ip.js";

const LOCALHOST_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function normalizeIp(ip: string | undefined): string | undefined {
  if (!ip) return undefined;
  if (ip.startsWith("::ffff:")) return ip.slice(7);
  return ip;
}

function isAllowedAdminIp(ip: string | undefined): boolean {
  const whitelist = config.admin.ipWhitelist;
  if (whitelist.length === 0) return true;
  const normalized = normalizeIp(ip);
  if (!normalized) return false;
  if (whitelist.includes("*")) return true;
  if (LOCALHOST_IPS.has(normalized)) {
    return whitelist.some((entry) => LOCALHOST_IPS.has(entry) || entry === "127.0.0.1" || entry === "localhost");
  }
  return whitelist.includes(normalized);
}

/** 管理后台路由 IP 白名单（空列表表示不限制） */
export function adminIpWhitelistMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (isAllowedAdminIp(clientIp(req))) {
    next();
    return;
  }
  res.status(403).json({ code: "ADMIN_IP_FORBIDDEN", message: "当前 IP 无权访问管理后台" });
}
