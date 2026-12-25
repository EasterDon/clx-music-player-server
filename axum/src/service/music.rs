use super::DbService;
use crate::error::AppError;
use crate::service::PgQuery;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, FromRow)]
struct MusicRow {
    id: i32,
    name: String,
    author: String,
}

/// 歌曲模型（含后端拼好的绝对媒体 URL）
#[derive(Serialize)]
pub struct Music {
    pub id: u64,
    pub name: String,
    pub author: String,
    pub mp3_url: String,
    pub cover_url: String,
}

/// 分页曲库页
#[derive(Serialize)]
pub struct MusicListPage {
    pub items: Vec<Music>,
    pub page: u32,
    pub page_size: u32,
    pub total: u64,
}

/// 查询参数先收成字符串，再在服务层校验，避免 serde 反序列化失败落到非 `{ error }` 体。
#[derive(Deserialize)]
pub struct MusicListQuery {
    pub page: Option<String>,
    pub page_size: Option<String>,
    pub q: Option<String>,
}

const DEFAULT_PAGE: u32 = 1;
const DEFAULT_PAGE_SIZE: u32 = 40;
const MAX_PAGE_SIZE: u32 = 100;

fn parse_u32_param(raw: Option<&str>, invalid_msg: &str) -> Result<Option<u32>, AppError> {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let n: i64 = s
        .parse()
        .map_err(|_| AppError::BadRequest(invalid_msg.into()))?;
    if n < 1 {
        return Err(AppError::BadRequest(invalid_msg.into()));
    }
    u32::try_from(n)
        .map(Some)
        .map_err(|_| AppError::BadRequest(invalid_msg.into()))
}

/// 与 `get_music_list` 使用同一套分页/搜索规范化规则（行为不变，便于单测）。
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct NormalizedMusicListQuery {
    pub page: u32,
    pub page_size: u32,
    pub q: String,
    pub offset: i64,
}

pub(crate) fn normalize_music_list_query(
    query: MusicListQuery,
) -> Result<NormalizedMusicListQuery, AppError> {
    let page = parse_u32_param(query.page.as_deref(), "page 必须为正整数")?.unwrap_or(DEFAULT_PAGE);
    let page_size_msg = format!("page_size 须为 1–{MAX_PAGE_SIZE}");
    let page_size = match parse_u32_param(query.page_size.as_deref(), &page_size_msg)? {
        None => DEFAULT_PAGE_SIZE,
        Some(n) if n <= MAX_PAGE_SIZE => n,
        Some(_) => return Err(AppError::BadRequest(page_size_msg)),
    };
    let q = query.q.unwrap_or_default().trim().to_string();
    let offset = i64::from(page.saturating_sub(1)) * i64::from(page_size);
    Ok(NormalizedMusicListQuery {
        page,
        page_size,
        q,
        offset,
    })
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum Note {
    Number(i32),
    Text(String),
}

#[derive(Debug, FromRow)]
struct SqlNotes {
    notes: serde_json::Value,
}

#[derive(Debug, FromRow)]
struct CountRow {
    total: i64,
}

impl DbService {
    /// 分页查询歌曲列表；`q` 匹配曲名或作者（不区分大小写）
    pub async fn get_music_list(
        pg_query: &PgQuery,
        query: MusicListQuery,
    ) -> Result<MusicListPage, AppError> {
        let NormalizedMusicListQuery {
            page,
            page_size,
            q,
            offset,
        } = normalize_music_list_query(query)?;

        let count = sqlx::query_as::<_, CountRow>(
            r#"SELECT COUNT(*)::bigint AS total FROM music
               WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR author ILIKE '%' || $1 || '%')"#,
        )
        .bind(&q)
        .fetch_one(&pg_query.pool)
        .await?;

        let rows = sqlx::query_as::<_, MusicRow>(
            r#"SELECT id, name, author FROM music
               WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR author ILIKE '%' || $1 || '%')
               ORDER BY id
               LIMIT $2 OFFSET $3"#,
        )
        .bind(&q)
        .bind(i64::from(page_size))
        .bind(offset)
        .fetch_all(&pg_query.pool)
        .await?;

        let base = &pg_query.public_base_url;
        let items = rows
            .into_iter()
            .map(|row| {
                let id = u64::try_from(row.id).unwrap_or(0);
                Music {
                    id,
                    name: row.name,
                    author: row.author,
                    mp3_url: format!("{base}/clx/media/{id}/music.mp3"),
                    cover_url: format!("{base}/clx/media/{id}/music.jpg"),
                }
            })
            .collect();

        Ok(MusicListPage {
            items,
            page,
            page_size,
            total: u64::try_from(count.total.max(0)).unwrap_or(0),
        })
    }

    /// 通过 id 获取字母谱
    pub async fn get_notes(pg_query: &PgQuery, song_id: u64) -> Result<Vec<Note>, AppError> {
        let result = sqlx::query_as::<_, SqlNotes>("SELECT notes FROM notation WHERE id = $1")
            .bind(song_id as i64)
            .fetch_one(&pg_query.pool)
            .await?;
        let notes: Vec<Note> =
            serde_json::from_value(result.notes).map_err(|_| AppError::Internal)?;
        Ok(notes)
    }

    /// 通过 id 获取歌词
    pub async fn get_lyrics(pg_query: &PgQuery, song_id: u64) -> Result<String, AppError> {
        let path = pg_query.assets_path.join(format!("{song_id}/music.lrc"));
        Ok(tokio::fs::read_to_string(path).await?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::service::AppState;
    use sqlx::postgres::PgPoolOptions;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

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

    fn lazy_state(assets_path: PathBuf, public_base_url: &str) -> AppState {
        let pool = PgPoolOptions::new()
            .connect_lazy("postgres://clx:clx@127.0.0.1:1/clx_test_unused")
            .expect("lazy pool");
        AppState::new(pool, public_base_url.to_string(), assets_path)
    }

    #[test]
    fn normalize_defaults_and_trims_q() {
        let normalized = normalize_music_list_query(MusicListQuery {
            page: None,
            page_size: None,
            q: Some("  星  ".into()),
        })
        .expect("defaults ok");
        assert_eq!(
            normalized,
            NormalizedMusicListQuery {
                page: 1,
                page_size: 40,
                q: "星".into(),
                offset: 0,
            }
        );
    }

    #[test]
    fn normalize_computes_offset_for_page_two() {
        let normalized = normalize_music_list_query(MusicListQuery {
            page: Some("2".into()),
            page_size: Some("10".into()),
            q: None,
        })
        .expect("page 2 ok");
        assert_eq!(normalized.page, 2);
        assert_eq!(normalized.page_size, 10);
        assert_eq!(normalized.offset, 10);
        assert_eq!(normalized.q, "");
    }

    #[test]
    fn normalize_accepts_page_size_boundaries() {
        for size in ["1", "100"] {
            let normalized = normalize_music_list_query(MusicListQuery {
                page: Some("1".into()),
                page_size: Some(size.into()),
                q: None,
            })
            .unwrap_or_else(|_| panic!("page_size {size} should be accepted"));
            assert_eq!(normalized.page_size, size.parse::<u32>().unwrap());
        }
    }

    #[test]
    fn normalize_rejects_page_zero_and_non_numeric() {
        for page in [Some("0".into()), Some("-1".into()), Some("abc".into())] {
            let err = normalize_music_list_query(MusicListQuery {
                page,
                page_size: None,
                q: None,
            })
            .expect_err("invalid page");
            match err {
                AppError::BadRequest(msg) => assert_eq!(msg, "page 必须为正整数"),
                other => panic!("expected BadRequest, got {other:?}"),
            }
        }
    }

    #[test]
    fn normalize_rejects_page_size_out_of_range() {
        for page_size in [Some("0".into()), Some("101".into())] {
            let err = normalize_music_list_query(MusicListQuery {
                page: None,
                page_size,
                q: None,
            })
            .expect_err("invalid page_size");
            match err {
                AppError::BadRequest(msg) => assert_eq!(msg, "page_size 须为 1–100"),
                other => panic!("expected BadRequest, got {other:?}"),
            }
        }
    }

    #[test]
    fn note_serde_matches_openapi_oneof() {
        let notes: Vec<Note> =
            serde_json::from_value(serde_json::json!(["q", 120, "w"])).expect("parse notes");
        assert_eq!(
            notes,
            vec![
                Note::Text("q".into()),
                Note::Number(120),
                Note::Text("w".into()),
            ]
        );
        let roundtrip = serde_json::to_value(&notes).expect("serialize");
        assert_eq!(roundtrip, serde_json::json!(["q", 120, "w"]));
    }

    #[test]
    fn note_serde_rejects_object_items() {
        let err = serde_json::from_value::<Vec<Note>>(serde_json::json!([{"k": 1}]))
            .expect_err("object note item must fail deserialization");
        let msg = err.to_string();
        assert!(
            msg.contains("untagged enum Note") || msg.contains("did not match any variant"),
            "unexpected serde error: {msg}"
        );
    }

    #[tokio::test]
    async fn get_lyrics_reads_existing_file() {
        let tmp = TempDir::new("clx-axum-lyrics");
        let song_dir = tmp.path().join("5");
        fs::create_dir_all(&song_dir).expect("song dir");
        fs::write(song_dir.join("music.lrc"), "[00:01.00]hello").expect("write lrc");

        let state = lazy_state(tmp.path().clone(), "https://clx.example.com");
        let lyrics = DbService::get_lyrics(&state, 5)
            .await
            .expect("lyrics should load");
        assert_eq!(lyrics, "[00:01.00]hello");
    }

    #[tokio::test]
    async fn get_lyrics_missing_file_maps_to_not_found() {
        let tmp = TempDir::new("clx-axum-lyrics-missing");
        let state = lazy_state(tmp.path().clone(), "https://clx.example.com");
        let err = DbService::get_lyrics(&state, 99)
            .await
            .expect_err("missing lyrics");
        assert!(
            matches!(err, AppError::NotFound),
            "expected NotFound, got {err:?}"
        );
    }
}
