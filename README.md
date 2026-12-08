# 一梦音乐播放器服务器端

基于 Node.js + Fastify + PostgreSQL 的音乐曲库 API 服务。

## 环境要求

- Node.js 20+
- pnpm
- PostgreSQL

## 环境变量文件

| 文件 | 用途 | 加载方式 |
|------|------|----------|
| `.env` | **开发** | `pnpm run dev:start`（`--env-file=.env`） |
| `.env.production` | **生产** | `pnpm start`（`--env-file=.env.production`） |

两个文件均在**项目根目录**，格式与 Axum 版对齐：

```env
PORT=3000
DATABASE_URL=postgres://username:password@localhost:5432/database_name
PUBLIC_BASE_URL=https://example.com
ASSETS_PATH=./assets/music
```

可选：`LOG_LEVEL`。生产环境（`.env.production`）建议增加：

```env
NODE_ENV=production
LOG_DIR=./logs
```

启用后日志写入 `LOG_DIR`（默认 `./logs`），按日分文件 `YYYY-MM-DD.log`；每月 1 日将上月日志打包为 `archives/YYYY-MM.tar.gz`。

## 快速开始（开发）

```bash
pnpm install
# 编辑项目根 .env，填写数据库等信息
pnpm run build
pnpm run dev:start
```

开发时可在两个终端分别运行：

```bash
pnpm run dev:build   # TypeScript 监听编译
pnpm run dev:start   # 运行编译后的 src/app.js
```

## 生产部署

```bash
pnpm run build
# 编辑项目根 .env.production
pnpm start
```

或使用 PM2：在 `ecosystem.config.json` 中将 **`cwd` 设为项目根绝对路径**，并确保该目录下存在已配置的 `.env.production`。

```bash
pm2 start ecosystem.config.json
```

## 环境变量说明

| 变量 | 必填 | 说明 |
|------|------|------|
| `DATABASE_URL` | 是 | PostgreSQL 连接串 |
| `PUBLIC_BASE_URL` | 是 | 对外 origin，用于拼绝对 `mp3_url` / `cover_url` |
| `ASSETS_PATH` | 是 | 媒体目录（相对 cwd 或绝对路径，如 `./assets/music`） |
| `PORT` | 否 | 监听端口，默认 `3000` |
| `LOG_LEVEL` | 否 | 日志级别，默认 `info` |
| `NODE_ENV` | 生产建议 | 设为 `production` 时启用文件日志 |
| `LOG_TO_FILE` | 否 | 设为 `true` 时同样启用文件日志（可不设 `NODE_ENV`） |
| `LOG_DIR` | 否 | 日志目录，默认 `./logs`（生产且启用文件日志时生效） |

> 💡 数据库表结构示例（PostgreSQL）见根目录 [`clx_music_example.sql`](./clx_music_example.sql)。

`ASSETS_PATH` 经解析后挂到 `/clx/media`。请在项目根启动（PM2 的 `cwd` 为项目根）。

## 静态资源目录

| 路径 | 用途 |
|------|------|
| `assets/music/{id}/music.mp3` | 音频，对外 `/clx/media/{id}/music.mp3` |
| `assets/music/{id}/music.jpg` | 封面，对外 `/clx/media/{id}/music.jpg` |
| `assets/music/{id}/music.lrc` | 歌词，仅由 `GET …/lyrics` 读取 |

## API 概览

对外唯一前缀：`/clx`。

- `GET /clx/music?page&page_size&q` — 歌曲分页列表（含绝对 `mp3_url` / `cover_url`；`q` 搜曲名/作者）
- `GET /clx/music/:id/notation` — 字母谱
- `GET /clx/music/:id/lyrics` — 歌词
- `GET /clx/app` — 软件版本信息
- `GET /clx/health` — 探活：DB 正常 `200 { "status": "ok" }`，否则 `503`

成功：`{ "data": ..., "message": "..." }`  
失败：`{ "error": "..." }`

## 数据库表（参考）

- `music` — 曲库列表
- `notation` — `id` 与 `notes`（字母谱）
- `app` — 客户端版本信息

## 测试与代码检查

```bash
pnpm test
pnpm lint
```

## 许可证

AGPL-3.0-only
