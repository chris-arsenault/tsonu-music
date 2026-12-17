# Visualizer lab

Checked-in development harness for looking at and editing the visualizer. It is never deployed with
the public site. Only `devlab/audio/` is gitignored because its music is local test material.

```bash
cd frontend && pnpm dev:visualizer
```

Serves on <http://127.0.0.1:26010> — use port **26010** in Sulion.

Click **Start** to play a live **Performance**. The right rail explains the last musical cue
and shows the slow cycles. Switch to **Studio** for manual variation, the existing timed
schedule and the graph editor. **Editor** hides or restores the dock without losing the
document being edited. Release a captured document before switching back to Performance.
See the [Lab guide](../../docs/visualizer.md#performance) for the listening and blending rules.

The editor exists only here. The public `VisualizerPanel` does not import it, expose an editor button,
or respond to a debug query parameter.

## What it bypasses

The real surface reaches the kernel through the playback engine, an HLS switch, a React modal, and
the availability gate. This drives `startKernel` against a plain `<audio>` element instead, so a
constant can be changed and the page reloaded without any of that in the way.

Masks are served from the app's own `frontend/public/masks`, so mask-derived plugins are eligible
exactly as they are in the player. **Artwork** substitutes a mask PNG for a cover, which is what makes
the image-dream family reachable here.

## Audio

The track menu discovers `audio/*.ogg` and prefers `parallax.ogg` if present. The five
original tracks are mood beds from `../catalyst-castellum`, with their stems mixed down.
Regenerate with `bash ./sync-audio.sh`.

The stems are mixed rather than used individually on purpose: a single `pulse` or `noise` layer
occupies one part of the spectrum, so it exercises one band and leaves the rest of the feature bus at
zero. Mixed, each bed carries bass, midrange, and treble together, which is what the band levels and
excitation channels are built to separate.

## Reading the panel

- **persistence** and **drag** are what `core/persistence.ts` decided for this scene. A washed-out
  frame with high persistence is a different bug from one with low persistence.
- **level** meters against **excite** meters: a level bar pinned near full while its excitation bar
  stays near zero is the band-normalization failure that made the picture unresponsive.
- **branches** below two means the scene is not compositing anything, whatever it looks like.
