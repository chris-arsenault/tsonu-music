# Media Catalog Metadata

Catalog records are runtime database data and are not committed to this
repository. The repo owns migrations, TypeScript types, API implementation, and
infrastructure that read and write those records.

## RDS Layout

Shared Ahara RDS stores catalog metadata in:

```text
music_draft_releases
music_draft_songs
music_encode_jobs
music_published_releases
music_published_release_tracks
music_published_songs
```

Draft song and release edits are written through normal admin REST endpoints:
`POST` creates drafts, `PUT` updates drafts, and `DELETE` removes drafts. Encode
status is mirrored into `music_encode_jobs`. Publishing writes the public
release/song/track snapshots using existing recording-owned media paths, marks
the draft release published, and invalidates the frontend catalog routes.

## Song renames

Edit the song title in the admin header and save. A title change updates the
song name and slug, matching recording names/slugs, and every draft and published
release placement in one database transaction. Existing public snapshots receive
only the name changes; other unpublished edits remain drafts. No separate publish
or encode operation is required.

Names beginning with the old song title retain their version suffix, such as
`Working Title Demo` becoming `Final Name Demo`. Independently authored recording
or track titles and `versionTitle` labels remain intact. Release-local slug
collisions receive a numeric suffix. A song slug already owned by another song
rejects the entire save. Song, recording, release, track, and file IDs, media paths,
publication dates, visibility, and play-event rows remain unchanged.

Draft GET responses include `revision`. PUT requests must return that revision
in their JSON body. Stale saves return `409 stale_draft`; reload the record before
retrying. Publication checks the revisions it read before writing, so an in-flight
publish cannot undo a rename. Song PUT responses contain the canonical `song`,
affected draft `releases`, `renamed`, and an optional `cacheWarning`.

Old song URLs fall back to `/`; missing tracks fall back to their release page,
or `/` when that release no longer exists. No aliases or old-name redirects are
stored. Network/server failures remain errors rather than triggering a fallback.

The catalog API uses `Cache-Control: no-store`. After the transaction commits,
the API requests CloudFront invalidation for page metadata. That external cache
refresh is not part of the database transaction: a failure returns the saved
records with a warning, and another save retries invalidation. Already-open
public pages refresh their names when reloaded.

## S3 Layout

Generated media objects in `tsonu-music-media`:

```text
recordings/{recordingId}/files/{timestamp}/hls/master.m3u8
recordings/{recordingId}/files/{timestamp}/hls/{quality}/index.m3u8
recordings/{recordingId}/files/{timestamp}/hls/{quality}/segment_00000.ts
recordings/{recordingId}/files/{timestamp}/metadata.json
recordings/{recordingId}/files/{timestamp}/lossless.flac
```

Source masters live separately in `tsonu-music-masters`:

```text
masters/{recordingId}/source.{wav|aiff|flac}
```

Public catalog API responses must not include source bucket names, source keys,
S3 version IDs, or upload ETags. Those fields are draft/admin-only.

## Write Discipline

- Use stable IDs for songs, releases, recordings, tracks, assets, and jobs.
- Write draft metadata through the admin API's JSON REST endpoints; do not use
  HTTP conditional request headers for draft writes.
- Encode to fresh immutable media paths; publish their references in public RDS snapshots.
- Keep generated media paths versioned or content-addressed so public playback
  paths do not need replacement.
- The publish API updates RDS publication rows, then invalidates `/music`,
  `/releases/{releaseSlug}`, the release API response, and affected song pages.
- Treat `schemas/media-catalog/*.schema.json` as the public contract and
  `frontend/src/catalog/media-catalog.ts` as the frontend TypeScript mirror.

## Validation

Run:

```bash
make schema-validate
```

The validator checks the schema set for parseability, required identifiers, and
local `$ref` integrity. Runtime metadata instances are validated by the admin
and publish flows that create them, not by committed example data.
