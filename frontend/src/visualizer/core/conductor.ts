import { choreography } from './choreography';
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
    orbit: number;
    focus: number;
    tide: number;
    light: number;
}

export const restingCycles: Cycles = { shape: 0, depth: 0, dye: 0, orbit: 0, focus: 0, tide: 0, light: 0 };

interface Frame extends ProgrammeFrame {
    time: number;
    duration: number;
    reset: boolean;
    spectrum?: StereoSpectrum;
    migration?: { redirected: boolean };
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
    let phases = restingCycles;

    function advance(state: ProgrammeState, frame: Frame): Direction {
        const { generation, deltaSeconds: dt, features, minimumSeconds } = frame;
        const changed = generation !== state.generation;
        if (changed || frame.reset) {
            shift = quietShift;
            track = createSectionTracker();
            last = pending = undefined;
            time = nextSample = hits = bass = evidence = sinceCue = 0;
            typical = 0.5;
            phases = restingCycles;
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
        // Sections steer the velocity of each part without teleporting its position.
        phases = {
            orbit: (phases.orbit + dt * (1 + 0.61 * audio.mid + shift.rhythm) / 13) % 1,
            focus: (phases.focus + dt * (1 + 0.75 * audio.bass + shift.texture) / 19) % 1,
            tide: (phases.tide + dt * (1 + 0.38 * audio.lowMid + shift.harmony) / 34) % 1,
            light: (phases.light + dt * (1 + 0.54 * audio.highMid + shift.texture) / 11) % 1,
            shape: (phases.shape + dt * (1 + 0.55 * audio.lowMid) / 15) % 1,
            depth: (phases.depth + dt * (1 + 0.6 * audio.bass) / 26) % 1,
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

        // Hold the destination's passage clock until its parts have arrived.
        // A second sustained change may redirect a journey once, on an accent.
        const elapsed = frame.migration ? 0 : state.elapsed + dt;
        const opening = !frame.migration && state.passage === 'opening';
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
        const mature = frame.migration
            ? !frame.migration.redirected && sinceCue >= 13 && shift.strength >= 0.8
            : elapsed >= minimumSeconds * (opening ? 0.29 : 0.66) && sinceCue >= 8;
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
        const blend = last.reason === 'Rhythm' ? 4.2 : accent ? 6 : 7.5;
        return result(kind, opening ? { ...state, elapsed, passage: 'answer' } : startProgramme(generation), blend);
    }

    return {
        advance, transitionFrom, answerVariation,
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
export function morphology(piece: string, cycles: Cycles, transit = 0, reason?: Cue['reason']): Morph {
    const stage = choreography(piece, cycles, transit, reason);
    const focus = wave(cycles.focus);
    const light = wave(cycles.light);
    const shape = wave(cycles.shape);
    const depth = wave(cycles.depth);
    const dye = wave(cycles.dye);
    return (node, p) => {
        stage(node, p);
        if (node === 'ink') {
            p.hue += dye * 66;
            p.spread *= 1 + depth * 0.28;
        }
        switch (piece) {
            case 'orrery':
                if (node === 'sky') {
                    p.beacon *= 1 + light * 0.85;
                    p.wind *= 1 + 0.72 * depth;
                }
                if (node === 'crown') {
                    p.split = 0.5 - 0.5 * Math.cos(2 * Math.PI * cycles.focus);
                    p.opal = 0.5 + 0.5 * light;
                    p.scale *= 1 + 0.19 * focus;
                    p.flute *= 1.24 + 0.39 * shape;
                    p.lobes = 4 + wave(cycles.shape + (p.lobes - 4) * 0.25);
                    p.tilt += 0.65 * depth;
                    p.pearl *= 1 - 0.26 * depth;
                }
                break;
            case 'bloom':
                if (node === 'flower') {
                    p.petals = 9 + 4 * wave(cycles.shape + Math.asin((p.petals - 9) / 4) / (2 * Math.PI));
                    p.spread *= 1 - 0.37 * depth;
                    p.radius *= 1 + 0.31 * focus;
                    p.aperture += 0.12 * (1 + light);
                }
                if (node === 'oil' || node === 'water') {
                    p.viscosity *= 1 + depth * 0.34;
                    p.scale *= 1 + (node === 'oil' ? 0.3 : -0.3) * shape;
                }
                break;
            case 'sideband':
                if (node === 'city') {
                    p.height *= 1 + shape * 0.46;
                    p.tide += 0.074 * (1 + focus);
                    p.sun += depth * 0.24;
                }
                if (node === 'packets') {
                    p.rows *= 1 - 0.42 * depth;
                    p.aspect *= 1 + 0.5 * shape;
                }
                break;
            case 'moth':
                if (node === 'scales') p.scale *= 1 + shape * 0.63;
                if (node === 'relief') p.overlayWeight *= 1 + light * 0.72;
                if (node === 'fold') p.amount *= 1 - shape * 0.4;
                if (node === 'pigment') p.hue += dye * 0.16;
                break;
            case 'filament':
                if (node === 'fold') {
                    p.width *= 1 + 0.31 * depth;
                    p.twist += shape * 1.15;
                    p.depth += 0.21 * (1 + focus);
                }
                break;
            case 'tidelands':
                if (node === 'dunes') p.height *= 1 + 0.57 * shape;
                if (node === 'shore') {
                    p.mist *= 1 + 0.65 * focus;
                    p.gilding *= 1 + 0.44 * light;
                }
                if (node === 'sun') {
                    p.radius *= 1 - 0.32 * shape;
                    p.arc += 0.26 * depth;
                }
                break;
            case 'vesper':
                if (node === 'vault') {
                    p.aperture *= 1 + 0.37 * focus;
                    p.lantern *= 1 + 0.65 * light;
                }
                if (node === 'glass') {
                    p.radius *= 1 + 0.23 * depth;
                    p.cut *= 1 + 0.28 * shape;
                }
                break;
            case 'verdigris':
                if (node === 'gilt') {
                    p.break += 1.8 * (1 + focus);
                    p.shine *= 1 + 0.65 * light;
                }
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
    return { preferred, pins, reason };
}

export type Transition = ReturnType<typeof transitionFrom>;

export function answerVariation(choices: Variation, axes?: Axes): Variation {
    for (const axis of ['orbit', 'rotation', 'blocks']) {
        const values = axes?.[axis];
        if (values) return { ...choices, [axis]: values[(values.indexOf(choices[axis]) + 1) % values.length] };
    }
    return choices;
}
