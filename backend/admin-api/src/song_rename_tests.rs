use crate::song_rename::SongRename;
use serde_json::json;

#[test]
fn rename_preserves_versions_custom_labels_and_identity() {
    let original =
        json!({"songId":"song_working", "title":"Working Title", "slug":"working-title"});
    let rename = SongRename::new(&original, &json!({"title":"Final Name"})).unwrap();
    let mut song = json!({"songId":"song_working", "recordings":[
        {"recordingId":"recording_demo", "title":"Working Title Demo", "slug":"working-title-demo", "versionTitle":"Demo", "files":[{"path":"unchanged"}]},
        {"recordingId":"recording_other", "title":"Independent Version", "slug":"independent-version"}
    ]});
    rename.song(&mut song);
    assert_eq!(song["recordings"][0]["title"], "Final Name Demo");
    assert_eq!(song["recordings"][0]["slug"], "final-name-demo");
    assert_eq!(song["recordings"][0]["recordingId"], "recording_demo");
    assert_eq!(song["recordings"][0]["files"][0]["path"], "unchanged");
    assert_eq!(song["recordings"][0]["versionTitle"], "Demo");
    assert_eq!(song["recordings"][1]["title"], "Independent Version");
    assert_eq!(song["songId"], "song_working");
}

#[test]
fn rename_handles_older_publication_and_slug_collisions_without_changing_other_tracks() {
    let rename = SongRename::new(
        &json!({"songId":"song_working", "title":"Draft Name", "slug":"draft-name"}),
        &json!({"title":"Final Name"}),
    )
    .unwrap();
    let other = json!({"songId":"song_other", "title":"Keep This", "slug":"final-name", "trackId":"track_other"});
    let mut release = json!({"tracks":[
        {"songId":"song_working", "songTitle":"Working Title", "recordingTitle":"Working Title (Live)", "title":"Working Title", "slug":"working-title", "trackId":"track_old"},
        other.clone(),
        {"songId":"song_working", "songTitle":"Working Title", "recordingTitle":"Working Title Demo", "title":"Working Title (Demo)", "slug":"working-title-demo", "trackId":"track_demo"}
    ]});
    rename.release(&mut release).unwrap();
    assert_eq!(release["tracks"][0]["title"], "Final Name");
    assert_eq!(release["tracks"][0]["recordingTitle"], "Final Name (Live)");
    assert_eq!(release["tracks"][0]["slug"], "final-name-2");
    assert_eq!(release["tracks"][0]["trackId"], "track_old");
    assert_eq!(release["tracks"][1], other);
    assert_eq!(release["tracks"][2]["title"], "Final Name (Demo)");
    assert_eq!(release["tracks"][2]["slug"], "final-name-demo");
}
