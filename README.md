# 一梦音乐播放器 · 服务端

同一套 `/clx` API 的双实现仓库：**Fastify（Node）** 与 **Axum（Rust）**。

- 契约：[`openapi/openapi.yaml`](./openapi/openapi.yaml)
- 表结构 / 媒体：[`shared/`](./shared/)
- 环境变量模板：仓库根 [`.env.example`](./.env.example)

## 目录

```text
.
├── openapi/openapi.yaml      # 前后端共用契约（唯一源）
├── shared/
│   ├── sql/                  # PostgreSQL 示例脚本
│   ├── assets/music/         # 媒体与歌词（挂载为 /clx/media）
│   └── parity/http-cases.json # Fastify↔Axum 离线 HTTP 对拍用例
├── .github/workflows/test.yml
├── .env.example              # 环境变量模板（两套实现共用）
├── fastify/                  # Node.js + Fastify
└── axum/                     # Rust + Axum
```

## 环境变量（共用）

在**仓库根目录**配置 `.env`（Fastify 与 Axum 共用）：

```bash
cp .env.example .env
```

| 变量 | 必填 | 说明 |
|------|------|------|
| `DATABASE_URL` | 是 | PostgreSQL 连接串 |
| `PUBLIC_BASE_URL` | 是 | 对外 origin，用于拼绝对 `mp3_url` / `cover_url` |
| `ASSETS_PATH` | 是 | 媒体目录；相对 `fastify/` 或 `axum/`，默认 `../shared/assets/music` |
| `PORT` | 否 | 默认 `3000` |
| `LOG_LEVEL` | 否 | 日志级别（Fastify） |
| `NODE_ENV` / `LOG_TO_FILE` / `LOG_DIR` | 否 | Fastify 文件日志相关 |

Fastify：`--env-file=../.env`（`dev:start` / `start` 相同）。  
Axum：优先加载 `../.env`，不存在时再读当前目录 `.env`。

初始化数据库：

```bash
psql -U 用户名 -d 数据库名 -f shared/sql/clx_music_example.sql
```

## Fastify

环境要求：Node.js 20+、pnpm、PostgreSQL。

```bash
cd fastify
pnpm install
pnpm run build
pnpm run dev:start   # 读仓库根 .env
pnpm start           # 生产同样读仓库根 .env
pnpm test            # 含 inject 与 shared/parity 离线对拍
pnpm lint
```

GitHub Actions：[`.github/workflows/test.yml`](./.github/workflows/test.yml) 在 push/PR 时分别跑 `fastify` 的 `pnpm test` 与 `axum` 的 `cargo test`（不启 Postgres）。

开发可分两个终端：

```bash
pnpm run dev:build   # TypeScript 监听编译 → src/
pnpm run dev:start
```

PM2：`ecosystem.config.json` 的 `cwd` 须为 `fastify/` 的绝对路径；环境文件为仓库根 `.env`。

启用文件日志后写入 `LOG_DIR`（默认相对 `fastify/` 的 `./logs`），按日分文件；每月 1 日将上月日志打包为 `archives/YYYY-MM.tar.gz`。

## Axum

环境要求：Rust、PostgreSQL；改 SQL 时建议安装 [sqlx-cli](https://github.com/launchbadge/sqlx/tree/main/sqlx-cli)。

```bash
cd axum
cargo test           # 含 oneshot 与 shared/parity 离线对拍
cargo run            # 读仓库根 ../.env
```

修改 SQL 查询后：

```bash
# sqlx-cli 默认读当前目录 .env；可临时导出根目录变量：
set -a && source ../.env && set +a
cargo sqlx prepare
```

## API 概览

前缀：`/clx`。详情与 schema 见 OpenAPI。

- `GET /clx/music?page&page_size&q` — 分页曲库
- `GET /clx/music/{id}/notation` — 字母谱
- `GET /clx/music/{id}/lyrics` — 歌词
- `GET /clx/app` — 客户端版本信息
- `GET /clx/health` — 探活
- `GET /clx/media/{id}/music.mp3` / `music.jpg` — 静态媒体

成功：`{ "data": ..., "message": "..." }`  
失败：`{ "error": "..." }`

## 许可证

AGPL-3.0-only
