import { Router, type Request, type Response } from "express";
import { config } from "../config.js";
import * as db from "../db/index.js";
import { authMiddleware } from "../middleware/auth.js";
import type { JwtPayload } from "../utils/session-token.js";
import { issueUserToken, refreshUserAccessToken, revokeRefreshToken, toPublicUser } from "../utils/session-token.js";
import {
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone,
  parseAccount,
  validatePasswordStrength,
} from "../utils/identity.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { checkVerificationRateLimit } from "../utils/rate-limit.js";
import {
  assertLoginNotLocked,
  buildLoginScopes,
  clearLoginFailures,
  recordLoginFailures,
  sendLoginLocked,
} from "../utils/login-rate-limit.js";
import { clientIp } from "../utils/client-ip.js";
import { logLoginAudit, getUserAgent } from "../utils/login-audit.js";
import { issueCaptcha, verifyCaptchaChallenge, sendCaptchaError } from "../utils/captcha.js";
import { sendSmsCode } from "../services/sms.js";
import { sendEmailCode } from "../services/email.js";

const router: Router = Router();
const { sms: smsConfig, email: emailConfig } = config;

function passwordLoginScopes(parsed: { type: string; value: string }, ip?: string): string[] {
  return buildLoginScopes(`pwd:${parsed.type}`, parsed.value, ip);
}

/** 获取图形验证码（发短信用） */
router.get("/captcha", async (req: Request, res: Response) => {
  const issued = await issueCaptcha(clientIp(req));
  res.json({
    captcha_id: issued.captchaId,
    image: issued.image,
    expires_in: issued.expiresIn,
  });
});

/** 发送短信验证码 */
router.post("/sms/send", async (req: Request, res: Response) => {
  const phone = normalizePhone((req.body?.phone as string) ?? "");
  const captchaId = (req.body?.captcha_id as string) ?? "";
  const captchaCode = (req.body?.captcha_code as string) ?? "";

  const captchaCheck = await verifyCaptchaChallenge(captchaId, captchaCode);
  if (!captchaCheck.ok) {
    sendCaptchaError(res, captchaCheck);
    return;
  }

  if (!phone || !isValidPhone(phone)) {
    res.status(400).json({ code: "INVALID_PHONE", message: "手机号格式不正确" });
    return;
  }

  const ip = clientIp(req);
  const lockGuard = await assertLoginNotLocked(buildLoginScopes("sms", phone, ip));
  if (!lockGuard.ok) {
    sendLoginLocked(res, lockGuard);
    return;
  }

  const rate = await checkVerificationRateLimit("sms", phone, "login", ip);
  if (!rate.ok) {
    res.status(429).json({ code: rate.code, message: rate.message });
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = Math.floor(Date.now() / 1000);
  await db.saveSmsCode(phone, code, now + smsConfig.codeExpireSeconds);

  const result = await sendSmsCode(phone, code);
  if (!result.success) {
    res.status(500).json({ code: "SMS_FAILED", message: result.message ?? "发送失败" });
    return;
  }
  res.json({ success: true, message: "验证码已发送", expireIn: smsConfig.codeExpireSeconds });
});

/** 手机号+验证码登录 */
router.post("/sms/login", async (req: Request, res: Response) => {
  const phone = normalizePhone((req.body?.phone as string) ?? "");
  const code = (req.body?.code as string) ?? "";
  const deviceId = (req.body?.device_id as string) ?? "";

  if (!phone || !code) {
    res.status(400).json({ code: "INVALID_INPUT", message: "手机号和验证码不能为空" });
    return;
  }

  const ip = clientIp(req);
  const scopes = buildLoginScopes("sms", phone, ip);
  const lockGuard = await assertLoginNotLocked(scopes);
  if (!lockGuard.ok) {
    sendLoginLocked(res, lockGuard);
    return;
  }

  const record = await db.getLatestSmsCode(phone);
  const now = Math.floor(Date.now() / 1000);
  if (!record || record.expires_at < now) {
    res.status(400).json({ code: "CODE_EXPIRED", message: "验证码已过期，请重新获取" });
    return;
  }
  if (record.code !== code) {
    await recordLoginFailures(scopes);
    await db.invalidateSmsCodes(phone);
    logLoginAudit({
      eventType: "user_sms",
      account: phone,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      reasonCode: "CODE_INVALID",
    });
    res.status(400).json({ code: "CODE_INVALID", message: "验证码错误" });
    return;
  }

  await clearLoginFailures(scopes);

  const existingUser = await db.findUserByPhone(phone);
  if (!existingUser && ip) {
    const registrationsToday = await db.countUsersRegisteredFromIpSince(ip, now - 86400);
    if (registrationsToday >= config.registration.dailyIpLimit) {
      logLoginAudit({
        eventType: "user_sms",
        account: phone,
        ip,
        userAgent: getUserAgent(req),
        deviceId,
        success: false,
        reasonCode: "REGISTRATION_LIMIT",
      });
      res.status(429).json({
        code: "REGISTRATION_LIMIT",
        message: "该 IP 今日新用户注册次数已达上限，请明天再试或联系管理员",
      });
      return;
    }
  }

  const { user, created } = await db.findOrCreateUser(phone, ip);
  const isNewDevice = !(await db.userHasKnownDevice(user.id, deviceId));
  try {
    const tokens = await issueUserToken(user, deviceId, "sms");
    logLoginAudit({
      eventType: "user_sms",
      account: phone,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: true,
      userId: user.id,
      isNewDevice: isNewDevice && !created,
      reasonCode: created ? "REGISTER" : isNewDevice ? "NEW_DEVICE" : undefined,
    });
    res.json(tokens);
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string };
    logLoginAudit({
      eventType: "user_sms",
      account: phone,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      userId: user.id,
      reasonCode: err.code ?? "USER_DISABLED",
    });
    res.status(403).json({ code: err.code ?? "USER_DISABLED", message: err.message ?? "账户已禁用" });
  }
});

/** 手机或邮箱 + 密码登录 */
router.post("/login", async (req: Request, res: Response) => {
  const account = (req.body?.account as string) ?? "";
  const password = (req.body?.password as string) ?? "";
  const deviceId = (req.body?.device_id as string) ?? "";

  if (!account || !password) {
    res.status(400).json({ code: "INVALID_INPUT", message: "账号和密码不能为空" });
    return;
  }

  const parsed = parseAccount(account);
  if (!parsed) {
    res.status(400).json({ code: "INVALID_INPUT", message: "请输入正确的手机号或邮箱" });
    return;
  }

  const ip = clientIp(req);
  const scopes = passwordLoginScopes(parsed, ip);
  const lockGuard = await assertLoginNotLocked(scopes);
  if (!lockGuard.ok) {
    sendLoginLocked(res, lockGuard);
    return;
  }

  const user =
    parsed.type === "phone"
      ? await db.findUserByPhone(parsed.value)
      : await db.findUserByEmail(parsed.value);

  if (!user || !user.password_hash) {
    await recordLoginFailures(scopes);
    logLoginAudit({
      eventType: "user_password",
      account: parsed.value,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      reasonCode: "INVALID_CREDENTIALS",
    });
    res.status(401).json({ code: "INVALID_CREDENTIALS", message: "账号或密码错误" });
    return;
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    await recordLoginFailures(scopes);
    logLoginAudit({
      eventType: "user_password",
      account: parsed.value,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      userId: user.id,
      reasonCode: "INVALID_CREDENTIALS",
    });
    res.status(401).json({ code: "INVALID_CREDENTIALS", message: "账号或密码错误" });
    return;
  }

  await clearLoginFailures(scopes);
  const isNewDevice = !(await db.userHasKnownDevice(user.id, deviceId));
  try {
    const tokens = await issueUserToken(user, deviceId, "password");
    logLoginAudit({
      eventType: "user_password",
      account: parsed.value,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: true,
      userId: user.id,
      isNewDevice,
      reasonCode: isNewDevice ? "NEW_DEVICE" : undefined,
    });
    res.json(tokens);
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string };
    logLoginAudit({
      eventType: "user_password",
      account: parsed.value,
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      userId: user.id,
      reasonCode: err.code ?? "USER_DISABLED",
    });
    res.status(403).json({ code: err.code ?? "USER_DISABLED", message: err.message ?? "账户已禁用" });
  }
});

/** 发送邮箱验证码（绑定邮箱） */
router.post("/email/send", authMiddleware, async (req: Request, res: Response) => {
  const payload = (req as Request & { user: JwtPayload }).user;
  const user = await db.findUserById(payload.userId);
  if (!user) {
    res.status(404).json({ code: "USER_NOT_FOUND", message: "用户不存在" });
    return;
  }
  if (user.email) {
    res.status(409).json({ code: "EMAIL_ALREADY_BOUND", message: "已绑定邮箱" });
    return;
  }

  const email = normalizeEmail((req.body?.email as string) ?? "");
  if (!isValidEmail(email)) {
    res.status(400).json({ code: "INVALID_EMAIL", message: "邮箱格式不正确" });
    return;
  }

  const existing = await db.findUserByEmail(email);
  if (existing && existing.id !== user.id) {
    res.status(409).json({ code: "EMAIL_ALREADY_BOUND", message: "该邮箱已被其他账号使用" });
    return;
  }

  const rate = await checkVerificationRateLimit("email", email, "bind_email", clientIp(req));
  if (!rate.ok) {
    res.status(429).json({ code: rate.code, message: rate.message });
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = Math.floor(Date.now() / 1000);
  await db.saveEmailCode(email, code, now + emailConfig.codeExpireSeconds, "bind_email");

  const result = await sendEmailCode(email, code, "bind_email");
  if (!result.success) {
    res.status(500).json({ code: "EMAIL_FAILED", message: result.message ?? "发送失败" });
    return;
  }
  res.json({ success: true, message: "验证码已发送", expireIn: emailConfig.codeExpireSeconds });
});

/** 绑定邮箱并设置密码 */
router.post("/email/bind", authMiddleware, async (req: Request, res: Response) => {
  const payload = (req as Request & { user: JwtPayload }).user;
  const user = await db.findUserById(payload.userId);
  if (!user) {
    res.status(404).json({ code: "USER_NOT_FOUND", message: "用户不存在" });
    return;
  }
  if (user.email) {
    res.status(409).json({ code: "EMAIL_ALREADY_BOUND", message: "已绑定邮箱" });
    return;
  }

  const email = normalizeEmail((req.body?.email as string) ?? "");
  const code = (req.body?.code as string) ?? "";
  const password = (req.body?.password as string) ?? "";
  const passwordConfirm = (req.body?.password_confirm as string) ?? "";

  if (!email || !code || !password) {
    res.status(400).json({ code: "INVALID_INPUT", message: "邮箱、验证码和密码不能为空" });
    return;
  }
  if (password !== passwordConfirm) {
    res.status(400).json({ code: "INVALID_INPUT", message: "两次密码不一致" });
    return;
  }
  const pwdErr = validatePasswordStrength(password);
  if (pwdErr) {
    res.status(400).json({ code: "INVALID_INPUT", message: pwdErr });
    return;
  }

  const record = await db.getLatestEmailCode(email, "bind_email");
  const now = Math.floor(Date.now() / 1000);
  if (!record || record.expires_at < now) {
    res.status(400).json({ code: "CODE_EXPIRED", message: "验证码已过期" });
    return;
  }
  if (record.code !== code) {
    res.status(400).json({ code: "CODE_INVALID", message: "验证码错误" });
    return;
  }

  const existing = await db.findUserByEmail(email);
  if (existing && existing.id !== user.id) {
    res.status(409).json({ code: "EMAIL_ALREADY_BOUND", message: "该邮箱已被占用" });
    return;
  }

  const passwordHash = await hashPassword(password);
  const updated = await db.bindEmailAndPassword(user.id, email, passwordHash);
  if (!updated) {
    res.status(500).json({ code: "INTERNAL", message: "绑定失败" });
    return;
  }

  res.json({ success: true, user: toPublicUser(updated) });
});

/** 修改密码 */
router.post("/password/change", authMiddleware, async (req: Request, res: Response) => {
  const payload = (req as Request & { user: JwtPayload }).user;
  const user = await db.findUserById(payload.userId);
  if (!user || !user.password_hash) {
    res.status(403).json({ code: "PASSWORD_NOT_SET", message: "尚未设置密码" });
    return;
  }

  const oldPassword = (req.body?.old_password as string) ?? "";
  const newPassword = (req.body?.new_password as string) ?? "";
  const newPasswordConfirm = (req.body?.new_password_confirm as string) ?? "";

  if (!oldPassword || !newPassword) {
    res.status(400).json({ code: "INVALID_INPUT", message: "请填写完整" });
    return;
  }
  if (newPassword !== newPasswordConfirm) {
    res.status(400).json({ code: "INVALID_INPUT", message: "两次新密码不一致" });
    return;
  }
  const pwdErr = validatePasswordStrength(newPassword);
  if (pwdErr) {
    res.status(400).json({ code: "INVALID_INPUT", message: pwdErr });
    return;
  }

  const ok = await verifyPassword(oldPassword, user.password_hash);
  if (!ok) {
    res.status(401).json({ code: "INVALID_CREDENTIALS", message: "原密码错误" });
    return;
  }

  const passwordHash = await hashPassword(newPassword);
  await db.updateUserPassword(user.id, passwordHash);
  await db.revokeAllRefreshTokensForUser(user.id);
  res.json({ success: true, message: "密码已更新，请重新登录" });
});

/** 刷新 access token */
router.post("/refresh", async (req: Request, res: Response) => {
  const refreshToken = (req.body?.refresh_token as string) ?? "";
  const deviceId = (req.body?.device_id as string) ?? "";
  const ip = clientIp(req);

  if (!refreshToken) {
    res.status(400).json({ code: "INVALID_INPUT", message: "refresh_token 不能为空" });
    return;
  }

  try {
    const tokens = await refreshUserAccessToken(refreshToken, deviceId);
    logLoginAudit({
      eventType: "token_refresh",
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: true,
      userId: tokens.user.id,
    });
    res.json(tokens);
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string };
    logLoginAudit({
      eventType: "token_refresh",
      ip,
      userAgent: getUserAgent(req),
      deviceId,
      success: false,
      reasonCode: err.code ?? "REFRESH_TOKEN_INVALID",
    });
    res.status(401).json({
      code: err.code ?? "REFRESH_TOKEN_INVALID",
      message: err.message ?? "登录已失效，请重新登录",
    });
  }
});

router.get("/me", authMiddleware, async (req: Request, res: Response) => {
  const payload = (req as Request & { user: JwtPayload }).user;
  const user = await db.findUserById(payload.userId);
  if (!user) {
    res.status(401).json({ code: "USER_NOT_FOUND", message: "用户不存在" });
    return;
  }
  res.json({ user: toPublicUser(user) });
});

router.post("/logout", authMiddleware, async (req: Request, res: Response) => {
  const payload = (req as Request & { user: JwtPayload }).user;
  const refreshToken = (req.body?.refresh_token as string) ?? "";
  await db.deleteSession(payload.tokenId);
  if (refreshToken) {
    await revokeRefreshToken(refreshToken);
  }
  res.json({ success: true });
});

export default router;
