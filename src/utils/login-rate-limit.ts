import { config } from "../config.js";
import * as db from "../db/index.js";

export type LoginGuardFail = {
  ok: false;
  code: "LOGIN_LOCKED";
  message: string;
  retryAfter: number;
};

export type LoginGuardOk = { ok: true };

export function loginScope(prefix: string, value: string): string {
  return `${prefix}:${value}`;
}

export function buildLoginScopes(prefix: string, value: string, ip?: string): string[] {
  const scopes = [loginScope(prefix, value)];
  if (ip) scopes.push(loginScope("ip", ip));
  return scopes;
}

export async function assertLoginNotLocked(scopeKeys: string[]): Promise<LoginGuardOk | LoginGuardFail> {
  const now = Math.floor(Date.now() / 1000);
  for (const key of scopeKeys) {
    const row = await db.getLoginLockout(key);
    if (row && row.locked_until > now) {
      const retryAfter = row.locked_until - now;
      const minutes = Math.max(1, Math.ceil(retryAfter / 60));
      return {
        ok: false,
        code: "LOGIN_LOCKED",
        message: `登录失败次数过多，请 ${minutes} 分钟后再试`,
        retryAfter,
      };
    }
  }
  return { ok: true };
}

export async function recordLoginFailures(scopeKeys: string[]): Promise<void> {
  const { maxFailures, lockoutSeconds } = config.login;
  for (const key of scopeKeys) {
    await db.incrementLoginFailure(key, maxFailures, lockoutSeconds);
  }
}

export async function clearLoginFailures(scopeKeys: string[]): Promise<void> {
  await db.clearLoginLockouts(scopeKeys);
}

export function sendLoginLocked(res: import("express").Response, fail: LoginGuardFail): void {
  res.status(429).json({
    code: fail.code,
    message: fail.message,
    retry_after: fail.retryAfter,
  });
}
