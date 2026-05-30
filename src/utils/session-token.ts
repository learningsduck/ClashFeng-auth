import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { nanoid } from "nanoid";
import { config } from "../config.js";
import * as db from "../db/index.js";
import type { User } from "../db/index.js";
import { expiresInToSeconds } from "./jwt-expires.js";

export type JwtPayload = { tokenId: string; userId: number; phone?: string };

export type PublicUser = {
  id: number;
  phone: string | null;
  email: string | null;
  has_password: boolean;
  email_bound: boolean;
  status: string;
};

export type IssuedUserTokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
  user: PublicUser;
};

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    phone: user.phone,
    email: user.email,
    has_password: Boolean(user.password_hash),
    email_bound: Boolean(user.email),
    status: user.status,
  };
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function issueUserToken(
  user: User,
  deviceId: string,
  loginMethod: "sms" | "password",
): Promise<IssuedUserTokens> {
  if (user.status === "disabled") {
    throw Object.assign(new Error("账户已禁用"), { code: "USER_DISABLED" });
  }
  const tokenId = nanoid(32);
  const safeDeviceId = deviceId || "unknown";
  await db.createSession(user.id, tokenId, safeDeviceId, loginMethod);
  await db.invalidateOtherSessions(user.id, tokenId);

  const payload: JwtPayload = {
    tokenId,
    userId: user.id,
    phone: user.phone ?? undefined,
  };
  const accessExpiresIn = config.jwt.accessExpiresIn as jwt.SignOptions["expiresIn"];
  const accessToken = jwt.sign(payload, config.jwt.secret, { expiresIn: accessExpiresIn });
  const expiresIn = expiresInToSeconds(config.jwt.accessExpiresIn);

  const rawRefreshToken = nanoid(48);
  const refreshExpiresIn = expiresInToSeconds(config.jwt.refreshExpiresIn);
  const refreshExpiresAt = Math.floor(Date.now() / 1000) + refreshExpiresIn;
  await db.createRefreshTokenRecord({
    userId: user.id,
    tokenHash: hashRefreshToken(rawRefreshToken),
    deviceId: safeDeviceId,
    expiresAt: refreshExpiresAt,
  });

  return {
    access_token: accessToken,
    refresh_token: rawRefreshToken,
    expires_in: expiresIn,
    refresh_expires_in: refreshExpiresIn,
    user: toPublicUser(user),
  };
}

export async function refreshUserAccessToken(
  rawRefreshToken: string,
  deviceId: string,
): Promise<IssuedUserTokens> {
  const tokenHash = hashRefreshToken(rawRefreshToken);
  const record = await db.findRefreshTokenByHash(tokenHash);
  const now = Math.floor(Date.now() / 1000);

  if (!record || record.revoked_at != null || record.expires_at < now) {
    throw Object.assign(new Error("refresh token 无效或已过期"), { code: "REFRESH_TOKEN_INVALID" });
  }

  const user = await db.findUserById(record.user_id);
  if (!user) {
    throw Object.assign(new Error("用户不存在"), { code: "USER_NOT_FOUND" });
  }
  if (user.status === "disabled") {
    throw Object.assign(new Error("账户已禁用"), { code: "USER_DISABLED" });
  }

  if (deviceId && record.device_id && record.device_id !== deviceId && deviceId !== "unknown") {
    throw Object.assign(new Error("设备不匹配"), { code: "DEVICE_MISMATCH" });
  }

  await db.revokeRefreshTokenByHash(tokenHash);
  return issueUserToken(user, deviceId || record.device_id || "unknown", "password");
}

export async function revokeRefreshToken(rawRefreshToken: string): Promise<void> {
  await db.revokeRefreshTokenByHash(hashRefreshToken(rawRefreshToken));
}
