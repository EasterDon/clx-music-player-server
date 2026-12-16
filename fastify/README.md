# Fastify 实现

本目录是一梦音乐播放器服务端的 **Node.js + Fastify** 实现。仓库根说明与 OpenAPI 见上级 [`../README.md`](../README.md)、[`../openapi/openapi.yaml`](../openapi/openapi.yaml)。

## 环境要求

- Node.js 20+
- pnpm
- PostgreSQL

## 环境变量

| 文件 | 用途 | 加载方式 |
|------|------|----------|
| `.env` | 开发 | `pnpm run dev:start`（`--env-file=.env`） |
| `.env.production` | 生产 | `pnpm start`（`--env-file=.env.production`） |

在本目录（`fastify/`）创建；模板见 `.env.example`。`ASSETS_PATH` 建议指向共享媒体：`../shared/assets/music`。

可选：`LOG_LEVEL`。生产建议：

```env
NODE_ENV=production
LOG_DIR=./logs
```

启用后日志写入 `LOG_DIR`（默认 `./logs`），按日分文件；每月 1 日将上月日志打包为 `archives/YYYY-MM.tar.gz`。

## 快速开始

```bash
pnpm install
# 编辑 .env
pnpm run build
pnpm run dev:start
```

开发可分两个终端：

```bash
pnpm run dev:build   # TypeScript 监听编译 → src/
pnpm run dev:start   # 运行 src/app.js
```

数据库初始化（在仓库根）：

```bash
psql -U 用户名 -d 数据库名 -f ../shared/sql/clx_music_example.sql
```

## 生产 / PM2

```bash
pnpm run build
pnpm start
```

或 `pm2 start ecosystem.config.json`（`cwd` 须为本目录的绝对路径，且存在已配置的 `.env.production`）。

## 测试与检查

```bash
pnpm test
pnpm lint
```

## 许可证

AGPL-3.0-only（见仓库根 `LICENSE`）
