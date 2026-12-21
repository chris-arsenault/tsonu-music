# Olos integration

[Olos](https://github.com/chris-arsenault/olos) owns the WebGL2 visualizer, audio analysis,
React panel, graph editor, assets and Studio. The Tsonu frontend uses the main
branch of its Git repository. Normal installs need no sibling checkout.

## Playback

[StickyPlayer](../frontend/src/music/StickyPlayer.tsx) lazy-loads the panel on supported
browsers. [MusicPlayerContext](../frontend/src/music/MusicPlayerContext.tsx) owns the
persistent audio element, selected track, artwork, HLS engine and buffer telemetry.

The panel calls `prepareVisualizerPlayback` during the launch gesture. Tsonu switches
eligible native playback to hls.js and preserves playback position. Olos waits for an
active engine before connecting the audio tap. Safari keeps native HLS.
See [ADR-0006](./adr/0006-hls-js-visualizer-playback-policy.md).

[The Vite config](../frontend/vite.config.ts) uses `olos/vite` to bundle the audio worklet
and serve the masks at `/masks/`. Keep that path aligned with CloudFront. The panel's
styles join the site's single entry stylesheet. Tsonu styles the launcher button.

## Updating Olos

The [Follow main workflow](../.github/workflows/follow-main.yml) runs twice an hour. When Olos
has a new commit on main, the workflow updates `pnpm-lock.yaml`, runs the frontend checks, pushes
to main and starts the CI workflow, which deploys the site.

To update sooner, run `pnpm update olos --no-save` in `frontend/` and commit the lockfile.

## Studio

From a peer checkout, run `cd ../olos && pnpm install && pnpm dev` and open
[Olos Studio](http://localhost:26010). See the [Studio guide](https://github.com/chris-arsenault/olos/blob/main/studio/README.md)
and [engine documentation](https://github.com/chris-arsenault/olos/blob/main/docs/visualizer.md).
