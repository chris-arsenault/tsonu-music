# Visualizer

A real-time WebGL2 music visualizer on the public player. A microkernel owns playback
synchronization, audio feature extraction, GPU resources, render-graph construction, layer
composition, plugin scheduling, and performance budgeting. Every visual behavior is a plugin.

Requirements are specified in [visualizer-spec.md](./visualizer-spec.md); section numbers throughout
the code refer to it. Decisions are recorded in [adr/](./adr).

## Surface

An **Open visualizer** button sits beside the player's seek bar. The player's existing left-hand
artwork remains the only album thumbnail. Opening the modal starts the kernel; closing it stops the
kernel. Chromium and Firefox show the button because they can switch to the required hls.js playback
path. Safari remains on native HLS and does not offer the visualizer.

The public modal has no graph editor or debug-query access. Authoring is confined to the checked-in
Visualizer Lab so development instruments and React Flow never enter the public application graph.

## What plays

The player rotates through eight authored compositions. Each is a complete, editable plugin graph.
Each play gets fresh instance seeds. The scheduler covers the catalogue before repeating a piece.

| Composition | Opening | Second passage | Earliest change of piece |
| --- | --- | --- | --- |
| Filament | Strikes run along a folded ribbon. Repeated hits wind it into a second loop. A separate vortex stirs the dust. | Midrange opens the folds. A spiral carries the trails for longer. | 44 s |
| Tidelands | A spectrogram travels from the horizon toward the viewer. Strikes ripple through a crescent above the ridges. | Low mids move the disc toward eclipse. Attacks pick out the corona. | 38 s |
| Vesper | Bass sets the forward speed through a vaulted hall. The stained glass and its reflection respond to the same impulse. | The arches recede as the window grows toward the viewer. Bass disturbs the water. | 40 s |
| Verdigris | One flow field shapes the marbling, a gold tree from the mask library and the returning image. | Midrange tears the gold along the current and bass reverses the travelling glint. | 36 s |
| Moth | Rings shine through a tracery mask. A bass-driven field bends the scales and inkblot together. | The veins spread beyond the wings as the pigment shifts into a neighbouring hue. | 36 s |
| Orrery | A chrome crown turns above a sunset. Two small satellites swell out of phase. | The camera moves inside the dial and the pearl expands when the pulses coincide. | 42 s |
| Acid Bloom | Two oil plates circulate behind a screen-printed flower. | The petals expand and an eye opens and closes as the plates fall in and out of phase. | 36 s |
| Sideband | A train passes a city whose reflection is pulled by a current. | The same current pulls blocks out of previous frames. A repair band restores the skyline. | 38 s |

At half the time in the table, the next onset of strength 0.42 or higher cues the second passage.
After four seconds without that accent, the passage starts anyway. At the full time, the next such
accent starts a new piece, with a nine-second limit on the wait. These timers count active playback.
A track change starts another piece when playback owns the graph. Under reduced motion
the scheduler holds one composition for the track.

See [ADR-0020](./adr/0020-visualizer-authored-programme.md).

## Visualizer Lab and editor

Run `cd frontend && pnpm dev:visualizer`, then open <http://127.0.0.1:26010> and click **Start**. The
Lab drives the kernel against local music without the public player, HLS switching, or availability
gate. Its editor opens below the canvas and carries three tabs: the scene graph, the audio feature
meters, and the playback, performance and GPU readouts. Only `frontend/devlab/audio/` is ignored;
the Lab itself is checked in.

Use **Composition** to audition a specific piece or **New scene** to move through the catalogue.
For pieces with authored choices, **Variation** changes one axis in the current passage. Try
Moth with the same current and silk, then switch the fold from horizontal to four-way.
**Freeze** holds the passage while comparing options. Capturing the result gives the editor
the resolved graph with those choices baked in.
**Second passage** cues the change immediately, keeping the current seeds and accumulated motion.
**Freeze** holds the schedule while audio and simulation continue. **Capture scene** puts the
current passage under editor control and makes its inherited bindings, seeds, grade and feedback
available for editing. A captured graph survives track and artwork changes. The Lab pins full
quality while editing. **Release to scheduler** resumes automatic playback with a fresh piece.

Select an image output to see that stage on the canvas. Muting a node removes its contribution
and drops work that no longer reaches the image. To study Filament, compare the threads, dust and
combined image. In Tidelands, compare the depth texture with the lit ridges and sky.

The graph shows more than the document's own edges. The layer stack — every colour output nothing
else consumes, which is what actually reaches the screen — is drawn as dashed edges into the stage
that consumes it. The kernel's own stages appear as nodes in the order they run: palette, composite,
grade, canvas. Each is inspectable and shows the values it is running with.

While a document is in control the graph is editable. Nodes drag, links are drawn between sockets and
cut with Delete, double-clicking the canvas opens a searchable catalog, and dropping a link on empty
canvas opens the same search narrowed to plugins that could take it. A link the canvas refuses is one
the compiler would have rejected: both ask `portsCompatible`. Derived connections — the layer stack
and the kernel chain — cannot be cut, and say so rather than appearing to work.

Selecting a node opens an inspector beside the canvas: its parameters, what drives each of them with
the binding's feature, mode, range, curve, attack, release and polarity, its seed, and mute, clone and
remove. A parameter can be converted to an input, which draws its driver as a node wired into a socket
— ComfyUI's convert-widget-to-input, and promotion is per parameter so the one under investigation
becomes visible wiring while the rest stay as rows. The grade's values are ordinary parameters, and
each layer's blend mode and opacity can be overridden from the composite stage. Ctrl+Z and
Ctrl+Shift+Z step the history.

A parameter or binding change reaches the running instance without recompiling, so a value can be
dragged while watching what it does; a topology change recompiles and keeps the instances it did not
touch, so editing one edge does not reset the simulations around it. An edit that does not resolve
leaves the previous graph rendering and reports why, against the node or edge at fault.

A captured document is autosaved and reopened by **Restore last**, exported as a JSON file, and
imported from one. **Copy fixture** writes the scene to the clipboard as a test file that resolves it
against the live catalog, so a fault found by watching becomes a test that fails when it returns.
`frontend/src/visualizer/captured-scene.fixture.test.ts` is one such file, emitted by that button and
committed unchanged. A document carries the format version it was written against; one from a newer
build is refused rather than misread, and one from an older build is migrated.

## Layout

`frontend/src/visualizer/` splits along the boundary
[ADR-0003](./adr/0003-visualizer-pure-core-thin-shell.md) draws.

| Directory | Contents |
| --------- | -------- |
| `core/` | Pure decision logic over plain data, unit-tested in the Node environment |
| `host/` | Web Audio, WebGL2 device, frame loop; gathers state and applies core decisions |
| `plugins/` | The plugin catalog, one directory per category |
| `ui/` | Public React surface, plus editor components in `ui/editor/` mounted only by the Lab |
| `../devlab/` | Checked-in Visualizer Lab and the sole editor entry point; local music is ignored |

The whole subsystem loads as a dynamic chunk on first activation and is absent from the initial
player bundle.

## Audio

Analysis runs in an AudioWorklet on the audio render thread. It computes level, six frequency bands,
spectral centroid, spectral flux, onsets, and beat tracking, and posts decimated snapshots to the
main thread. Detected events are held until they are audible, using `outputLatency` plus
`baseLatency`.

The tap is created lazily on first activation, once per element, and never on the native-HLS playback
path. Audio flows `source → gain(1.0) → destination` unconditionally with the worklet on a parallel
branch declaring zero outputs. See
[ADR-0001](./adr/0001-visualizer-audio-tap-policy.md).

Chromium and Firefox start on native HLS when it is available and switch to `hls.js` only when the
listener opens the visualizer, preserving position and play state. Safari remains native and has
no audio-reactive visualizer. See
[ADR-0006](./adr/0006-hls-js-visualizer-playback-policy.md).

Each band and the overall level carry two channels. **Level** is the measure against the loudest
thing heard lately, which preserves the balance between bands. **Excitation** is how far the measure
sits above its own recent mean relative to its own recent deviation, measured per band from raw
energy so no band's dynamics are divided away by another's ceiling. Level answers what is there;
excitation answers what is happening. A steady measure reports no excitation however loud it is, and
excitation is dropped alongside the other short-term history on seek and track change.

Plugins consume normalized features through the feature bus and declare parameter bindings; feature
extraction is never duplicated inside a plugin.

A binding reaches its parameter in one of three modes. `value` drives the parameter directly.
`rate` treats the output range as units per second and the kernel integrates, which is how audio
changes the speed of a motion rather than the size of a displacement — `spin` is the convention for
an integrated phase velocity, folded into a shader plugin's `uPhase`. `impulse` fires a decaying
envelope from a detected onset or beat. A frozen clock passes zero delta and all three hold.

Scheduled compositions keep the feature, response range, attack, release and mode authored
for each binding. The generator used in the comparison harness still distributes features by
signal shape and can draw alternative expressions.

## Time

Visual time comes from the playback clock, a state machine over media events.
`requestAnimationFrame` schedules frames and contributes nothing to visual time.

Simulators, feedback, passage timers, and beat phase advance only while audio is playing. Every
other state passes zero delta. The clock samples the media position on every frame and caps a
single simulation step at 250 ms. Pause,
stall, and seek freeze; seek and track change additionally clear queued events, drop short-term
analysis history, and invalidate tempo. A track change increments a generation counter and selects a
new scene from fresh entropy unless the graph is held.

## Rendering

WebGL2 with `EXT_color_buffer_float` is required; below it the fallback hierarchy takes over. See
[ADR-0002](./adr/0002-visualizer-webgl2-floor.md).

Plugins return declarative pass descriptors — shader, inputs, uniforms, output, blend mode, scale —
and the runtime executes them. No plugin touches the GL context. Pass structure is therefore
unit-testable, and the performance controller rewrites resolution and pass count without plugin
cooperation.

The render graph validates connections by port type, rejects over-subscribed ports and unsatisfied
required inputs, and requires that a cycle declare its closing edge as feedback. A declared feedback
edge reads the previous frame through alternating ping-pong slots. Compilation keeps a stable
execution order for the active graph. The selected score and entropy reproduce the same graph.

Asset textures bind as graph resources separately from edges, since an asset has no execution order.
A derived texture always wins over the raw asset it came from.

## Composition and persistence

Every material branch joins inside the graph before the scene state. `SceneHistoryWarp` reads the
previous `SceneStateCombine` output, spatially resamples it, and returns it to the combine beside the
fresh material. The combine output is the only active layer presented by the host. Beneath the
state, material memory is legal and bounded (ADR-0016): plugins may keep self-loop trails and
wiring may fold the composed image back through a lossy port, with every image cycle required to
converge at its gain ceiling before the scene compiles.

Material that recirculates is read without filtering. A texture read at a coordinate between texels
returns a weighted mean of the four around it, and a stage that displaces its own past applies that
mean once per frame for as long as the material survives, which is hundreds of times; the transports
snap the coordinate to a texel centre instead. Material therefore moves in whole-texel steps. The
score chooses `flow` or `deposit` and presents the combine's `display` port. Its `color` port
holds the recurrence. On a zero step, both the warp and the combine copy the state exactly.
The original `max` operator remains available to the editor. See [ADR-0019](./adr/0019-visualizer-structure-preserving-recirculation.md).

The state resource is ping-ponged because its historical edge explicitly reads the previous slot.
Its survival is per second, so trail length is independent of refresh rate. A frozen clock holds the
transition; a seek, track change, or genuinely new scene clears the new scene's historical slots.
Outgoing scenes keep separate resource keys while they crossfade.

The final grade meters luminance, rolls off highlights and rescales the colour by the same
factor. The graph may include its own tone mapping upstream.

See [ADR-0015](./adr/0015-visualizer-single-graph-owned-scene-state.md).

## Authoring a composition

`plugins/compositions.ts` lists the scores. It shares the graph helpers in `plugins/score.ts`
with the three pieces in `plugins/studies.ts`. Each produces an `AuthoredScene` with stable node
ids, typed edges, initial parameters, any binding overrides and a kernel grade. An omitted binding
list inherits the plugin defaults. An empty list pins constants. The normal player and the Lab
resolve the same documents through `resolveAuthoredScene` with `requireSceneState` enabled.
Every graph reaches `compileGraph`. The scene grammar and generated families remain available
for comparative work in the harness.

`core/programme.ts` selects the next piece and decides when to cue a passage. An answer keeps
the opening's entropy. Nodes with the same id, plugin, seed and resources keep their state,
including integrated camera position, particle populations and smoothed parameters. Replacing
the transport in Filament leaves the ribbon simulation and the history texture in place.

### Variations

Declare a piece's discrete choices as `axes` and pass the same table to `arrange` in the score.
Each key has an independent draw for a given entropy. Use an option to control whatever must
change together. In Moth, silk chooses a dye trajectory and the way its edges catch light.
Wings, veins, scales, current, fold and silk each have three choices, giving 729 combinations.
The composition tests resolve both passages of every combination.

Use `unfold` for a long musical gesture. Moth increases the lattice frequency while reducing
its displacement, then reverses the motion. `leftPulse` and `rightPulse` run at slightly different
rates. Bass drives their shared speed, while stereo levels and high mids change their separation.
`confluence` peaks when they coincide. These four controls are available in the binding editor.
They advance once per playback step, hold under reduced motion, reset on a seek and bypass
independent parameter drift. The audio signal stays untouched.

The renderer sends typed event streams, geometry and particle data between CPU stages in
graph order. The GPU receives geometry through ordinary passes. Filament uploads one sampled
path and draws its fibres in instances. Its first batch clears the target. Later batches add
light to that frame only.

## Colour and assets

The scores set kernel tint and palette strength to zero and carry colour inside the graph.
Moth uses the existing procedural palette and palette mapper. A separate contour pass picks
out the edges on attacks. Orrery, Acid Bloom and Sideband share a six-swatch `Pigments`
node. It holds the dark ground, shadow, cool light, two accents and near-white highlight
at distinct lightnesses as hue and spread change. When a swatch lies outside sRGB, the
shader reduces its chroma along a constant hue and lightness in
[Oklab](https://bottosson.github.io/posts/oklab/). Inspect the palette directly to compare
the swatches with the colour they appear to have in the final frame.

### Studio techniques

| Piece | What to inspect | Starting point |
| --- | --- | --- |
| Orrery | Compare `sky.color` with `crown.color`. The rays hit a fluted torus, a central sphere and two satellites. Reflected directions sample the sky or the strip lights behind the camera. | [Paul Debevec on reflection mapping](https://www.pauldebevec.com/ReflectionMapping/) |
| Acid Bloom | Compare `oil.color` and `water.color` with `flower.color`. The channels hold liquid density, contour bands and trapped air. The print cuts outlines from both plates and displaces its halftone on attacks. | [Joshua White on projecting dyed liquids](https://www.livedesignonline.com/theatre/deja-view-joshua-light-show-back) and [Cooper Hewitt on vibrating poster colours](https://www.cooperhewitt.org/2013/01/29/good-vibrations/) |
| Sideband | Blue in `packets.blocks` marks missing blocks. Compare `city.color`, `live.color` and `carry.color`. The fresh picture and transported memory take complementary portions of the screen. The motion is synthetic and the codec stays intact. | [Smithsonian on datamoshing](https://americanart.si.edu/artwork/monster-movie-86385) and [Datamoshing with Optical Flow](https://yaksoy.github.io/datamosh/) |

The default motion field is half the image width and height. At reduced quality it can
be smaller still. For an unfiltered read, multiply the normalized coordinates by the
input texture's own size. The composition harness checks Sideband's block mask against
the live image at the same instant.

The editor can still apply a scheme from `core/palettes.ts`, override the grade or bind grade
parameters to the audio. Older documents with a theme keep its palette policy.

Asset ports resolve the current host texture by id. Loading a texture leaves the graph and
its clocks intact. Verdigris draws the stone while the tree is loading. If a mask is missing,
its sampler stays transparent. Album artwork remains available for editing and imported graphs.

Masks live in `frontend/public/masks/` with a manifest, generated by the `mask` asset type in
`illuminator` from the pack at `assets/visualizer-masks/`. See
[ADR-0005](./adr/0005-visualizer-mask-assets.md) and
[the mask-library authoring guide](./visualizer-masks.md).

## Performance and failure

The performance controller takes frame time and HLS forward-buffer length. A stall or starved buffer
suspends rendering immediately rather than waiting out a frame counter; recovery is slower than
degradation. At reduced levels, the same graph renders at lower resolution, particle and strand counts
fall, and expensive supporting material can drop out. Filament keeps the ribbon when dust is
suppressed. Motion passes with no readers run only when selected for inspection. See
[ADR-0004](./adr/0004-visualizer-playback-supremacy.md).

The target planner reuses a full-size intermediate colour texture after the last node
that reads it. A pass always writes to a different texture from its inputs. History,
presentation, active layers and the inspected resource keep dedicated storage.

Every failure mode resolves to a fallback tier: full graph, reduced graph, simple waveform, static
artwork, or empty background. The waveform tier draws on a 2D context, so losing the GL context still
leaves something moving. Playback continues regardless of what the visualizer is doing.

`prefers-reduced-motion` selects a low-energy profile rather than uniformly slower animation.
Rendering stops when the page is hidden.

## Verification

Run `node harness/run.mjs --compositions --output /tmp/tsonu-frames` from `frontend/` with
Chromium installed in the Playwright cache. This draws both passages of each composition
and its lowest active quality setting with a synthetic feature bus. It checks shader and GL
errors, flat frames, exact pause, continuity of integrated parameters, capture and release.
Inspect the PNGs and listen in the Lab to judge the artistic result.

`make ci` runs the visualizer's unit tests in the Node environment. `acceptance.test.ts` asserts the
specification's section 26 criteria, one test per criterion.

Two static passes check what a unit test over behaviour cannot. `shader-contract.test.ts` checks
every shader's source against its plugin's declarations — a parameter with no matching uniform is a
dead binding the scheduler distributes and nothing reads. `smoothing-lint.test.ts` counts the
operations that destroy structure: weighted means, soft thresholds, blur kernels including loops
that sample a texture, exponential decay, dilation, and texture reads at a computed coordinate. It
is a ratchet — the count per kind may fall and never rise — with one rule at zero tolerance: a
plugin that feeds its own output back may not read material through a filter.

`frontend/harness/` renders scenes against a real WebGL2 context under SwiftShader and measures what
happens to the picture over simulated seconds: how fast it changes, whether the change is material
travelling or intensity shifting in place, how far back it remembers, and how much structure it
keeps. Structure is the measurement brightness and coverage cannot make — a picture and a wash score
the same on both — and it is read against the same scene rendered with its memory blanked every
frame, so a scene drawing three soft blobs is not marked down for having little structure to keep.
It needs a browser and minutes per scene, so it is a deliberate check rather than part of `make ci`.

Three specification criteria are outside all of this, needing a real GPU or a listener: a 3D source
outputting colour and depth, perceived beat synchronisation, and shaders producing the intended
image. They are tracked in [backlog.md](./backlog.md).
