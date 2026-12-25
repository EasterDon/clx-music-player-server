//! Shared offline HTTP parity with Fastify (`shared/parity/http-cases.json`).

use crate::app::create_app;
use crate::service::AppState;
use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode};
use serde::Deserialize;
use serde_json::Value;
use sqlx::postgres::PgPoolOptions;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tower::ServiceExt;

const FIXTURE: &str = include_str!("../../shared/parity/http-cases.json");

#[derive(Debug, Deserialize)]
struct ParityDoc {
    public_base_url: String,
    cases: Vec<ParityCase>,
}

#[derive(Debug, Deserialize)]
struct ParityCase {
    id: String,
    method: String,
    path: String,
    given: CaseGiven,
    expect: CaseExpect,
}

#[derive(Debug, Deserialize)]
struct CaseGiven {
    #[serde(default)]
    db: Option<String>,
    #[serde(default)]
    assets: Option<AssetsGiven>,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum AssetsGiven {
    Empty(String),
    Files { files: Vec<AssetFile> },
}

#[derive(Debug, Deserialize)]
struct AssetFile {
    path: String,
    text: Option<String>,
    bytes: Option<Vec<u8>>,
}

#[derive(Debug, Deserialize)]
struct CaseExpect {
    status: u16,
    #[serde(default)]
    json: Option<Value>,
    #[serde(default)]
    json_by_impl: Option<JsonByImpl>,
    #[serde(default)]
    body_equals_asset: Option<String>,
    #[serde(default)]
    content_type_not_includes: Option<String>,
}

#[derive(Debug, Deserialize)]
struct JsonByImpl {
    axum: Value,
}

struct TempDir(PathBuf);

impl TempDir {
    fn new(prefix: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let path = std::env::temp_dir().join(format!("{prefix}-{nanos}"));
        fs::create_dir_all(&path).expect("temp dir");
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn materialize_assets(root: &Path, assets: &Option<AssetsGiven>) -> HashMap<String, Vec<u8>> {
    let mut written = HashMap::new();
    let Some(assets) = assets else {
        return written;
    };
    match assets {
        AssetsGiven::Empty(label) => {
            assert_eq!(label, "empty", "assets string form must be \"empty\"");
        }
        AssetsGiven::Files { files } => {
            for file in files {
                let abs = root.join(&file.path);
                if let Some(parent) = abs.parent() {
                    fs::create_dir_all(parent).expect("asset parent");
                }
                let bytes = if let Some(text) = &file.text {
                    text.as_bytes().to_vec()
                } else if let Some(raw) = &file.bytes {
                    raw.clone()
                } else {
                    panic!("asset {} needs text or bytes", file.path);
                };
                fs::write(&abs, &bytes).expect("write asset");
                written.insert(file.path.clone(), bytes);
            }
        }
    }
    written
}

/// Offline pool modes from `shared/parity/http-cases.json` `given.db`.
///
/// - `unavailable`: pool must fail on first query (health → 503).
/// - `unused`: handlers under test must not touch Postgres; a query would fail loudly.
fn state_for_db_mode(db: Option<&str>, assets_path: PathBuf, public_base_url: &str) -> AppState {
    let mode = db.unwrap_or("unused");
    let url = match mode {
        "unavailable" => "postgres://clx:clx@127.0.0.1:1/clx_parity_unavailable",
        "unused" => "postgres://clx:clx@127.0.0.1:1/clx_parity_unused",
        other => panic!("unknown given.db mode: {other}"),
    };
    let pool = PgPoolOptions::new()
        .acquire_timeout(Duration::from_millis(200))
        .connect_lazy(url)
        .expect("lazy pool");
    AppState::new(pool, public_base_url.to_string(), assets_path)
}

async fn oneshot(
    state: AppState,
    method: &str,
    path: &str,
) -> (StatusCode, Option<String>, Vec<u8>) {
    let app = create_app(state);
    let response = app
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("oneshot");
    let status = response.status();
    let content_type = response
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body")
        .to_vec();
    (status, content_type, bytes)
}

#[tokio::test]
async fn shared_parity_http_cases_axum() {
    let doc: ParityDoc = serde_json::from_str(FIXTURE).expect("parse fixture");
    assert!(
        !doc.cases.is_empty(),
        "shared parity fixture must list cases"
    );

    let suite = TempDir::new("clx-parity-axum");

    for c in &doc.cases {
        let case_dir = suite.path().join(&c.id);
        fs::create_dir_all(&case_dir).expect("case dir");
        let assets = materialize_assets(&case_dir, &c.given.assets);
        let state = state_for_db_mode(
            c.given.db.as_deref(),
            case_dir.clone(),
            &doc.public_base_url,
        );
        if c.id == "health_unavailable" {
            assert_eq!(
                c.given.db.as_deref(),
                Some("unavailable"),
                "health_unavailable must declare given.db=unavailable"
            );
        }

        let (status, content_type, body) = oneshot(state, &c.method, &c.path).await;
        assert_eq!(status.as_u16(), c.expect.status, "case {} status", c.id);

        if let Some(asset_path) = &c.expect.body_equals_asset {
            let expected = assets
                .get(asset_path)
                .unwrap_or_else(|| panic!("{} missing asset {}", c.id, asset_path));
            assert_eq!(&body, expected, "case {} body bytes", c.id);
        } else if let Some(json) = &c.expect.json {
            let actual: Value = serde_json::from_slice(&body)
                .unwrap_or_else(|e| panic!("{} json parse: {e}", c.id));
            assert_eq!(&actual, json, "case {} json", c.id);
        } else if let Some(by_impl) = &c.expect.json_by_impl {
            let actual: Value = serde_json::from_slice(&body)
                .unwrap_or_else(|e| panic!("{} json parse: {e}", c.id));
            assert_eq!(&actual, &by_impl.axum, "case {} json_by_impl.axum", c.id);
        } else if let Some(forbidden) = &c.expect.content_type_not_includes {
            let ct = content_type.unwrap_or_default().to_ascii_lowercase();
            assert!(
                !ct.contains(&forbidden.to_ascii_lowercase()),
                "case {} content-type must not include {forbidden}, got {ct}",
                c.id
            );
        } else {
            panic!(
                "case {} expect must set json, json_by_impl, body_equals_asset, or content_type_not_includes",
                c.id
            );
        }

        let _ = fs::remove_dir_all(&case_dir);
    }
}
