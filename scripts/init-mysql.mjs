/**
 * 初始化 MySQL 表结构（与 src/db/schema.ts 一致）
 * 用法：在 auth-server 目录配置 .env 后执行 npm run db:init
 */
import "dotenv/config";
import { initDb, closeDb } from "../dist/db/index.js";

try {
  await initDb();
  console.log("[db:init] MySQL 表结构初始化完成");
} catch (err) {
  console.error("[db:init] 失败:", err);
  process.exit(1);
} finally {
  await closeDb();
}
