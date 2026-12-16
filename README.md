# 一梦音乐播放器 · 服务端

同一套 `/clx` API 的双实现仓库：**Fastify（Node）** 与 **Axum（Rust）**。

对外契约以根目录 [`openapi/openapi.yaml`](./openapi/openapi.yaml) 为准；表结构与示例媒体见 [`shared/`](./shared/)。

## 目录

```text
.
├── openapi/openapi.yaml     # 前后端共用契约（唯一源）
├── shared/
│   ├── sql/                 # PostgreSQL 示例脚本
│   └── assets/music/        # 媒体与歌词（挂载为 /clx/media）
├── fastify/                 # Node.js + Fastify 实现
└── axum/                    # Rust + Axum 实现
```

## 环境变量（两套实现相同）

在对应实现目录下配置 `.env`（开发）或 `.env.production`（Fastify 生产）：

| 变量 | 必填 | 说明 |
|------|------|------|
| `DATABASE_URL` | 是 | PostgreSQL 连接串 |
| `PUBLIC_BASE_URL` | 是 | 对外 origin，用于拼绝对 `mp3_url` / `cover_url` |
| `ASSETS_PATH` | 是 | 媒体目录；建议 `../shared/assets/music` |
| `PORT` | 否 | 默认 `3000` |
| `LOG_LEVEL` | 否 | 日志级别（Fastify） |
| `NODE_ENV` / `LOG_TO_FILE` / `LOG_DIR` | 否 | Fastify 文件日志相关 |

示例见 `fastify/.env.example`、`axum/.env.example`。

初始化数据库：

```bash
psql -U 用户名 -d 数据库名 -f shared/sql/clx_music_example.sql
```

## Fastify

```bash
cd fastify
pnpm install
# 编辑 .env
pnpm run build
pnpm run dev:start   # 或 pnpm start（生产）
pnpm test
pnpm lint
```

PM2：`ecosystem.config.json` 的 `cwd` 须指向本仓库的 `fastify/` 目录。

## Axum

```bash
cd axum
# 编辑 .env
cargo run
# 修改 SQL 后：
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
