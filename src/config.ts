/**
 * 从环境变量读取配置，开发时可用 .env 文件（需自行安装 dotenv 或手动加载）
 */
function env(key: string, defaultValue?: string): string {
  const v = process.env[key] ?? defaultValue;
  if (v === undefined) throw new Error(`Missing env: ${key}`);
  return v;
}

function envOptional(key: string, defaultValue: string): string {
  return process.env[key] ?? defaultValue;
}

/** 统一为 /segment/ 形式，便于 Express 路由匹配 */
export function normalizeAdminPanelPath(raw: string): string {
  let p = raw.trim();
  if (!p.startsWith("/")) p = `/${p}`;
  if (!p.endsWith("/")) p = `${p}/`;
  return p;
}

export const config = {
  port: parseInt(envOptional("PORT", "3001"), 10),
  /** 生产默认仅本机，由 Nginx 反代；开发可用 BIND_HOST=0.0.0.0 */
  bindHost: envOptional(
    "BIND_HOST",
    process.env.NODE_ENV === "production" ? "127.0.0.1" : "0.0.0.0",
  ),
  jwt: {
    secret: envOptional("JWT_SECRET", "dev-secret-change-in-production"),
    accessExpiresIn: envOptional("JWT_ACCESS_EXPIRES_IN", envOptional("JWT_EXPIRES_IN", "7d")),
    refreshExpiresIn: envOptional("JWT_REFRESH_EXPIRES_IN", "30d"),
  },
  sms: {
    codeExpireSeconds: parseInt(envOptional("SMS_CODE_EXPIRE_SECONDS", "300"), 10),
    sendIntervalSeconds: parseInt(envOptional("SMS_SEND_INTERVAL_SECONDS", "30"), 10),
    provider: envOptional("SMS_PROVIDER", "mock"), // mock | aliyun | tencent
  },
  email: {
    codeExpireSeconds: parseInt(envOptional("EMAIL_CODE_EXPIRE_SECONDS", "900"), 10),
    provider: envOptional("EMAIL_PROVIDER", "mock"), // mock | smtp
    smtp: {
      host: envOptional("SMTP_HOST", ""),
      port: parseInt(envOptional("SMTP_PORT", "465"), 10),
      user: envOptional("SMTP_USER", ""),
      pass: envOptional("SMTP_PASS", ""),
      from: envOptional("SMTP_FROM", ""),
    },
  },
  verification: {
    sendIntervalSeconds: parseInt(envOptional("VERIFICATION_SEND_INTERVAL_SECONDS", "30"), 10),
    hourlyLimit: parseInt(envOptional("VERIFICATION_HOURLY_LIMIT", "10"), 10),
    dailyLimit: parseInt(envOptional("VERIFICATION_DAILY_LIMIT", "20"), 10),
  },
  login: {
    maxFailures: parseInt(envOptional("LOGIN_MAX_FAILURES", "5"), 10),
    lockoutSeconds: parseInt(envOptional("LOGIN_LOCKOUT_SECONDS", "900"), 10),
  },
  ipRate: {
    login: {
      maxRequests: parseInt(envOptional("IP_RATE_LOGIN_MAX", "30"), 10),
      windowSeconds: parseInt(envOptional("IP_RATE_LOGIN_WINDOW", "900"), 10),
    },
    captcha: {
      maxRequests: parseInt(envOptional("IP_RATE_CAPTCHA_MAX", "60"), 10),
      windowSeconds: parseInt(envOptional("IP_RATE_CAPTCHA_WINDOW", "900"), 10),
    },
    smsSend: {
      maxRequests: parseInt(envOptional("IP_RATE_SMS_SEND_MAX", "20"), 10),
      windowSeconds: parseInt(envOptional("IP_RATE_SMS_SEND_WINDOW", "3600"), 10),
    },
    smsLogin: {
      maxRequests: parseInt(envOptional("IP_RATE_SMS_LOGIN_MAX", "60"), 10),
      windowSeconds: parseInt(envOptional("IP_RATE_SMS_LOGIN_WINDOW", "900"), 10),
    },
    adminLogin: {
      maxRequests: parseInt(envOptional("IP_RATE_ADMIN_LOGIN_MAX", "20"), 10),
      windowSeconds: parseInt(envOptional("IP_RATE_ADMIN_LOGIN_WINDOW", "900"), 10),
    },
  },
  registration: {
    dailyIpLimit: parseInt(envOptional("REGISTRATION_DAILY_IP_LIMIT", "10"), 10),
  },
  captcha: {
    expireSeconds: parseInt(envOptional("CAPTCHA_EXPIRE_SECONDS", "300"), 10),
    mathMin: parseInt(envOptional("CAPTCHA_MATH_MIN", "1"), 10),
    mathMax: parseInt(envOptional("CAPTCHA_MATH_MAX", "20"), 10),
  },
  admin: {
    ipWhitelist: envOptional("ADMIN_IP_WHITELIST", "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    /** 管理后台入口路径，勿公开。例: /cp-a1b2c3d4/ */
    panelPath: normalizeAdminPanelPath(envOptional("ADMIN_PANEL_PATH", "/__admin__/")),
    disableWebAdminInit: envOptional("DISABLE_WEB_ADMIN_INIT", "true") === "true",
  },
  security: {
    requireHttps: envOptional("REQUIRE_HTTPS", "false") === "true",
    insecureJwtSecrets: [
      "dev-secret-change-in-production",
      "your-super-secret-key-change-in-production",
    ],
  },
  dataDir: envOptional("DATA_DIR", "./data"),
  mysql: {
    host: envOptional("MYSQL_HOST", "127.0.0.1"),
    port: parseInt(envOptional("MYSQL_PORT", "3306"), 10),
    user: envOptional("MYSQL_USER", "clashwin"),
    password: envOptional("MYSQL_PASSWORD", ""),
    database: envOptional("MYSQL_DATABASE", "clashwin_auth"),
  },
  /** @deprecated 仅 mock 短信/邮件落盘路径兼容 */
  db: {
    path: envOptional("DB_PATH", "./data/auth.db"),
  },
  adminInitSecret: envOptional("ADMIN_INIT_SECRET", "clash-verge-admin-init-2024"),
} as const;
