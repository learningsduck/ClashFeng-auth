import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ApiEndpointsPayload {
  primary: string;
  backups: string[];
  updated_at: string;
}

const publicEndpointsPath = path.resolve(__dirname, "..", "..", "public", "endpoints.json");

function schemeFromEnv(): string {
  return process.env.REQUIRE_HTTPS === "true" ? "https" : "http";
}

function domainToBase(domain: string): string {
  const d = domain.trim().replace(/\/+$/, "");
  if (!d || d === "_" || d === "db-local") return "";
  if (d.startsWith("http://") || d.startsWith("https://")) return d;
  return `${schemeFromEnv()}://${d}`;
}

function parseBackupsEnv(): string[] {
  const raw = process.env.API_ENDPOINTS_BACKUPS?.trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === "string")
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

function readEndpointsFile(): ApiEndpointsPayload | null {
  try {
    if (!fs.existsSync(publicEndpointsPath)) return null;
    const data = JSON.parse(fs.readFileSync(publicEndpointsPath, "utf-8")) as ApiEndpointsPayload;
    if (!data?.primary) return null;
    return {
      primary: data.primary.replace(/\/+$/, ""),
      backups: (data.backups ?? []).map((b) => b.replace(/\/+$/, "")),
      updated_at: data.updated_at ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

/** 供 GET /public/endpoints.json — 客户端主备线路配置 */
export function getApiEndpointsPayload(): ApiEndpointsPayload {
  const fromFile = readEndpointsFile();
  if (fromFile) return fromFile;

  const primary =
    process.env.API_ENDPOINTS_PRIMARY?.trim() ||
    domainToBase(process.env.DOMAIN ?? "") ||
    domainToBase(process.env.PUBLIC_DOMAIN ?? "");

  const backups = parseBackupsEnv();

  if (primary) {
    return {
      primary: primary.replace(/\/+$/, ""),
      backups,
      updated_at: new Date().toISOString(),
    };
  }

  return {
    primary: "http://127.0.0.1:3001",
    backups: [],
    updated_at: new Date().toISOString(),
  };
}
