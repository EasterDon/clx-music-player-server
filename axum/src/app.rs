use axum::Router;
use sqlx::postgres::PgPoolOptions;
use std::path::PathBuf;
use std::time::Duration;
use tower_http::services::ServeDir;

use crate::{routes, service::AppState};

/// 构建完整应用路由：`/clx` API + `/clx/media` 静态资源。
pub fn create_app(state: AppState) -> Router {
    let static_files = ServeDir::new(state.assets_path.clone());

    routes::api_router()
        .nest_service("/clx/media", static_files)
        .with_state(state)
}

pub async fn connect_db(
    database_url: &str,
    public_base_url: String,
    assets_path: PathBuf,
) -> Result<AppState, sqlx::Error> {
    let pool = PgPoolOptions::new()
        .max_connections(10)
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(30))
        .idle_timeout(Duration::from_secs(600))
        .connect(database_url)
        .await?;
    Ok(AppState::new(pool, public_base_url, assets_path))
}

#[cfg(test)]
mod tests {
    use super::create_app;
    use crate::service::AppState;
    use axum::body::{Body, to_bytes};
    use axum::http::{Request, StatusCode};
    use serde_json::Value;
    use sqlx::postgres::PgPoolOptions;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};
    use tower::ServiceExt;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(prefix: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("clock")
                .as_nanos();
            let path = std::env::temp_dir().join(format!("{prefix}-{nanos}"));
            fs::create_dir_all(&path).expect("create temp dir");
            Self(path)
        }

        fn path(&self) -> &PathBuf {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn lazy_state(assets_path: PathBuf) -> AppState {
        let pool = PgPoolOptions::new()
            .acquire_timeout(Duration::from_millis(200))
            .connect_lazy("postgres://clx:clx@127.0.0.1:1/clx_oneshot_unused")
            .expect("lazy pool");
        AppState::new(pool, "https://clx.example.com".into(), assets_path)
    }

    async fn oneshot_json(uri: &str, assets: &PathBuf) -> (StatusCode, Value) {
        let app = create_app(lazy_state(assets.clone()));
        let response = app
            .oneshot(
                Request::builder()
                    .uri(uri)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("oneshot");
        let status = response.status();
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        let json: Value = serde_json::from_slice(&bytes).expect("json");
        (status, json)
    }

    async fn oneshot_raw(uri: &str, assets: &PathBuf) -> (StatusCode, Vec<u8>) {
        let app = create_app(lazy_state(assets.clone()));
        let response = app
            .oneshot(
                Request::builder()
                    .uri(uri)
                    .body(Body::empty())
                    .expect("request"),
            )
            .await
            .expect("oneshot");
        let status = response.status();
        let bytes = to_bytes(response.into_body(), usize::MAX)
            .await
            .expect("body");
        (status, bytes.to_vec())
    }

    #[tokio::test]
    async fn health_returns_503_when_database_unreachable() {
        let tmp = TempDir::new("clx-axum-http-health");
        let (status, json) = oneshot_json("/clx/health", tmp.path()).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            json,
            serde_json::json!({
                "status": "unhealthy",
                "error": "database unavailable"
            })
        );
    }

    #[tokio::test]
    async fn music_list_rejects_page_zero_with_error_body() {
        let tmp = TempDir::new("clx-axum-http-page0");
        let (status, json) = oneshot_json("/clx/music?page=0", tmp.path()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json, serde_json::json!({ "error": "page 必须为正整数" }));
    }

    #[tokio::test]
    async fn music_list_rejects_page_size_over_max() {
        let tmp = TempDir::new("clx-axum-http-pagesize");
        let (status, json) = oneshot_json("/clx/music?page_size=101", tmp.path()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(json, serde_json::json!({ "error": "page_size 须为 1–100" }));
    }

    #[tokio::test]
    async fn lyrics_returns_envelope_for_existing_file() {
        let tmp = TempDir::new("clx-axum-http-lyrics-ok");
        let song = tmp.path().join("1");
        fs::create_dir_all(&song).expect("song dir");
        fs::write(song.join("music.lrc"), "[00:01.00]oneshot").expect("lrc");

        let (status, json) = oneshot_json("/clx/music/1/lyrics", tmp.path()).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            json,
            serde_json::json!({
                "data": "[00:01.00]oneshot",
                "message": "获取歌词成功"
            })
        );
    }

    #[tokio::test]
    async fn lyrics_missing_file_returns_not_found_error_body() {
        let tmp = TempDir::new("clx-axum-http-lyrics-404");
        let (status, json) = oneshot_json("/clx/music/99/lyrics", tmp.path()).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(json, serde_json::json!({ "error": "not found" }));
    }

    #[tokio::test]
    async fn lyrics_and_notation_reject_invalid_music_id() {
        let tmp = TempDir::new("clx-axum-http-bad-id");
        // 使用不会被 HTTP 层归一化掉的非法段；`../` 会被路径规范化，不适合 oneshot。
        for uri in [
            "/clx/music/abc/lyrics",
            "/clx/music/1a2/lyrics",
            "/clx/music/abc/notation",
            "/clx/music/1.5/notation",
        ] {
            let (status, json) = oneshot_json(uri, tmp.path()).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "uri={uri}");
            assert_eq!(
                json,
                serde_json::json!({ "error": "无效的歌曲 ID" }),
                "uri={uri}"
            );
        }
    }

    #[tokio::test]
    async fn media_serves_existing_cover_bytes() {
        let tmp = TempDir::new("clx-axum-http-media");
        let song = tmp.path().join("1");
        fs::create_dir_all(&song).expect("song dir");
        let cover = b"\xff\xd8\xfffake-jpeg";
        fs::write(song.join("music.jpg"), cover).expect("jpg");

        let (status, body) = oneshot_raw("/clx/media/1/music.jpg", tmp.path()).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, cover);
    }

    #[tokio::test]
    async fn media_missing_cover_returns_404() {
        let tmp = TempDir::new("clx-axum-http-media-404");
        let (status, _body) = oneshot_raw("/clx/media/1/music.jpg", tmp.path()).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
}
