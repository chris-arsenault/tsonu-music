use super::*;
use crate::{
    build_published_release, build_published_song, build_published_track, DraftRelease, DraftSong,
};
use serde_json::json;
use sqlx::postgres::PgConnectOptions;

async fn draft(pool: &PgPool, id: &str) -> Value {
    serde_json::from_str(&get_draft_song(pool, id).await.unwrap().text).unwrap()
}

async fn seed(pool: &PgPool) -> (crate::PublishedRelease, crate::PublishedSong) {
    let song = json!({"schemaVersion":1,"entityType":"draftSong","songId":"song_working",
    "title":"Working Title","slug":"working-title","artistName":"Tsonu","description":"Published notes",
    "recordings":[{"recordingId":"recording_working","title":"Working Title Demo","slug":"working-title-demo",
        "versionTitle":"Demo","versionType":"demo","explicit":false,"durationSeconds":180,
        "files":[
            {"fileId":"file_master","kind":"hls-master","path":"recordings/recording_working/files/1/hls/master.m3u8","mimeType":"application/vnd.apple.mpegurl"},
            {"fileId":"file_192","kind":"hls-rendition","quality":"aac-192","path":"recordings/recording_working/files/1/hls/192/index.m3u8","mimeType":"application/vnd.apple.mpegurl"},
            {"fileId":"file_320","kind":"hls-rendition","quality":"aac-320","path":"recordings/recording_working/files/1/hls/320/index.m3u8","mimeType":"application/vnd.apple.mpegurl"}
        ]}]});
    create_draft_song(pool, "song_working", &song)
        .await
        .unwrap();
    let song: DraftSong = serde_json::from_value(song).unwrap();
    let published_song = build_published_song(&song);
    let mut last_release = None;
    for suffix in ["one", "two"] {
        let release = json!({"schemaVersion":1,"entityType":"draftRelease","releaseId":format!("release_{suffix}"),
            "title":format!("Album {suffix}"),"slug":format!("album-{suffix}"),"artistName":"Tsonu","releaseKind":"album",
            "releaseStatus":"official","publishState":"published","releaseDate":"2026-01-01","artwork":{},
            "tracks":[{"trackId":format!("track_{suffix}"),"songId":"song_working","recordingId":"recording_working",
                "title":"Working Title","slug":"working-title","discNumber":1,"trackNumber":1}]});
        create_draft_release(pool, release["releaseId"].as_str().unwrap(), &release)
            .await
            .unwrap();
        let release: DraftRelease = serde_json::from_value(release).unwrap();
        let track = build_published_track(&release.tracks[0], &song, &song.recordings[0]).unwrap();
        let published = build_published_release(
            &release,
            Visibility::Public,
            "2026-01-01T00:00:00Z".into(),
            vec![track],
        )
        .unwrap();
        replace_publication(
            pool,
            &published,
            std::slice::from_ref(&published_song),
            180.,
            1,
            &[("song_working".into(), 1)],
        )
        .await
        .unwrap();
        last_release = Some(published);
    }
    sqlx::query("INSERT INTO music_play_events (dedupe_key,event_type,release_id,track_id,song_id,recording_id,site_session_id,playback_session_id,occurred_at)
        VALUES ('test','play_start','release_one','track_one','song_working','recording_working','session','playback',now())")
        .execute(pool).await.unwrap();
    (last_release.unwrap(), published_song)
}

#[tokio::test]
#[ignore = "requires an isolated PostgreSQL database: TSONU_TEST_DATABASE_URL"]
async fn atomic_song_rename_database() {
    let url = std::env::var("TSONU_TEST_DATABASE_URL")
        .expect("set TSONU_TEST_DATABASE_URL to an isolated test database");
    let options: PgConnectOptions = url.parse().unwrap();
    assert!(
        matches!(options.get_host(), "127.0.0.1" | "localhost"),
        "test database must be local"
    );
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await
        .unwrap();
    // This test owns an empty disposable database, never a deployed catalog.
    let exists: bool = sqlx::query_scalar("SELECT to_regclass('music_draft_songs') IS NOT NULL")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(!exists, "test requires a fresh empty database");
    for migration in [
        include_str!("../../../../db/migrations/001_create_music_catalog.sql"),
        include_str!("../../../../db/migrations/002_release_song_recording_model.sql"),
        include_str!("../../../../db/migrations/003_backend_play_events.sql"),
        include_str!("../../../../db/migrations/004_recording_files_media_model.sql"),
    ] {
        sqlx::raw_sql(migration).execute(&pool).await.unwrap();
    }
    let (old_release, old_song) = seed(&pool).await;
    let before = draft(&pool, "song_working").await;
    let old_draft_release: Value =
        serde_json::from_str(&get_draft_release(&pool, "release_one").await.unwrap().text).unwrap();
    let mut next = before.clone();
    next["title"] = "Final Name".into();
    next["description"] = "Unpublished notes".into();
    let result = save_song(&pool, "song_working", &next).await.unwrap();
    assert!(result.renamed);
    assert_eq!(result.releases.len(), 2);
    assert_eq!(result.song["revision"], 2);
    assert_eq!(result.song["recordings"][0]["title"], "Final Name Demo");
    assert_eq!(
        result.song["recordings"][0]["files"],
        before["recordings"][0]["files"]
    );
    assert!(get_public_song_by_slug(&pool, "working-title")
        .await
        .is_err());
    let published = get_public_song_by_slug(&pool, "final-name").await.unwrap();
    assert_eq!(published.description.as_deref(), Some("Published notes"));
    assert_eq!(published.placements.len(), 2);
    for suffix in ["one", "two"] {
        let release: Value = serde_json::from_str(
            &get_public_release_by_slug(&pool, &format!("album-{suffix}"))
                .await
                .unwrap()
                .text,
        )
        .unwrap();
        assert_eq!(release["tracks"][0]["title"], "Final Name");
        assert_eq!(release["tracks"][0]["slug"], "final-name");
        assert_eq!(release["tracks"][0]["recordingTitle"], "Final Name Demo");
        assert_eq!(release["publishedAt"], "2026-01-01T00:00:00Z");
        let row = sqlx::query("SELECT title, slug, document FROM music_published_release_tracks WHERE release_id = $1")
            .bind(format!("release_{suffix}")).fetch_one(&pool).await.unwrap();
        assert_eq!(row.get::<String, _>("title"), "Final Name");
        assert_eq!(row.get::<String, _>("slug"), "final-name");
        assert_eq!(
            row.get::<Json<Value>, _>("document").0,
            release["tracks"][0]
        );
    }
    let plays: i64 = sqlx::query_scalar("SELECT count(*) FROM music_play_events")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(plays, 1, "rename must not delete play history");
    assert_eq!(
        save_song(&pool, "song_working", &before)
            .await
            .err()
            .unwrap()
            .code,
        "stale_draft"
    );
    assert_eq!(
        update_draft_release(&pool, "release_one", &old_draft_release)
            .await
            .err()
            .unwrap()
            .code,
        "stale_draft"
    );
    assert_eq!(
        replace_publication(
            &pool,
            &old_release,
            &[old_song],
            180.,
            1,
            &[("song_working".into(), 1)]
        )
        .await
        .err()
        .unwrap()
        .code,
        "stale_draft"
    );

    // Fail after draft placements have already been changed. Every earlier write
    // must roll back, including revisions and the draft song's submitted notes.
    sqlx::query(
        "INSERT INTO music_published_songs (song_id,slug,title,artist_name,document)
        VALUES ('song_taken','taken','Taken','Tsonu','{}')",
    )
    .execute(&pool)
    .await
    .unwrap();
    let mut collision = result.song.clone();
    collision["title"] = "Taken".into();
    assert_eq!(
        save_song(&pool, "song_working", &collision)
            .await
            .err()
            .unwrap()
            .code,
        "db_unique_conflict"
    );
    assert_eq!(draft(&pool, "song_working").await, result.song);
    for release in &result.releases {
        let actual: Value = serde_json::from_str(
            &get_draft_release(&pool, release["releaseId"].as_str().unwrap())
                .await
                .unwrap()
                .text,
        )
        .unwrap();
        assert_eq!(&actual, release);
    }
    assert!(get_public_song_by_slug(&pool, "final-name").await.is_ok());

    let mut second = result.song.clone();
    second["title"] = "Second Final".into();
    let mut third = result.song.clone();
    third["title"] = "Third Final".into();
    let (left, right) = tokio::join!(
        save_song(&pool, "song_working", &second),
        save_song(&pool, "song_working", &third)
    );
    assert_ne!(
        left.is_ok(),
        right.is_ok(),
        "concurrent stale renames cannot both succeed"
    );
    pool.close().await;
}
