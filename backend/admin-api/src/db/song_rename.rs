use super::{map_db_read_error, map_db_write_error};
use crate::{song_rename::SongRename, ApiError};
use chrono::{SecondsFormat, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{types::Json, PgConnection, PgPool, Row};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SongSaveResult {
    pub song: Value,
    pub releases: Vec<Value>,
    pub renamed: bool,
    #[serde(skip)]
    pub published: bool,
    pub cache_warning: Option<String>,
}

pub(super) fn stale_draft() -> ApiError {
    ApiError::new(
        lambda_http::http::StatusCode::CONFLICT,
        "stale_draft",
        "This record changed since it was loaded. Reload it before saving.",
    )
}

pub(super) fn with_revision(mut document: Value, revision: i64) -> Value {
    document["revision"] = revision.into();
    document
}

pub async fn save_song(
    pool: &PgPool,
    song_id: &str,
    document: &Value,
) -> Result<SongSaveResult, ApiError> {
    super::drafts::draft_song_fields(song_id, document)?;
    let mut tx = pool.begin().await.map_err(map_db_write_error)?;
    let row = sqlx::query(
        "SELECT document, revision FROM music_draft_songs WHERE song_id = $1 FOR UPDATE",
    )
    .bind(song_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_db_read_error)?
    .ok_or_else(|| ApiError::not_found(format!("draft song not found: {song_id}")))?;
    let revision: i64 = row.get("revision");
    if document["revision"].as_i64() != Some(revision) {
        return Err(stale_draft());
    }
    let previous = row.get::<Json<Value>, _>("document").0;
    let mut song = document.clone();
    song.as_object_mut().unwrap().remove("revision");
    song["title"] = song["title"].as_str().unwrap().trim().into();
    let rename = SongRename::new(&previous, &song);
    let mut releases = Vec::new();
    if let Some(rename) = &rename {
        crate::validate_slug(&rename.slug, "songSlug")?;
        rename.song(&mut song);
        releases = rename_draft_releases(&mut tx, rename).await?;
        rename_publication(&mut tx, rename).await?;
    }
    crate::validate_draft_song_document(song_id, &song)?;
    super::drafts::draft_song_fields(song_id, &song)?;
    sqlx::query(
        "UPDATE music_draft_songs SET title = $2, slug = $3, document = $4,
        revision = revision + 1, updated_at = now() WHERE song_id = $1",
    )
    .bind(song_id)
    .bind(song["title"].as_str())
    .bind(song["slug"].as_str())
    .bind(Json(&song))
    .execute(&mut *tx)
    .await
    .map_err(map_db_write_error)?;
    let published: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM music_published_songs WHERE song_id = $1)",
    )
    .bind(song_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(map_db_read_error)?;
    tx.commit().await.map_err(map_db_write_error)?;
    Ok(SongSaveResult {
        song: with_revision(song, revision + 1),
        releases,
        renamed: rename.is_some(),
        published,
        cache_warning: None,
    })
}

async fn rename_draft_releases(
    conn: &mut PgConnection,
    rename: &SongRename,
) -> Result<Vec<Value>, ApiError> {
    let rows = sqlx::query(
        "SELECT release_id, document, revision FROM music_draft_releases
        WHERE document->'tracks' @> $1::jsonb ORDER BY release_id FOR UPDATE",
    )
    .bind(Json(json!([{ "songId": rename.song_id }])))
    .fetch_all(&mut *conn)
    .await
    .map_err(map_db_read_error)?;
    let mut releases = Vec::new();
    for row in rows {
        let mut document = row.get::<Json<Value>, _>("document").0;
        rename.release(&mut document)?;
        document["updatedAt"] = Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true).into();
        sqlx::query(
            "UPDATE music_draft_releases SET document = $2, revision = revision + 1,
            updated_at = now() WHERE release_id = $1",
        )
        .bind(row.get::<String, _>("release_id"))
        .bind(Json(&document))
        .execute(&mut *conn)
        .await
        .map_err(map_db_write_error)?;
        releases.push(with_revision(document, row.get::<i64, _>("revision") + 1));
    }
    Ok(releases)
}

async fn rename_publication(conn: &mut PgConnection, rename: &SongRename) -> Result<(), ApiError> {
    // Patch only names in existing snapshots: unpublished edits, visibility,
    // publication dates, media, and play-event foreign keys stay untouched.
    sqlx::query("UPDATE music_published_songs SET title = $2, slug = $3,
        document = document || jsonb_build_object('title', $2::text, 'slug', $3::text), updated_at = now()
        WHERE song_id = $1")
        .bind(&rename.song_id).bind(&rename.title).bind(&rename.slug)
        .execute(&mut *conn).await.map_err(map_db_write_error)?;
    let rows = sqlx::query(
        "SELECT release_id, document FROM music_published_releases
        WHERE document->'tracks' @> $1::jsonb ORDER BY release_id FOR UPDATE",
    )
    .bind(Json(json!([{ "songId": rename.song_id }])))
    .fetch_all(&mut *conn)
    .await
    .map_err(map_db_read_error)?;
    for row in rows {
        let release_id: String = row.get("release_id");
        let mut document = row.get::<Json<Value>, _>("document").0;
        rename.release(&mut document)?;
        // Move this song's slugs aside before assigning the final set, so a
        // variant can take another variant's previous slug inside the transaction.
        sqlx::query(
            "UPDATE music_published_release_tracks SET slug = '/rename/' || track_id
            WHERE release_id = $1 AND song_id = $2",
        )
        .bind(&release_id)
        .bind(&rename.song_id)
        .execute(&mut *conn)
        .await
        .map_err(map_db_write_error)?;
        for track in document["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|track| track["songId"] == rename.song_id)
        {
            sqlx::query(
                "UPDATE music_published_release_tracks SET title = $3, slug = $4,
                song_title = $5, recording_title = $6, document = $7, updated_at = now()
                WHERE release_id = $1 AND track_id = $2",
            )
            .bind(&release_id)
            .bind(track["trackId"].as_str())
            .bind(track["title"].as_str())
            .bind(track["slug"].as_str())
            .bind(track["songTitle"].as_str())
            .bind(track["recordingTitle"].as_str())
            .bind(Json(track))
            .execute(&mut *conn)
            .await
            .map_err(map_db_write_error)?;
        }
        sqlx::query("UPDATE music_published_releases SET document = $2, updated_at = now() WHERE release_id = $1")
            .bind(&release_id).bind(Json(document)).execute(&mut *conn).await.map_err(map_db_write_error)?;
    }
    Ok(())
}
