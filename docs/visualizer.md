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

The public player rotates through eight authored compositions. Each is a complete, editable plugin graph.
Each play gets fresh instance seeds. The scheduler covers the catalogue before repeating a piece.

The subject shares its motion field with an animated horizon, an engraved second figure and
a material chosen from two compatible plugins per score. A moving lens brings these parts
together upstream of each score’s feedback loop. For example, Orrery splits its chrome ring
into strands, reflects the changing landscape and takes on the surface of oil or marble.

| Composition | Opening | Second passage | Reference duration |
| --- | --- | --- | --- |
| Filament | Strikes run along a folded ribbon. Repeated hits wind it into a second loop. A separate vortex stirs the dust. | Bass hits open the folds wider and reverse the spin. A spiral carries the trails for longer. | 66 s |
| Tidelands | A spectrogram travels from the horizon toward the viewer. Strikes ripple through a crescent above the ridges. | Low mids move the disc toward eclipse. Attacks pick out the corona. | 64 s |
| Vesper | Bass sets the forward speed through a vaulted hall. The stained glass and its reflection respond to the same impulse. | Midrange carries the viewer back through the arches. Strikes open the view of the glass and bass disturbs the water. | 72 s |
| Verdigris | One flow field shapes the marbling, a gold tree from the mask library and the returning image. | Midrange tears the gold along the current and bass reverses the travelling glint. | 58 s |
| Moth | Rings shine through a tracery mask. A bass-driven field bends the scales and inkblot together. | The veins spread beyond the wings. Strong bass accents change the dye. | 56 s |
| Orrery | A chrome crown turns above a sunset. Two small satellites swell out of phase. | The camera moves inside the dial and the pearl expands when the pulses coincide. | 68 s |
| Acid Bloom | Two oil plates circulate behind a screen-printed flower. | The petals expand and an eye opens and closes as the plates fall in and out of phase. | 60 s |
| Sideband | A train passes a city whose reflection is pulled by a current. | The same current pulls blocks out of previous frames. A repair band restores the skyline. | 50 s |

The public player runs [Performance](#performance) automatically. Section changes can cue
a second passage after 29% of the reference duration and a move toward another piece after 66%, with at
least eight seconds between cues. On steady material the fallback cues are at 55% and
108% respectively. Each destination starts its own passage timer when all its parts have
arrived. A track change starts another piece.
Under reduced motion the scheduler holds one composition for the track.

See [ADR-0020](./adr/0020-visualizer-authored-programme.md).

## Visualizer Lab and editor

Run `cd frontend && pnpm dev:visualizer`, open <http://127.0.0.1:26010> and click **Start**.
The Lab drives the kernel against a local audio element. Put Ogg audio in the ignored
`frontend/devlab/audio/` directory. If `parallax.ogg` is present it is selected first.

### Performance

The Lab opens on Orrery in **Performance**. Choose a track and let it play. **Last cue** shows
the playback time and what prompted the last change. The upper meters show how far the music
has moved from its recent sound. The lower meters follow seven independent cycles.

- Hits reach the drawing immediately and give the slow cycles momentum. Each cycle in
  `core/motion.ts` has its own speed limit and decay time. Sustained sound keeps it moving.
  During silence it coasts to a stop. Pausing freezes both speed and position.
- Attacks drive orbit, with extra weight on offbeats when the beat estimate is confident.
  Bass attacks push focus while sustained lows move depth. Midrange changes reshape the
  subject. Treble activity and spectral changes move the light and trails. Harmony drives
  the tide that brings the secondary subject forward. Changes in texture carry the palette
  through a longer arc. The cycles keep their momentum through a change of composition.
- A separate pair of stereo analysers takes longer spectra about eight times per second.
  `core/sections.ts` compares the last two seconds with up to eight preceding seconds. It
  measures relative pitch classes, energy by octave and the density of attacks and bass
  strokes. Harmony indicates a change of pitch content. It does not identify a key or chord.
- `core/conductor.ts` requires sustained evidence above a threshold that follows the track.
  A change can cue a second passage, then a move toward another piece. A cue waits up to 1.65 s
  for an accent. **Long passage** marks the fallback on steady music. A known track ending
  holds the current passage for the final six seconds. Seeking clears the listening history.
- A second passage takes 4.2 seconds for rhythm, 6 seconds for other changes on an
  accent and 7.5 seconds at the deadline. Both sets of bindings hear live audio throughout.
- Moving between pieces takes roughly 30–45 seconds of active playback, depending on
  the music. Harmony leads with colour and scenery, rhythm with the field and camera,
  texture with material. The other roles follow on overlapping curves. A strong sustained
  change after 13 seconds can redirect the move once. Parts already exchanging finish
  their current move. Others can start moving toward the new destination right away.
- During the move the Lab shows the current subject, destination and active roles.
  Progress gives equal weight to the eight roles. A redirected move measures progress
  toward the new destination. The role names indicate what is changing on screen.

The public player starts with a fresh composition. The cue readout, mode switch and manual
controls belong to the Lab.

### Studio

Switch modes without interrupting playback. **Studio** restores the editor below the canvas
and the timed schedule. Studio waits for an accent at half and full reference duration,
with a four-second deadline for the passage and a nine-second deadline for the next piece. The editor has tabs for the scene graph, audio features and
playback diagnostics. Release a captured document to the scheduler before entering Performance.

Use **Composition** to audition a specific piece or **New scene** to move through the catalogue.
For pieces with authored choices, **Variation** changes one axis in the current passage. Try
Moth with the same current and silk, then switch the fold from horizontal to four-way.
**Freeze** holds the passage while comparing options. Capturing the result gives the editor
the resolved graph with those choices baked in.
**Second passage** starts a five-second transition, keeping the current seeds and accumulated motion.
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
main thread. The spectrum and loudness preserve the power of both channels. Two slightly
detuned tones in opposite ears can cancel repeatedly in a mono mix. Only the waveform drawing
uses that mix.

At 48 kHz the worklet analyzes 1,024 samples every 512 samples. The window scales with the
sample rate. To detect an attack, it measures new energy above each frequency bin’s decaying
peak against the recent level of the whole signal. It confirms a local maximum one hop later
(about 11 ms), timestamps the centre of the peak window and posts immediately. The main thread
holds detected events until they are audible, using `outputLatency` plus `baseLatency`.

When AudioWorklet is unavailable, two channel analysers retain enough history to process the
same overlapping windows between draws. A long stall can still lose events. At 48 kHz the
fallback can recover about 64 ms of missed analysis.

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
transition. A seek or track change clears historical slots. During an automatic move between
pieces, the same pair of textures carries history throughout. Studio's explicit scene changes
can still crossfade separate graphs.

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

### Moving between scores

`core/migration.ts` schedules colour, motion field, material, sky, camera, subject,
companion and trails. `core/migration-graph.ts` names each score's scenery input.
Choose an input that can accept another drawing without consuming its own output.
For example, the crown reflects the sky connected at `crown.sky`, while the flower
uses the same image as its second printing plate at `flower.water`. Both can share a
single moving plate. The other exchange points are the vector field entering the
horizon and the subject and material entering the lens.

Each changed connection brings its upstream nodes and asset bindings. During the
exchange a temporary graph node routes the two moving images or fields into the same
port. The lens, feedback loop and other instruments can continue to run. Afterward the
graph drops dependencies that no remaining role consumes. The compiler checks every
actual topology. Use representative live changes to judge the art, including an
interruption. A route does not need a reviewed image for every possible combination.

### Variations

Declare a piece's discrete choices as `axes` and pass the same table to `arrange` in the score.
Each key has an independent draw for a given entropy. Use an option to control whatever must
change together. In Moth, silk chooses a dye trajectory and the way its edges catch light.
Wings, veins, scales, current, fold and silk each have three choices, giving 729 combinations.
The composition tests resolve both passages of every combination.

Use `unfold` for a long musical gesture. Low mids and rises in energy drive its motion.
The distance it travels also advances the fine drift of individual parameters and the grade.
Moth increases the lattice frequency while reducing its displacement, then reverses the motion.
`leftPulse` and `rightPulse` run at slightly different rates. Bass and attacks drive their
shared speed, while stereo balance and upper frequencies change their separation.
`confluence` peaks when they coincide.

For faster movement, bind a major shape to the audible attack. Each hit carries its own rise in
energy below 125 Hz, measured around the attack. Even when several hits arrive between draws,
a treble accent cannot borrow the low end of the next note.

| Gesture | Response | Example |
| --- | --- | --- |
| `strike` | Immediate attack with a 62 ms decay constant. Lighter hits articulate details. | Spin the crown and separate its flutes. |
| `thump` | Bass-weighted attack with a 96 ms decay constant. | Lift the dunes or stretch the ribbon. |
| `swell` | Reserve 40% of the motion range for `thump` and 60% for `unfold`. | Open the flower on a kick while its size changes across a passage. |
| `accent` | Step through five positions on strong bass attacks, at least 320 ms apart. Hold the new position through the decay. | Move all six pigments together around the hue circle. |

These gestures are available in the binding editor. They advance once per playback step,
hold under reduced motion, reset on a seek and bypass independent parameter drift.
The audio signal stays untouched.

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
The motion check holds the spectrum and levels steady, then adds one bass attack.
`motion.between` and `motion.attack` report the fraction of pixels that changed by at
least 10% of a colour channel in one 32nd of a second. The attack must move more of the
picture than the preceding frame. Inspect the PNGs and listen in the Lab to judge the
artistic result.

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
