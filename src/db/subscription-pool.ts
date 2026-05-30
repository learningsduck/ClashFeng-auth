import type { RowDataPacket } from "mysql2/promise";
import {
  parseSubscribeBackups,
  serializeSubscribeBackups,
  SUBSCRIBE_BACKUP_SLOTS,
} from "./subscribe-urls.js";
import { execute, n, query, queryOne } from "./pool.js";

export { SUBSCRIBE_BACKUP_SLOTS };

export type SubscriptionPoolItem = {
  id: number;
  name: string;
  subscribe_url: string;
  subscribe_url_backups: string[];
  expire_at: number;
  created_at: number;
  updated_at: number;
  created_by_admin_id: number | null;
};

const POOL_SELECT =
  "SELECT id, name, subscribe_url, subscribe_url_backups, expire_at, created_at, updated_at, created_by_admin_id FROM subscription_pool";

type PoolRow = RowDataPacket & {
  id: number;
  name: string;
  subscribe_url: string;
  subscribe_url_backups: string | null;
  expire_at: number;
  created_at: number;
  updated_at: number;
  created_by_admin_id: number | null;
};

function mapPoolItem(row: PoolRow): SubscriptionPoolItem {
  return {
    id: n(row.id),
    name: row.name,
    subscribe_url: row.subscribe_url,
    subscribe_url_backups: parseSubscribeBackups(row.subscribe_url_backups),
    expire_at: n(row.expire_at),
    created_at: n(row.created_at),
    updated_at: n(row.updated_at),
    created_by_admin_id: row.created_by_admin_id != null ? n(row.created_by_admin_id) : null,
  };
}

export async function initSubscriptionPoolTable(): Promise<void> {
  // 表结构由 schema.ts 统一创建
}

export async function listSubscriptionPool(): Promise<SubscriptionPoolItem[]> {
  const rows = await query<PoolRow[]>(`${POOL_SELECT} ORDER BY id DESC`);
  return rows.map(mapPoolItem);
}

export async function findSubscriptionPoolById(id: number): Promise<SubscriptionPoolItem | undefined> {
  const row = await queryOne<PoolRow>(`${POOL_SELECT} WHERE id = ?`, [id]);
  return row ? mapPoolItem(row) : undefined;
}

export async function createSubscriptionPoolItem(params: {
  name: string;
  subscribe_url: string;
  subscribe_url_backups: string[];
  expire_at: number;
  created_by_admin_id: number | null;
}): Promise<SubscriptionPoolItem> {
  const now = Math.floor(Date.now() / 1000);
  const result = await execute(
    `INSERT INTO subscription_pool (
      name, subscribe_url, subscribe_url_backups, expire_at, created_at, updated_at, created_by_admin_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.name,
      params.subscribe_url,
      serializeSubscribeBackups(params.subscribe_url_backups),
      params.expire_at,
      now,
      now,
      params.created_by_admin_id,
    ],
  );
  return (await findSubscriptionPoolById(n(result.insertId)))!;
}

export async function updateSubscriptionPoolItem(
  id: number,
  params: {
    name: string;
    subscribe_url: string;
    subscribe_url_backups: string[];
    expire_at: number;
  },
): Promise<SubscriptionPoolItem | undefined> {
  const existing = await findSubscriptionPoolById(id);
  if (!existing) return undefined;
  const now = Math.floor(Date.now() / 1000);
  await execute(
    `UPDATE subscription_pool SET
      name = ?, subscribe_url = ?, subscribe_url_backups = ?, expire_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      params.name,
      params.subscribe_url,
      serializeSubscribeBackups(params.subscribe_url_backups),
      params.expire_at,
      now,
      id,
    ],
  );
  return findSubscriptionPoolById(id);
}

export async function deleteSubscriptionPoolItem(id: number): Promise<boolean> {
  const existing = await findSubscriptionPoolById(id);
  if (!existing) return false;
  await execute("DELETE FROM subscription_pool WHERE id = ?", [id]);
  return true;
}

export async function countSubscriptionPool(): Promise<number> {
  const row = await queryOne<RowDataPacket & { c: number }>(
    "SELECT COUNT(*) AS c FROM subscription_pool",
  );
  return n(row?.c);
}

export function normalizePoolBackupsInput(backups: unknown): string[] {
  const slots = Array.from({ length: SUBSCRIBE_BACKUP_SLOTS }, () => "");
  if (!Array.isArray(backups)) return slots;
  for (let i = 0; i < SUBSCRIBE_BACKUP_SLOTS; i++) {
    const item = backups[i];
    slots[i] = typeof item === "string" ? item.trim() : "";
  }
  return slots;
}
