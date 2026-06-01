#!/usr/bin/env node
/**
 * 管理员账户 CLI（供安装脚本调用）
 * 用法: node scripts/admin-cli.mjs <list|create|delete|reset-password> [选项]
 */
import "dotenv/config";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import bcrypt from "bcryptjs";
import { initDb, closeDb, listAdmins, findAdminByUsername, createAdmin, deleteAdminByUsername, updateAdminPassword, countAdmins } from "../dist/db/index.js";
import { validatePasswordStrength } from "../dist/utils/identity.js";

const cmd = process.argv[2];

function usage() {
  console.log(`用法:
  node scripts/admin-cli.mjs list
  node scripts/admin-cli.mjs create --username <name> [--password <pass>]
  node scripts/admin-cli.mjs delete --username <name> [--yes]
  node scripts/admin-cli.mjs reset-password --username <name> [--password <pass>]
`);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes" || a === "-y") opts.yes = true;
    else if (a.startsWith("--username=")) opts.username = a.slice("--username=".length);
    else if (a === "--username") opts.username = argv[++i];
    else if (a.startsWith("--password=")) opts.password = a.slice("--password=".length);
    else if (a === "--password") opts.password = argv[++i];
  }
  return opts;
}

async function promptHidden(question) {
  const rl = readline.createInterface({ input, output });
  const password = await rl.question(question);
  rl.close();
  return password;
}

async function ensurePassword(pw) {
  const checkStrength = (password) => {
    const err = validatePasswordStrength(password);
    if (err) throw new Error(err);
  };
  if (pw) {
    checkStrength(pw);
    return pw;
  }
  const p1 = await promptHidden("请输入密码: ");
  const p2 = await promptHidden("请再次输入密码: ");
  if (p1 !== p2) throw new Error("两次密码不一致");
  checkStrength(p1);
  return p1;
}

async function cmdList() {
  const admins = await listAdmins();
  if (admins.length === 0) {
    console.log("（暂无管理员）");
    return;
  }
  console.log("ID\t用户名\t角色\t创建时间");
  for (const a of admins) {
    const ts = new Date(a.created_at * 1000).toISOString().slice(0, 19).replace("T", " ");
    console.log(`${a.id}\t${a.username}\t${a.role}\t${ts}`);
  }
}

async function cmdCreate(opts) {
  const username = opts.username?.trim();
  if (!username) throw new Error("缺少 --username");
  if (await findAdminByUsername(username)) {
    throw new Error(`管理员已存在: ${username}`);
  }
  const password = await ensurePassword(opts.password);
  const hash = await bcrypt.hash(password, 10);
  const admin = await createAdmin(username, hash, "superadmin");
  console.log(`已创建管理员: ${admin.username} (id=${admin.id}, role=${admin.role})`);
}

async function cmdDelete(opts) {
  const username = opts.username?.trim();
  if (!username) throw new Error("缺少 --username");
  const total = await countAdmins();
  if (total <= 1) {
    throw new Error("至少保留一名管理员，无法删除");
  }
  if (!opts.yes) {
    const rl = readline.createInterface({ input, output });
    const ans = await rl.question(`确认删除管理员 "${username}"? [y/N] `);
    rl.close();
    if (!/^y/i.test(ans.trim())) {
      console.log("已取消");
      return;
    }
  }
  const ok = await deleteAdminByUsername(username);
  if (!ok) throw new Error(`管理员不存在: ${username}`);
  console.log(`已删除管理员: ${username}`);
}

async function cmdResetPassword(opts) {
  const username = opts.username?.trim();
  if (!username) throw new Error("缺少 --username");
  const admin = await findAdminByUsername(username);
  if (!admin) throw new Error(`管理员不存在: ${username}`);
  const password = await ensurePassword(opts.password);
  const hash = await bcrypt.hash(password, 10);
  await updateAdminPassword(username, hash);
  console.log(`已重置密码: ${username}`);
}

try {
  await initDb();
  const opts = parseArgs(process.argv);

  switch (cmd) {
    case "list":
      await cmdList();
      break;
    case "create":
      await cmdCreate(opts);
      break;
    case "delete":
      await cmdDelete(opts);
      break;
    case "reset-password":
      await cmdResetPassword(opts);
      break;
    default:
      usage();
      process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[admin-cli] 失败:", msg || err);
  process.exit(1);
} finally {
  await closeDb();
}
