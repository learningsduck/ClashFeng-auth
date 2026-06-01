import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { config } from "../config.js";
import { initSchema } from "./schema.js";

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) throw new Error("Database not initialized. Call initDb() first.");
  return pool;
}

export async function initDb(): Promise<void> {
  pool = mysql.createPool({
    host: config.mysql.host,
    port: config.mysql.port,
    user: config.mysql.user,
    password: config.mysql.password,
    database: config.mysql.database,
    waitForConnections: true,
    connectionLimit: 15,
    charset: "utf8mb4",
    timezone: "+00:00",
  });

  const conn = await pool.getConnection();
  try {
    await initSchema(conn);
  } finally {
    conn.release();
  }

  const { initSubscriptionPoolTable } = await import("./subscription-pool.js");
  await initSubscriptionPoolTable();
}

export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export type SqlParam = string | number | null | boolean | Buffer;

export async function query<T extends RowDataPacket[]>(
  sql: string,
  params: SqlParam[] = [],
): Promise<T> {
  const [rows] = await getPool().query<T>(sql, params);
  return rows;
}

export async function queryOne<T extends RowDataPacket>(
  sql: string,
  params: SqlParam[] = [],
): Promise<T | undefined> {
  const rows = await query<T[]>(sql, params);
  return rows[0];
}

export async function execute(sql: string, params: SqlParam[] = []): Promise<ResultSetHeader> {
  const [result] = await getPool().execute<ResultSetHeader>(sql, params);
  return result;
}

export function n(value: unknown): number {
  return Number(value ?? 0);
}
