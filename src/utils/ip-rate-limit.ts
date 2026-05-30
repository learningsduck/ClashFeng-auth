import type { Request, Response, NextFunction } from "express";
import * as db from "../db/index.js";
import { clientIp } from "./client-ip.js";

export type IpRateLimitConfig = {
  maxRequests: number;
  windowSeconds: number;
};

export type IpRateLimitFail = {
  ok: false;
  code: "IP_RATE_LIMIT";
  message: string;
  retryAfter: number;
};

export type IpRateLimitOk = { ok: true };

export async function checkIpRateLimit(
  scope: string,
  ip: string | undefined,
  limits: IpRateLimitConfig,
): Promise<IpRateLimitOk | IpRateLimitFail> {
  if (!ip) return { ok: true };

  const now = Math.floor(Date.now() / 1000);
  const since = now - limits.windowSeconds;
  const count = await db.countIpRateEvents(scope, ip, since);
  if (count >= limits.maxRequests) {
    const oldest = await db.getOldestIpRateEventTime(scope, ip, since);
    const retryAfter = oldest != null ? Math.max(1, oldest + limits.windowSeconds - now) : limits.windowSeconds;
    const minutes = Math.max(1, Math.ceil(retryAfter / 60));
    return {
      ok: false,
      code: "IP_RATE_LIMIT",
      message: `请求过于频繁，请 ${minutes} 分钟后再试`,
      retryAfter,
    };
  }

  await db.logIpRateEvent(scope, ip);
  return { ok: true };
}

export function sendIpRateLimited(res: Response, fail: IpRateLimitFail): void {
  res.status(429).json({
    code: fail.code,
    message: fail.message,
    retry_after: fail.retryAfter,
  });
}

export function createIpRateLimitMiddleware(scope: string, limits: IpRateLimitConfig) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const result = await checkIpRateLimit(scope, clientIp(req), limits);
    if (!result.ok) {
      sendIpRateLimited(res, result);
      return;
    }
    next();
  };
}
