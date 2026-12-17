import { CROSSFADE_SECONDS } from './layers';
import { startProgramme, type ProgrammeFrame, type ProgrammeState } from './programme';
import { createSectionTracker, quietShift, type Shift, type StereoSpectrum } from './sections';
import type { Axes, Variation } from './variation';

export interface Cue {
    time: number;
    kind: 'answer' | 'next';
    reason: Shift['reason'] | 'Long passage';
}

export interface Direction {
    state: ProgrammeState;
    cue: 'hold' | 'answer' | 'next';
    shift: Shift;
    pending?: Cue['reason'];
    last?: Cue;
    cycles: Cycles;
    blendSeconds: number;
}

export interface Cycles {
    shape: number;
    depth: number;
    dye: number;
}

interface Frame extends ProgrammeFrame {
    time: number;
    duration: number;
    reset: boolean;
    spectrum?: StereoSpectrum;
}

/** One conductor per listening session. All time here is advancing playback.
 * The analysis history and the slow cycles survive a change of composition. */
export function createConductor() {
    let track = createSectionTracker();
    let shift = quietShift;
    let time = 0;
    let nextSample = 0;
    let hits = 0;
    let bass = 0;
    let last: Cue | undefined;
    let pending: { reason: Cue['reason']; since: number } | undefined;
    let evidence = 0;
    let typical = 0.5;
    let sinceCue = 0;
    let phases: Cycles = { shape: 0, depth: 0, dye: 0 };

    function advance(state: ProgrammeState, frame: Frame): Direction {
        const { generation, deltaSeconds: dt, features, minimumSeconds } = frame;
        const changed = generation !== state.generation;
        if (changed || frame.reset) {
            shift = quietShift;
            track = createSectionTracker();
            last = pending = undefined;
            time = nextSample = hits = bass = evidence = sinceCue = 0;
            typical = 0.5;
            phases = { shape: 0, depth: 0, dye: 0 };
            if (!changed) state = { ...state, elapsed: 0 };
        }
        const result = (cue: Direction['cue'], next: ProgrammeState, blendSeconds = CROSSFADE_SECONDS): Direction => ({
            cue, state: next, shift, pending: pending?.reason, last, cycles: phases, blendSeconds,
        });
        if (frame.held) return result('hold', state);
        if (changed) return result('next', startProgramme(generation));
        if (dt <= 0 || frame.reducedMotion) return result('hold', state);

        time += dt;
        sinceCue += dt;
        const audio = features.continuous;
        phases = {
            shape: (phases.shape + dt * (1 + 0.55 * audio.lowMid) / 23) % 1,
            depth: (phases.depth + dt * (1 + 0.6 * audio.bass) / 37) % 1,
            dye: (phases.dye + dt * (1 + 0.8 * audio.highMid) / 53) % 1,
        };
        for (const hit of features.events.onset) {
            hits += hit.strength;
            bass += hit.strength * (hit.metadata?.lowExcitation ?? 0);
        }
        if (frame.spectrum) {
            shift = track(frame.spectrum, time, hits, bass);
            hits = bass = 0;
            nextSample = time + 0.125;
        }

        const elapsed = state.elapsed + dt;
        const opening = state.passage === 'opening';
        if (shift.reason) typical += (shift.strength - typical) * (1 - Math.exp(-dt / 12));
        const threshold = Math.min(opening ? 0.78 : 0.94,
            Math.max(opening ? 0.5 : 0.62, typical + (opening ? 0.11 : 0.23)));
        // Several successive observations must agree. A single fill can move
        // the image immediately but cannot by itself replace the composition.
        evidence = shift.strength >= threshold
            ? Math.min(1, evidence + dt) : Math.max(0, evidence - dt * 3);
        // Avoid starting another piece in the closing bars of a finite track.
        if (frame.duration > 0 && frame.duration - frame.time < 6) {
            pending = undefined;
            return result('hold', { ...state, elapsed });
        }
        const mature = elapsed >= minimumSeconds * (opening ? 0.29 : 0.66) && sinceCue >= 8;
        const fallback = elapsed >= minimumSeconds * (opening ? 0.55 : 1.08);
        if (!pending && mature && (evidence >= 0.65 || fallback)) {
            pending = { reason: evidence >= 0.65 ? shift.reason : 'Long passage', since: time };
        }
        const accent = features.events.onset.some(hit => hit.strength >= 0.54);
        if (!pending || (!accent && time - pending.since < 1.65)) {
            return result('hold', { ...state, elapsed });
        }

        const kind = opening ? 'answer' : 'next';
        last = { time: frame.time, kind, reason: pending.reason };
        pending = undefined;
        sinceCue = evidence = 0;
        // Leave room for a harmonic change to resolve. A rhythmic cut is quicker.
        const blend = last.reason === 'Rhythm' ? CROSSFADE_SECONDS : accent ? 2.2 : 3.2;
        return result(kind, opening ? { ...state, elapsed, passage: 'answer' } : startProgramme(generation), blend);
    }

    return {
        advance, morphology, transitionFrom, answerVariation,
        sampleDue: (dt: number) => dt > 0 && time + dt >= nextSample,
    };
}

export type Conductor = ReturnType<typeof createConductor>;

export type Morph = (node: string, parameters: Record<string, number>) => void;

function wave(turn: number) {
    return Math.sin(2 * Math.PI * turn);
}

/** Work on the draw's uniforms only. These offsets never feed back into a
 * rate integrator or change the authored document. Each piece has its own
 * correlated movements. Both oil plates share a phase and expand in opposition. */
export function morphology(piece: string, cycles: Cycles): Morph {
    const shape = wave(cycles.shape);
    const depth = wave(cycles.depth);
    const dye = wave(cycles.dye);
    return (node, p) => {
        if (node === 'ink') {
            p.hue += dye * 66;
            p.spread *= 1 + depth * 0.28;
        }
        switch (piece) {
            case 'orrery':
                if (node === 'crown') {
                    p.lobes = 4 + wave(cycles.shape + (p.lobes - 4) * 0.25);
                    p.tilt += 0.36 * depth;
                    p.pearl *= 1 - 0.26 * depth;
                }
                break;
            case 'bloom':
                if (node === 'flower') {
                    p.petals = 9 + 4 * wave(cycles.shape + Math.asin((p.petals - 9) / 4) / (2 * Math.PI));
                    p.spread *= 1 - 0.24 * depth;
                }
                if (node === 'oil' || node === 'water') {
                    p.viscosity *= 1 + depth * 0.34;
                    p.scale *= 1 + (node === 'oil' ? 0.3 : -0.3) * shape;
                }
                break;
            case 'sideband':
                if (node === 'city') {
                    p.height *= 1 + shape * 0.3;
                    p.sun += depth * 0.24;
                }
                if (node === 'packets') {
                    p.rows *= 1 - 0.42 * depth;
                    p.aspect *= 1 + 0.5 * shape;
                }
                break;
            case 'moth':
                if (node === 'scales') p.scale *= 1 + shape * 0.5;
                if (node === 'fold') p.amount *= 1 - shape * 0.4;
                if (node === 'pigment') p.hue += dye * 0.16;
                break;
            case 'filament':
                if (node === 'fold') {
                    p.width *= 1 + 0.31 * depth;
                    p.twist += shape * 0.45;
                }
                break;
            case 'tidelands':
                if (node === 'dunes') p.height *= 1 + 0.35 * shape;
                if (node === 'sun') {
                    p.radius *= 1 - 0.32 * shape;
                    p.arc += 0.26 * depth;
                }
                break;
            case 'vesper':
                if (node === 'glass') {
                    p.radius *= 1 + 0.23 * depth;
                    p.cut *= 1 + 0.28 * shape;
                }
                break;
            case 'verdigris':
                if (node === 'stone') {
                    p.fold += 0.14 * depth;
                    p.leaf *= 1 + 0.45 * shape;
                }
                break;
        }
    };
}

// Keep a common motif during a dissolve. The remaining catalogue still
// takes priority over these preferences, so every piece gets a turn.
export function transitionFrom(piece: string, variation: Variation, direction: Direction) {
    const pigment = variation.metal ?? variation.ink ?? variation.dusk;
    const reason = direction.last?.reason;
    let preferred: string | undefined;
    if (reason === 'Texture') {
        // Fluted chrome echoes the flower. Printed halftones break into city blocks.
        preferred = piece === 'orrery' ? 'bloom' : piece === 'bloom' ? 'sideband' : 'moth';
    } else if (reason === 'Rhythm') {
        preferred = piece === 'sideband' ? 'filament' : 'sideband';
    } else if (reason === 'Harmony') {
        preferred = piece === 'vesper' ? 'tidelands' : 'vesper';
    }
    const pins: Record<string, string> = {};
    if (pigment) pins.metal = pins.ink = pins.dusk = pigment;
    if (variation.spin) pins.rotation = variation.spin === 'direct' ? 'parallel' : 'counter';
    return { preferred, pins, seconds: direction.blendSeconds };
}

export type Transition = ReturnType<typeof transitionFrom>;

export function answerVariation(choices: Variation, axes?: Axes): Variation {
    for (const axis of ['orbit', 'rotation', 'blocks', 'fold']) {
        const values = axes?.[axis];
        if (values) return { ...choices, [axis]: values[(values.indexOf(choices[axis]) + 1) % values.length] };
    }
    return choices;
}
