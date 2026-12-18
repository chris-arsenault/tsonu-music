# Testing

`make ci` runs the normal repository checks:

- frontend lint, typecheck, and Vitest unit tests
- Rust clippy, formatting, and library tests
- JSON manifest validation
- Terraform formatting check

The first-party player has unit coverage for catalog manifest loading and RUM
event payload emission. Backend tests cover manifest publication, media upload
validation, RUM summary aggregation, and encode job event construction.

The atomic song-rename integration test uses a fresh, disposable PostgreSQL
database on localhost. It applies the repository migrations and verifies multiple
release placements, published row/document agreement, preserved media and play
history, collision rollback, and stale/concurrent write rejection:

```bash
cd backend
TSONU_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/tsonu_rename_test cargo test -p admin-api atomic_song_rename_database -- --ignored
```

Use an isolated test instance; the test refuses an existing catalog. If the test
instance requires a secret in this environment, run the command through
`with-cred --`; other installations can provide ordinary environment variables.

## Visualizer

Tsonu tests playback engine selection in `frontend/src/music/playback-engine.test.ts`.
The [Olos test suite and render harness](https://github.com/chris-arsenault/olos/blob/main/docs/testing.md)
cover the renderer, audio analysis, compositions and Studio.

## Local Encode Fixture

`make test-encode-fixture` runs the ignored encoder fixture test. It requires
`ffmpeg` and `ffprobe` on `PATH`, generates a one-second WAV fixture locally,
then verifies ffprobe metadata, HLS rendition generation, master playlist
generation, and FLAC output.

This target is intentionally separate from `make ci` because developer and CI
machines may not have system ffmpeg installed outside the Lambda layer build.
