use super::{map_db_read_error, map_db_write_error, song_rename::stale_draft};
use crate::{draft_release_key, ApiError, WriteResult};
use sqlx::{PgConnection, PgPool};

// Match rename's lock order. A publication prepared before a rename must not
// restore the old names after that rename commits.
pub(super) async fn check_publication_revisions(
    conn: &mut PgConnection,
    release_id: &str,
    release_revision: i64,
    song_revisions: &[(String, i64)],
) -> Result<(), ApiError> {
    let mut songs = song_revisions.to_vec();
    songs.sort();
    songs.dedup();
    for (song_id, expected) in songs {
        let actual: Option<i64> = sqlx::query_scalar(
            "SELECT revision FROM music_draft_songs WHERE song_id = $1 FOR UPDATE",
        )
        .bind(song_id)
        .fetch_optional(&mut *conn)
        .await
        .map_err(map_db_read_error)?;
        if actual != Some(expected) {
            return Err(stale_draft());
        }
    }
    let actual: Option<i64> = sqlx::query_scalar(
        "SELECT revision FROM music_draft_releases WHERE release_id = $1 FOR UPDATE",
    )
    .bind(release_id)
    .fetch_optional(&mut *conn)
    .await
    .map_err(map_db_read_error)?;
    if actual != Some(release_revision) {
        return Err(stale_draft());
    }
    Ok(())
}

pub async fn mark_draft_release_published(
    pool: &PgPool,
    release_id: &str,
) -> Result<WriteResult, ApiError> {
    let revision: i64 = sqlx::query_scalar("UPDATE music_draft_releases SET publish_state = 'published',
        document = document || jsonb_build_object('publishState', 'published', 'updatedAt', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')),
        revision = revision + 1, updated_at = now() WHERE release_id = $1 RETURNING revision")
        .bind(release_id).fetch_one(pool).await.map_err(map_db_write_error)?;
    Ok(WriteResult {
        bucket: "rds".into(),
        key: draft_release_key(release_id),
        e_tag: Some(format!("\"rev-{revision}\"")),
        version_id: None,
    })
}
