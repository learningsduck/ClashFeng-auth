# ClashFeng Auth

ClashWin 客户端的认证与订阅管理后端：短信/密码登录、单设备踢线、管理后台、订阅池。

配套客户端仓库：[ClashWin](https://github.com/learningsduck/ClashWin)

## 技术栈

- Node.js + Express + TypeScript
- MySQL（`mysql2`）
- JWT + Refresh Token
- 短信/邮件：开发用 mock，生产可接阿里云等

## 本地开发

### 1. MySQL

**Docker（推荐）**

```bash
docker compose up -d
```

默认库名 `clashwin_auth`，用户/密码见 `docker-compose.yml`。

**本机 MySQL**

在 MySQL 中创建库与用户后，复制 `.env.example` 为 `.env` 并填写 `MYSQL_*`。

Windows 可运行 `scripts/check-mysql.ps1` 检查连接。

### 2. 安装与建表

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
npm run db:init
```

### 3. 启动

```bash
npm run dev
```

- API：`http://127.0.0.1:3001`
- 管理后台：`http://127.0.0.1:3001/`（需先 `POST /admin/init` 创建管理员）

开发环境短信/邮件验证码会打印在终端或写入 `data/`（mock 模式）。

## 主要接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/auth/captcha` | 图形验证码（发短信用） |
| POST | `/auth/sms/send` | 发送短信验证码 |
| POST | `/auth/sms/login` | 短信登录 |
| POST | `/auth/login` | 密码登录 |
| POST | `/auth/refresh` | 刷新 access token |
| GET | `/auth/me` | 当前用户 |
| POST | `/auth/logout` | 登出 |

管理端与订阅相关接口见 `src/routes/admin.ts`、`src/routes/subscription.ts`。

## 配置

见 `.env.example`。生产环境务必：

- 设置强随机 `JWT_SECRET`
- `NODE_ENV=production`
- 配置真实短信/邮件
- 使用 HTTPS（`REQUIRE_HTTPS=true` 或反向代理）
- 生产环境 `BIND_HOST=127.0.0.1`（仅 Nginx 反代，勿对公网开放 3001）
- 可选 `ADMIN_IP_WHITELIST` 限制管理后台来源 IP

## Docker 部署

```bash
docker build -t clashfeng-auth .
docker run --env-file .env -p 3001:3001 clashfeng-auth
```

需单独提供可访问的 MySQL，并通过环境变量注入 `MYSQL_*`。

## 与客户端联调

客户端 `AUTH_API_BASE_URL` 默认指向 `http://127.0.0.1:3001`。本地可将本仓库与 [ClashWin](https://github.com/learningsduck/ClashWin) 放在同一父目录，使用上级目录中的 `ClashWin-dev.code-workspace` 与 `dev-all.ps1` 同时启动前后端。
