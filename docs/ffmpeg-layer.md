# FFmpeg Lambda Layer

The encoder Lambda uses a dedicated layer containing static `ffmpeg` and
`ffprobe` binaries at:

```text
/opt/bin/ffmpeg
/opt/bin/ffprobe
```

Build the layer artifact before `terraform apply`:

```bash
scripts/build-ffmpeg-layer.sh
```

The script downloads the pinned John Van Sickle FFmpeg 7.0.2 static Linux
archive, verifies its SHA-256 digest, copies only `ffmpeg`, `ffprobe`, and
license/readme files into the Lambda layer layout, then creates:

```text
backend/target/lambda-layers/ffmpeg/ffmpeg-layer.zip
```

If the primary host does not return the pinned archive, the script downloads an
Internet Archive snapshot of the same file (`FFMPEG_ARCHIVE_MIRROR_URL`). The
SHA-256 check applies to both sources. When changing the pinned version, update
the URL, the mirror URL, and the checksum together.

The zip is larger than Lambda's direct upload limit, so Terraform uploads it to
the private `tsonu-music-lambda-artifacts` S3 bucket and publishes the layer
from that object version. The unzipped layer remains below Lambda's combined
function-plus-layer limit.
