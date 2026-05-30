import crypto from "node:crypto";
import { nanoid } from "nanoid";
import svgCaptcha from "svg-captcha";
import { config } from "../config.js";
import * as db from "../db/index.js";

export type CaptchaIssueResult = {
  captchaId: string;
  image: string;
  expiresIn: number;
};

export type CaptchaVerifyFail = {
  ok: false;
  code: "CAPTCHA_REQUIRED" | "CAPTCHA_EXPIRED" | "CAPTCHA_INVALID";
  message: string;
};

export type CaptchaVerifyOk = { ok: true };

function hashAnswer(answer: string): string {
  return crypto.createHash("sha256").update(answer.trim().toLowerCase()).digest("hex");
}

function normalizeUserAnswer(input: string): string {
  return input.replace(/\s+/g, "").trim();
}

/** 生成算术图形验证码（svg-captcha math 模式，抗简单 OCR） */
export async function issueCaptcha(ip?: string): Promise<CaptchaIssueResult> {
  const { expireSeconds, mathMin, mathMax } = config.captcha;
  await db.purgeExpiredCaptchaChallenges();

  const captcha = svgCaptcha.createMathExpr({
    mathMin,
    mathMax,
    mathOperator: "+-",
    noise: 3,
    color: true,
    background: "#f4f6f8",
    width: 140,
    height: 48,
    fontSize: 52,
  });

  const captchaId = nanoid(24);
  const expiresAt = Math.floor(Date.now() / 1000) + expireSeconds;
  await db.saveCaptchaChallenge({
    id: captchaId,
    answerHash: hashAnswer(captcha.text),
    ip: ip ?? null,
    expiresAt,
  });

  const svgBase64 = Buffer.from(captcha.data, "utf8").toString("base64");
  return {
    captchaId,
    image: `data:image/svg+xml;base64,${svgBase64}`,
    expiresIn: expireSeconds,
  };
}

export async function verifyCaptchaChallenge(
  captchaId: string | undefined,
  userAnswer: string | undefined,
): Promise<CaptchaVerifyOk | CaptchaVerifyFail> {
  const id = captchaId?.trim();
  const answer = normalizeUserAnswer(userAnswer ?? "");

  if (!id || !answer) {
    return { ok: false, code: "CAPTCHA_REQUIRED", message: "请填写图形验证码" };
  }

  const row = await db.getCaptchaChallenge(id);
  const now = Math.floor(Date.now() / 1000);

  if (!row || row.used_at != null) {
    return { ok: false, code: "CAPTCHA_EXPIRED", message: "图形验证码已失效，请点击图片刷新" };
  }
  if (row.expires_at < now) {
    await db.deleteCaptchaChallenge(id);
    return { ok: false, code: "CAPTCHA_EXPIRED", message: "图形验证码已过期，请刷新后重试" };
  }

  await db.markCaptchaChallengeUsed(id);

  const expected = row.answer_hash;
  const actual = hashAnswer(answer);
  const valid =
    expected === actual ||
    (Number.isFinite(Number(answer)) && hashAnswer(String(Number(answer))) === expected);

  if (!valid) {
    return { ok: false, code: "CAPTCHA_INVALID", message: "图形验证码错误" };
  }

  return { ok: true };
}

export function sendCaptchaError(res: import("express").Response, fail: CaptchaVerifyFail): void {
  const status = fail.code === "CAPTCHA_REQUIRED" ? 400 : 400;
  res.status(status).json({ code: fail.code, message: fail.message });
}
