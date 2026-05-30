import * as db from "../db/index.js";

export type LoginAuditEvent =
  | "user_password"
  | "user_sms"
  | "admin"
  | "token_refresh";

export function maskAccount(account: string): string {
  const trimmed = account.trim();
  if (!trimmed) return "";
  if (trimmed.includes("@")) {
    const [local, domain] = trimmed.split("@");
    if (!domain) return trimmed;
    const head = local.slice(0, Math.min(2, local.length));
    return `${head}***@${domain}`;
  }
  if (/^1\d{10}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
  }
  if (trimmed.length <= 2) return "*".repeat(trimmed.length);
  return `${trimmed.slice(0, 2)}***`;
}

export function logLoginAudit(params: {
  eventType: LoginAuditEvent;
  account?: string;
  ip?: string;
  userAgent?: string;
  deviceId?: string;
  success: boolean;
  reasonCode?: string;
  userId?: number;
  isNewDevice?: boolean;
}): void {
  void (async () => {
    try {
      await db.insertLoginAuditLog({
        event_type: params.eventType,
        account_masked: params.account ? maskAccount(params.account) : null,
        ip: params.ip ?? null,
        user_agent: params.userAgent?.slice(0, 512) ?? null,
        device_id: params.deviceId?.slice(0, 128) ?? null,
        success: params.success ? 1 : 0,
        reason_code: params.reasonCode ?? null,
        user_id: params.userId ?? null,
        is_new_device: params.isNewDevice ? 1 : 0,
      });
    } catch (err) {
      console.error("[Auth Server] login audit failed:", err);
    }
  })();
}

export function getUserAgent(req: { headers: Record<string, unknown> }): string | undefined {
  const ua = req.headers["user-agent"];
  return typeof ua === "string" ? ua : undefined;
}
