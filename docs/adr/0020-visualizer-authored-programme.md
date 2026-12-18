# ADR-0020 — Schedule authored compositions

**Accepted 2026-12-17**

## Context

The scene grammar enforces useful technical constraints. A valid graph can still give a
listener several competing focal points, put a strong response on the wrong instrument
or obscure an interesting shape downstream. Testing individual plugins cannot tell us
whether those decisions work together. Changing the wiring independently on each play
also makes it difficult to improve an image after seeing it.

## Decision

The normal player selects a complete composition from `plugins/compositions.ts`. Each
composition supplies two passages as versioned scene documents. The score owns the
connections, signal assignments, response ranges, visual hierarchy, colour, grade and
feedback. It may leave individual bindings at their plugin defaults. Fresh seeds vary
initial conditions and specific choices the composer has allowed.

Both passages run through `resolveAuthoredScene` with `requireSceneState` enabled. This
retains port checks, declared cycles and the canonical scene state. The second passage
keeps the first passage's resource namespace. Changing one transport preserves the
simulation feeding it. Explicit scene selection and track changes start a new namespace.
Automatic changes within a track preserve the namespace. At most one outgoing graph stays alive.

`core/programme.ts` advances on playback progress. The public player and Lab Performance
mode use `core/conductor.ts` to cue changes from sustained differences in pitch content,
spectral balance and attack density. A deadline handles steady material. Studio retains
the timed schedule for manual exploration. Both wait for an accent with a deadline for
music without strong transients. The order covers
all pieces before repeating. Track changes and explicit selection start fresh performances.
Quality changes and asset uploads preserve the score. Reduced motion holds automatic
passage and scene transitions during a track.

A score playing under the scheduler still follows the quality ladder. Capturing the
current passage in the Lab gives the editor control, holds the schedule and pins full
quality for inspection. The editor remains outside the public application.

## Continuous composition, 2026-12-18

The score casts a motion field, environment, secondary subject and material in addition
to the principal drawing. `Meridian`, `Guilloche` and `StageLens` are normal graph nodes
upstream of scene memory. Each score has a pair of compatible material sources. They
reuse existing drawings such as marbling or stained glass. The conductor advances seven
independent phases from playback deltas, preserving phase when section evidence changes
speed. Each score maps these to its own geometry, motion and lighting. The declared
feedback gain caps the moving persistence.

An automatic answer preserves plugin identities and edges. Resolving both sets of
bindings against live features costs extra CPU during the move but keeps strikes
responsive. Integrated motion starts each step at a common position so reversing
velocity brakes through zero. Discrete symmetry is chosen at the beginning of Moth.
Filament changes the speed and direction of one spiral throughout both passages.

## Moving between scores, 2026-12-18

Treat each score as a destination in an authored space of compatible parts. The
conductor can change direction while a mixture is playing. Keep one compiled graph
with one image history. Independently move colour, field, material, sky, camera,
subject, companion and trails. The musical cue sets the order. Ongoing changes in the
music advance related parts. An interrupted part completes its current exchange before
heading toward the new destination, limiting each socket to two active donors.

Each score names a scenery socket for exchanging native drawings. Subgraphs follow
their dependencies up to the shared motion field. Recompile at wiring boundaries and
keep the old graph live while new shader programs link. A donor keeps its identity as
long as any socket needs it. The history transport slows to a stop for its replacement.
Both display operators present the same fresh image at that point while the history
textures continue to accumulate. The previous whole-scene crossfade remains available
for explicit scene changes in Studio.

This gives up a guarantee of uniform artistic quality in exchange for a much larger
range of hybrids. Author the connections and motion, sample the intermediate images,
and adjust the role where a recurring visual weakness originates. Require a typed,
bounded graph for every move. Do not require an approved catalogue of all hybrids.

## Consequences

Every new piece requires composition and visual review. Variation is bounded, and
listeners can recognise the same pieces on different tracks. The scene builder, grammar
and distribution algorithms remain available to the comparative render harness.
Arbitrary plugin replacement and global signal reassignment leave scheduled playback.

The harness checks mechanical properties such as exact
pause and integrated motion through a cue. Judging the visual result still requires
looking at the frames and listening to the music.

This amends the scheduling assumptions in sections 14–17 of the original specification
and extends the document model from [ADR-0010](0010-visualizer-authored-scene-graphs.md).
The graph, isolation and feedback requirements remain in force.
