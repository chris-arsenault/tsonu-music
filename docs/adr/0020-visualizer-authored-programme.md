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
simulation feeding it. A different composition receives a new namespace and crossfades
with the outgoing graph. At most one outgoing graph stays alive.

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

During a composition change both graphs keep reacting. The camera brings their skies
and secondary figures into alignment while exposure and layer weights ease between
the two graphs. Separate histories keep their original transport. This costs extra
GPU work during the overlap and retains the limit of one retiring graph.

## Consequences

Every new piece requires composition and visual review. Variation is bounded, and
listeners can recognise the same pieces on different tracks. The scene builder, grammar
and distribution algorithms remain available to the comparative render harness.
Arbitrary plugin replacement and global signal reassignment leave scheduled playback.

Review the opening, answer, a low-quality render and intermediate images. Compare music
with different onset density. The harness checks mechanical properties such as exact
pause and integrated motion through a cue. Judging the visual result still requires
looking at the frames and listening to the music.

This amends the scheduling assumptions in sections 14–17 of the original specification
and extends the document model from [ADR-0010](0010-visualizer-authored-scene-graphs.md).
The graph, isolation and feedback requirements remain in force.
