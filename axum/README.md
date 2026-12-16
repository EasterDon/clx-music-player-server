# Axum 实现

本目录是一梦音乐播放器服务端的 **Rust + Axum** 实现。仓库根说明与 OpenAPI 见上级 [`../README.md`](../README.md)、[`../openapi/openapi.yaml`](../openapi/openapi.yaml)。

## 注意事项

在本目录（`axum/`）创建 `.env`。模板见 `.env.example`。

```bash
PORT=3000
DATABASE_URL=postgres://username:password@localhost:5432/database_name
PUBLIC_BASE_URL=https://example.com
ASSETS_PATH=../shared/assets/music
```

- `PUBLIC_BASE_URL`：对外 origin，列表接口据此生成绝对媒体 URL
- `ASSETS_PATH`：媒体与歌词根目录，对外挂载为 `/clx/media`（建议使用仓库共享目录）

对外契约前缀为 `/clx`。完整 schema 见根目录 OpenAPI。

## 开发建议

修改 SQL 查询后请执行：

```bash
cargo sqlx prepare
```

## 数据库

与 Fastify 共用同一 PostgreSQL 表结构。初始化（在仓库根）：

```bash
psql -U 用户名 -d 数据库名 -f ../shared/sql/clx_music_example.sql
```

表：`music`、`notation`、`app`。完整脚本见 [`../shared/sql/clx_music_example.sql`](../shared/sql/clx_music_example.sql)。

## 环境与运行

1. [安装 Rust](https://www.rust-lang.org/zh-CN/tools/install/)
2. PostgreSQL
3. [sqlx-cli](https://github.com/launchbadge/sqlx/tree/main/sqlx-cli)（可选，改 SQL 时需要）

```bash
# 在 axum/ 下
# 编辑 .env
cargo run
```

## 许可证

AGPL-3.0-only（见仓库根 `LICENSE`）
