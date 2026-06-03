import type { RowDataPacket } from "mysql2/promise";
import { query, queryOne, execute, n } from "./pool.js";
import {
  parseSubscribeBackups,
  serializeSubscribeBackups,
} from "./subscribe-urls.js";

export { initDb, closeDb } from "./pool.js";
export { collectUserSubscribeUrls, SUBSCRIBE_BACKUP_SLOTS } from "./subscribe-urls.js";

const USER_SELECT =
  "SELECT id, phone, email, subscribe_url, subscribe_url_backups, password_hash, admin_password_plain, password_updated_at, status, created_at, updated_at FROM users";

interface UserRow extends RowDataPacket {
  id: number;
  phone: string | null;
  email: string | null;
  subscribe_url: string | null;
  subscribe_url_backups: string | null;
  password_hash: string | null;
  admin_password_plain: string | null;
  password_updated_at: number | null;
  status: string;
  created_at: number;
  updated_at: number | null;
}

interface SessionRow extends RowDataPacket {
  id: number;
  user_id: number;
  token_id: string;
  device_id: string;
  login_method: string;
  created_at: number;
}

interface SubscriptionRow extends RowDataPacket {
  id: number;
  user_id: number;
  plan_type: string;
  start_at: number;
  expire_at: number;
  status: string;
  created_at: number;
  updated_at: number;
}

interface RechargeLogRow extends RowDataPacket {
  id: number;
  user_id: number;
  admin_id: number;
  days_added: number;
  amount: number | string;
  remark: string | null;
  created_at: number;
}

interface AdminRow extends RowDataPacket {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  created_at: number;
}

interface LoginLockoutDbRow extends RowDataPacket {
  fail_count: number;
  locked_until: number;
}

interface SmsCodeRow extends RowDataPacket {
  code: string;
  expires_at: number;
}

interface EmailCodeRow extends RowDataPacket {
  code: string;
  expires_at: number;
}

interface CountRow extends RowDataPacket {
  c: number;
}

interface VerificationSendRow extends RowDataPacket {
  created_at: number;
}

interface MinTimeRow extends RowDataPacket {
  min_time: number | null;
}

interface RefreshTokenDbRow extends RowDataPacket {
  id: number;
  user_id: number;
  token_hash: string;
  device_id: string | null;
  expires_at: number;
  revoked_at: number | null;
}

interface CaptchaChallengeDbRow extends RowDataPacket {
  answer_hash: string;
  expires_at: number;
  used_at: number | null;
}

export type User = {
  id: number;
  phone: string | null;
  email: string | null;
  subscribe_url: string | null;
  subscribe_url_backups: string[];
  password_hash: string | null;
  admin_password_plain: string | null;
  password_updated_at: number | null;
  status: string;
  created_at: number;
  updated_at: number;
};

export type Session = {
  id: number;
  user_id: number;
  token_id: string;
  device_id: string;
  login_method: string;
  created_at: number;
};

export type Subscription = {
  id: number;
  user_id: number;
  plan_type: string;
  start_at: number;
  expire_at: number;
  status: string;
  created_at: number;
  updated_at: number;
};

export type RechargeLog = {
  id: number;
  user_id: number;
  admin_id: number;
  days_added: number;
  amount: number;
  remark: string | null;
  created_at: number;
};

export type Admin = {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  created_at: number;
};

function rowToUser(row: UserRow): User {
  return {
    id: n(row.id),
    phone: row.phone ?? null,
    email: row.email ?? null,
    subscribe_url: row.subscribe_url ?? null,
    subscribe_url_backups: parseSubscribeBackups(row.subscribe_url_backups),
    password_hash: row.password_hash ?? null,
    admin_password_plain: row.admin_password_plain ?? null,
    password_updated_at: row.password_updated_at != null ? n(row.password_updated_at) : null,
    status: row.status || "active",
    created_at: n(row.created_at),
    updated_at: row.updated_at != null ? n(row.updated_at) : n(row.created_at),
  };
}

function rowToSession(row: SessionRow): Session {
  return {
    id: n(row.id),
    user_id: n(row.user_id),
    token_id: row.token_id,
    device_id: row.device_id,
    login_method: row.login_method || "sms",
    created_at: n(row.created_at),
  };
}

function rowToSubscription(row: SubscriptionRow): Subscription {
  return {
    id: n(row.id),
    user_id: n(row.user_id),
    plan_type: row.plan_type,
    start_at: n(row.start_at),
    expire_at: n(row.expire_at),
    status: row.status,
    created_at: n(row.created_at),
    updated_at: n(row.updated_at),
  };
}

function rowToRechargeLog(row: RechargeLogRow): RechargeLog {
  return {
    id: n(row.id),
    user_id: n(row.user_id),
    admin_id: n(row.admin_id),
    days_added: n(row.days_added),
    amount: n(row.amount),
    remark: row.remark ?? null,
    created_at: n(row.created_at),
  };
}

function rowToAdmin(row: AdminRow): Admin {
  return {
    id: n(row.id),
    username: row.username,
    password_hash: row.password_hash,
    role: row.role,
    created_at: n(row.created_at),
  };
}

export async function findUserByPhone(phone: string): Promise<User | undefined> {
  const row = await queryOne<UserRow>(`${USER_SELECT} WHERE phone = ?`, [phone]);
  return row ? rowToUser(row) : undefined;
}

export async function findUserByEmail(email: string): Promise<User | undefined> {
  const row = await queryOne<UserRow>(`${USER_SELECT} WHERE email = ?`, [email]);
  return row ? rowToUser(row) : undefined;
}

export async function createUser(phone: string, registrationIp?: string): Promise<User> {
  if (registrationIp) {
    await execute("INSERT INTO users (phone, registration_ip) VALUES (?, ?)", [
      phone,
      registrationIp,
    ]);
  } else {
    await execute("INSERT INTO users (phone) VALUES (?)", [phone]);
  }
  return (await findUserByPhone(phone))!;
}

/** 管理员创建账户：手机号、邮箱至少一项 + 密码 */
export async function createUserByAdmin(params: {
  phone: string | null;
  email: string | null;
  passwordHash: string;
  adminPasswordPlain: string;
}): Promise<User> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    `INSERT INTO users (phone, email, password_hash, admin_password_plain, password_updated_at, status, updated_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      params.phone,
      params.email,
      params.passwordHash,
      params.adminPasswordPlain,
      now,
      now,
      now,
    ],
  );
  if (params.phone) return (await findUserByPhone(params.phone))!;
  return (await findUserByEmail(params.email!))!;
}

export async function findOrCreateUser(
  phone: string,
  registrationIp?: string,
): Promise<{ user: User; created: boolean }> {
  const existing = await findUserByPhone(phone);
  if (existing) return { user: existing, created: false };
  return { user: await createUser(phone, registrationIp), created: true };
}

export async function countUsersRegisteredFromIpSince(
  ip: string,
  sinceTs: number,
): Promise<number> {
  const row = await queryOne<CountRow>(
    "SELECT COUNT(*) AS c FROM users WHERE registration_ip = ? AND created_at >= ?",
    [ip, sinceTs],
  );
  return n(row?.c);
}

export async function userHasKnownDevice(userId: number, deviceId: string): Promise<boolean> {
  if (!deviceId || deviceId === "unknown") return true;
  const row = await queryOne<RowDataPacket>(
    "SELECT 1 FROM sessions WHERE user_id = ? AND device_id = ? LIMIT 1",
    [userId, deviceId],
  );
  return row != null;
}

export async function createSession(
  userId: number,
  tokenId: string,
  deviceId: string,
  loginMethod: string = "sms",
): Promise<void> {
  await execute(
    "INSERT INTO sessions (user_id, token_id, device_id, login_method) VALUES (?, ?, ?, ?)",
    [userId, tokenId, deviceId, loginMethod],
  );
}

export async function deleteAllSessionsForUser(userId: number): Promise<void> {
  await execute("DELETE FROM sessions WHERE user_id = ?", [userId]);
}

export async function invalidateOtherSessions(
  userId: number,
  currentTokenId: string,
): Promise<void> {
  await execute("DELETE FROM sessions WHERE user_id = ? AND token_id != ?", [
    userId,
    currentTokenId,
  ]);
}

export async function findSessionByTokenId(tokenId: string): Promise<Session | undefined> {
  const row = await queryOne<SessionRow>(
    "SELECT id, user_id, token_id, device_id, login_method, created_at FROM sessions WHERE token_id = ?",
    [tokenId],
  );
  return row ? rowToSession(row) : undefined;
}

export async function deleteSession(tokenId: string): Promise<void> {
  await execute("DELETE FROM sessions WHERE token_id = ?", [tokenId]);
}

export async function saveSmsCode(
  phone: string,
  code: string,
  expiresAt: number,
): Promise<void> {
  await execute("INSERT INTO sms_codes (phone, code, expires_at) VALUES (?, ?, ?)", [
    phone,
    code,
    expiresAt,
  ]);
}

export async function getLatestSmsCode(
  phone: string,
): Promise<{ code: string; expires_at: number } | undefined> {
  const row = await queryOne<SmsCodeRow>(
    "SELECT code, expires_at FROM sms_codes WHERE phone = ? ORDER BY id DESC LIMIT 1",
    [phone],
  );
  return row ? { code: row.code, expires_at: n(row.expires_at) } : undefined;
}

export async function invalidateSmsCodes(phone: string): Promise<void> {
  await execute("DELETE FROM sms_codes WHERE phone = ?", [phone]);
}

export type LoginLockoutRow = {
  fail_count: number;
  locked_until: number;
};

export async function getLoginLockout(scopeKey: string): Promise<LoginLockoutRow | undefined> {
  const row = await queryOne<LoginLockoutDbRow>(
    "SELECT fail_count, locked_until FROM login_lockouts WHERE scope_key = ?",
    [scopeKey],
  );
  if (!row) return undefined;
  return {
    fail_count: n(row.fail_count),
    locked_until: n(row.locked_until),
  };
}

export async function clearLoginLockouts(scopeKeys: string[]): Promise<void> {
  if (scopeKeys.length === 0) return;
  for (const key of scopeKeys) {
    await execute("DELETE FROM login_lockouts WHERE scope_key = ?", [key]);
  }
}

export async function incrementLoginFailure(
  scopeKey: string,
  maxFailures: number,
  lockoutSeconds: number,
): Promise<LoginLockoutRow> {
  const now = Math.floor(Date.now() / 1000);
  const existing = await getLoginLockout(scopeKey);

  let failCount = existing?.fail_count ?? 0;
  let lockedUntil = existing?.locked_until ?? 0;

  if (lockedUntil > now) {
    return { fail_count: failCount, locked_until: lockedUntil };
  }

  if (lockedUntil > 0 && lockedUntil <= now) {
    failCount = 0;
    lockedUntil = 0;
  }

  failCount += 1;
  if (failCount >= maxFailures) {
    lockedUntil = now + lockoutSeconds;
  }

  if (existing) {
    await execute(
      "UPDATE login_lockouts SET fail_count = ?, locked_until = ?, updated_at = ? WHERE scope_key = ?",
      [failCount, lockedUntil, now, scopeKey],
    );
  } else {
    await execute(
      "INSERT INTO login_lockouts (scope_key, fail_count, locked_until, updated_at) VALUES (?, ?, ?, ?)",
      [scopeKey, failCount, lockedUntil, now],
    );
  }

  return { fail_count: failCount, locked_until: lockedUntil };
}

export async function getLatestSmsSendTime(phone: string): Promise<number | null> {
  return getLastVerificationSendTime("sms", phone);
}

export async function saveEmailCode(
  email: string,
  code: string,
  expiresAt: number,
  purpose: string = "bind_email",
): Promise<void> {
  await execute("INSERT INTO email_codes (email, code, purpose, expires_at) VALUES (?, ?, ?, ?)", [
    email,
    code,
    purpose,
    expiresAt,
  ]);
}

export async function getLatestEmailCode(
  email: string,
  purpose: string,
): Promise<{ code: string; expires_at: number } | undefined> {
  const row = await queryOne<EmailCodeRow>(
    "SELECT code, expires_at FROM email_codes WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1",
    [email, purpose],
  );
  return row ? { code: row.code, expires_at: n(row.expires_at) } : undefined;
}

export async function logVerificationSend(
  channel: "sms" | "email",
  target: string,
  purpose: string,
  ip?: string,
): Promise<void> {
  await execute(
    "INSERT INTO verification_send_logs (channel, target, purpose, ip) VALUES (?, ?, ?, ?)",
    [channel, target, purpose, ip ?? null],
  );
}

export async function getLastVerificationSendTime(
  channel: "sms" | "email",
  target: string,
): Promise<number | null> {
  const row = await queryOne<VerificationSendRow>(
    "SELECT created_at FROM verification_send_logs WHERE channel = ? AND target = ? ORDER BY id DESC LIMIT 1",
    [channel, target],
  );
  return row ? n(row.created_at) : null;
}

export async function countVerificationSends(
  channel: "sms" | "email",
  target: string,
  sinceUnix: number,
): Promise<number> {
  const row = await queryOne<CountRow>(
    "SELECT COUNT(*) AS c FROM verification_send_logs WHERE channel = ? AND target = ? AND created_at >= ?",
    [channel, target, sinceUnix],
  );
  return n(row?.c);
}

export async function bindEmailAndPassword(
  userId: number,
  email: string,
  passwordHash: string,
): Promise<User | undefined> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE users SET email = ?, password_hash = ?, admin_password_plain = NULL, password_updated_at = ?, updated_at = ? WHERE id = ?",
    [email, passwordHash, now, now, userId],
  );
  return findUserById(userId);
}

export async function updateUserPassword(userId: number, passwordHash: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE users SET password_hash = ?, admin_password_plain = NULL, password_updated_at = ?, updated_at = ? WHERE id = ?",
    [passwordHash, now, now, userId],
  );
}

export async function adminResetUserPassword(
  userId: number,
  passwordHash: string,
  adminPasswordPlain: string,
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE users SET password_hash = ?, admin_password_plain = ?, password_updated_at = ?, updated_at = ? WHERE id = ?",
    [passwordHash, adminPasswordPlain, now, now, userId],
  );
}

export async function deleteUserById(userId: number): Promise<boolean> {
  const result = await execute("DELETE FROM users WHERE id = ?", [userId]);
  return result.affectedRows > 0;
}

export async function setUserStatus(
  userId: number,
  status: "active" | "disabled",
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute("UPDATE users SET status = ?, updated_at = ? WHERE id = ?", [status, now, userId]);
}

export async function countActiveSubscriptions(now: number): Promise<number> {
  const row = await queryOne<CountRow>(
    "SELECT COUNT(*) AS c FROM subscriptions WHERE expire_at > ? AND status = 'active'",
    [now],
  );
  return n(row?.c);
}

export async function searchUsers(
  limit: number,
  offset: number,
  search: string,
): Promise<User[]> {
  const q = search.trim();
  let sql = USER_SELECT;
  const params: (string | number)[] = [];
  if (q) {
    if (/^\d+$/.test(q)) {
      sql += " WHERE id = ? OR phone LIKE ? OR email LIKE ?";
      params.push(parseInt(q, 10), `%${q}%`, `%${q}%`);
    } else {
      sql += " WHERE phone LIKE ? OR email LIKE ?";
      params.push(`%${q}%`, `%${q}%`);
    }
  }
  sql += " ORDER BY id DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);
  const rows = await query<UserRow[]>(sql, params);
  return rows.map(rowToUser);
}

export async function getSubscriptionByUserId(
  userId: number,
): Promise<Subscription | undefined> {
  const row = await queryOne<SubscriptionRow>(
    "SELECT id, user_id, plan_type, start_at, expire_at, status, created_at, updated_at FROM subscriptions WHERE user_id = ?",
    [userId],
  );
  return row ? rowToSubscription(row) : undefined;
}

export async function createSubscription(
  userId: number,
  expireAt: number,
  planType: string = "monthly",
): Promise<Subscription> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "INSERT INTO subscriptions (user_id, plan_type, start_at, expire_at, status) VALUES (?, ?, ?, ?, ?)",
    [userId, planType, now, expireAt, "active"],
  );
  return (await getSubscriptionByUserId(userId))!;
}

export async function updateSubscriptionExpireAt(
  userId: number,
  expireAt: number,
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute("UPDATE subscriptions SET expire_at = ?, updated_at = ? WHERE user_id = ?", [
    expireAt,
    now,
    userId,
  ]);
}

/** 将用户会员到期日设为指定时间（不叠加，以该时间为准） */
export async function setUserSubscriptionExpireAt(
  userId: number,
  expireAt: number,
): Promise<Subscription> {
  const existing = await getSubscriptionByUserId(userId);
  if (existing) {
    await updateSubscriptionExpireAt(userId, expireAt);
    return (await getSubscriptionByUserId(userId))!;
  }
  return createSubscription(userId, expireAt, "monthly");
}

export async function extendSubscription(
  userId: number,
  daysToAdd: number,
): Promise<Subscription> {
  const existing = await getSubscriptionByUserId(userId);
  const now = Math.floor(Date.now() / 1000);
  const secondsToAdd = daysToAdd * 24 * 60 * 60;

  if (existing) {
    const baseTime = existing.expire_at > now ? existing.expire_at : now;
    const newExpireAt = baseTime + secondsToAdd;
    await updateSubscriptionExpireAt(userId, newExpireAt);
    return (await getSubscriptionByUserId(userId))!;
  }
  const expireAt = now + secondsToAdd;
  return createSubscription(userId, expireAt, "monthly");
}

export async function createRechargeLog(
  userId: number,
  adminId: number,
  daysAdded: number,
  amount: number = 0,
  remark: string | null = null,
): Promise<void> {
  await execute(
    "INSERT INTO recharge_logs (user_id, admin_id, days_added, amount, remark) VALUES (?, ?, ?, ?, ?)",
    [userId, adminId, daysAdded, amount, remark],
  );
}

export async function getRechargeLogs(
  limit: number = 100,
  offset: number = 0,
): Promise<RechargeLog[]> {
  const rows = await query<RechargeLogRow[]>(
    "SELECT id, user_id, admin_id, days_added, amount, remark, created_at FROM recharge_logs ORDER BY id DESC LIMIT ? OFFSET ?",
    [limit, offset],
  );
  return rows.map(rowToRechargeLog);
}

export async function getRechargeLogsByUserId(userId: number): Promise<RechargeLog[]> {
  const rows = await query<RechargeLogRow[]>(
    "SELECT id, user_id, admin_id, days_added, amount, remark, created_at FROM recharge_logs WHERE user_id = ? ORDER BY id DESC",
    [userId],
  );
  return rows.map(rowToRechargeLog);
}

export async function findAdminByUsername(username: string): Promise<Admin | undefined> {
  const row = await queryOne<AdminRow>(
    "SELECT id, username, password_hash, role, created_at FROM admins WHERE username = ?",
    [username],
  );
  return row ? rowToAdmin(row) : undefined;
}

export async function findAdminById(id: number): Promise<Admin | undefined> {
  const row = await queryOne<AdminRow>(
    "SELECT id, username, password_hash, role, created_at FROM admins WHERE id = ?",
    [id],
  );
  return row ? rowToAdmin(row) : undefined;
}

export async function createAdmin(
  username: string,
  passwordHash: string,
  role: string = "admin",
): Promise<Admin> {
  await execute("INSERT INTO admins (username, password_hash, role) VALUES (?, ?, ?)", [
    username,
    passwordHash,
    role,
  ]);
  return (await findAdminByUsername(username))!;
}

export async function listAdmins(): Promise<Admin[]> {
  const rows = await query<AdminRow[]>(
    "SELECT id, username, password_hash, role, created_at FROM admins ORDER BY id ASC",
  );
  return rows.map(rowToAdmin);
}

export async function countAdmins(): Promise<number> {
  const row = await queryOne<CountRow>("SELECT COUNT(*) AS c FROM admins");
  return n(row?.c);
}

export async function deleteAdminByUsername(username: string): Promise<boolean> {
  const result = await execute("DELETE FROM admins WHERE username = ?", [username]);
  return result.affectedRows > 0;
}

export async function updateAdminPassword(username: string, passwordHash: string): Promise<boolean> {
  const result = await execute("UPDATE admins SET password_hash = ? WHERE username = ?", [
    passwordHash,
    username,
  ]);
  return result.affectedRows > 0;
}

export async function getAllUsers(limit: number = 100, offset: number = 0): Promise<User[]> {
  return searchUsers(limit, offset, "");
}

export async function getUserCount(): Promise<number> {
  const row = await queryOne<CountRow>("SELECT COUNT(*) AS c FROM users");
  return n(row?.c);
}

export async function findUserById(id: number): Promise<User | undefined> {
  const row = await queryOne<UserRow>(`${USER_SELECT} WHERE id = ?`, [id]);
  return row ? rowToUser(row) : undefined;
}

export async function setUserSubscribeUrls(
  userId: number,
  subscribeUrl: string | null,
  backups: string[] = [],
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE users SET subscribe_url = ?, subscribe_url_backups = ?, updated_at = ? WHERE id = ?",
    [subscribeUrl, serializeSubscribeBackups(backups), now, userId],
  );
}

/** @deprecated 使用 setUserSubscribeUrls */
export async function setUserSubscribeUrl(
  userId: number,
  subscribeUrl: string | null,
): Promise<void> {
  await setUserSubscribeUrls(userId, subscribeUrl, []);
}

export async function logIpRateEvent(scope: string, ip: string): Promise<void> {
  await execute("INSERT INTO ip_rate_events (scope, ip) VALUES (?, ?)", [scope, ip]);
}

export async function countIpRateEvents(
  scope: string,
  ip: string,
  sinceTs: number,
): Promise<number> {
  const row = await queryOne<CountRow>(
    "SELECT COUNT(*) AS c FROM ip_rate_events WHERE scope = ? AND ip = ? AND created_at >= ?",
    [scope, ip, sinceTs],
  );
  return n(row?.c);
}

export async function getOldestIpRateEventTime(
  scope: string,
  ip: string,
  sinceTs: number,
): Promise<number | null> {
  const row = await queryOne<MinTimeRow>(
    "SELECT MIN(created_at) AS min_time FROM ip_rate_events WHERE scope = ? AND ip = ? AND created_at >= ?",
    [scope, ip, sinceTs],
  );
  const value = row?.min_time;
  return value == null ? null : n(value);
}

export async function insertLoginAuditLog(params: {
  event_type: string;
  account_masked: string | null;
  ip: string | null;
  user_agent: string | null;
  device_id: string | null;
  user_id: number | null;
  success: number;
  reason_code: string | null;
  is_new_device: number;
}): Promise<void> {
  await execute(
    `INSERT INTO login_audit_logs (
      event_type, account_masked, ip, user_agent, device_id, user_id,
      success, reason_code, is_new_device
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.event_type,
      params.account_masked,
      params.ip,
      params.user_agent,
      params.device_id,
      params.user_id,
      params.success,
      params.reason_code,
      params.is_new_device,
    ],
  );
}

export type RefreshTokenRow = {
  id: number;
  user_id: number;
  token_hash: string;
  device_id: string | null;
  expires_at: number;
  revoked_at: number | null;
};

export async function createRefreshTokenRecord(params: {
  userId: number;
  tokenHash: string;
  deviceId: string;
  expiresAt: number;
}): Promise<void> {
  await execute(
    "INSERT INTO refresh_tokens (user_id, token_hash, device_id, expires_at) VALUES (?, ?, ?, ?)",
    [params.userId, params.tokenHash, params.deviceId || null, params.expiresAt],
  );
}

export async function findRefreshTokenByHash(
  tokenHash: string,
): Promise<RefreshTokenRow | undefined> {
  const row = await queryOne<RefreshTokenDbRow>(
    "SELECT id, user_id, token_hash, device_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?",
    [tokenHash],
  );
  if (!row) return undefined;
  return {
    id: n(row.id),
    user_id: n(row.user_id),
    token_hash: row.token_hash,
    device_id: row.device_id ?? null,
    expires_at: n(row.expires_at),
    revoked_at: row.revoked_at != null ? n(row.revoked_at) : null,
  };
}

export async function revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
    [now, tokenHash],
  );
}

export async function revokeAllRefreshTokensForUser(userId: number): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute(
    "UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL",
    [now, userId],
  );
}

export type CaptchaChallengeRow = {
  answer_hash: string;
  expires_at: number;
  used_at: number | null;
};

export async function saveCaptchaChallenge(params: {
  id: string;
  answerHash: string;
  ip: string | null;
  expiresAt: number;
}): Promise<void> {
  await execute(
    "INSERT INTO captcha_challenges (id, answer_hash, ip, expires_at) VALUES (?, ?, ?, ?)",
    [params.id, params.answerHash, params.ip, params.expiresAt],
  );
}

export async function getCaptchaChallenge(id: string): Promise<CaptchaChallengeRow | undefined> {
  const row = await queryOne<CaptchaChallengeDbRow>(
    "SELECT answer_hash, expires_at, used_at FROM captcha_challenges WHERE id = ?",
    [id],
  );
  if (!row) return undefined;
  return {
    answer_hash: row.answer_hash,
    expires_at: n(row.expires_at),
    used_at: row.used_at != null ? n(row.used_at) : null,
  };
}

export async function markCaptchaChallengeUsed(id: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute("UPDATE captcha_challenges SET used_at = ? WHERE id = ?", [now, id]);
}

export async function deleteCaptchaChallenge(id: string): Promise<void> {
  await execute("DELETE FROM captcha_challenges WHERE id = ?", [id]);
}

export async function purgeExpiredCaptchaChallenges(): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await execute("DELETE FROM captcha_challenges WHERE expires_at < ?", [now]);
}
