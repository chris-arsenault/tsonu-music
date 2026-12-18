import { clamp01 } from './bindings';
import type { ContinuousFeatures } from './features';
import type { Shift } from './sections';

/**
 * A leaky reservoir. Speed is in turns/sec and inertia is the decay time in seconds.
 * Each attack buys a distance in turns, even if the next draw is late. A sustained
 * input supplies a cruising speed. Integrate the exponential exactly over the
 * playback step so both acceleration and coasting cover the same ground at any fps.
 */
export function drive(speed: number, dt: number, inertia: number, limit: number, sustain: number, impulse = 0) {
    if (dt <= 0) return { travel: 0, speed };
    const initial = Math.min(limit, speed + impulse / inertia);
    const target = Math.min(limit, sustain);
    const response = -Math.expm1(-dt / inertia);
    const travel = target * dt + (initial - target) * inertia * response;
    const next = initial + (target - initial) * response;
    // Retire an inaudible tail once it has less than 0.0001 turns left to travel.
    return { travel, speed: target === 0 && next * inertia < 0.0001 ? 0 : next };
}

// Raw channel levels keep the adaptive followers from turning a noise floor into
// movement. Above the quiet fade-in, loudness has no influence on this gate.
export function presence(audio: ContinuousFeatures) {
    return clamp01((Math.max(audio.leftLevel, audio.rightLevel) - 0.0001) / 0.001);
}

// A sustained first note can exceed its running mean for several seconds.
// Let it swell slowly. Reserve the rest of the excursion for changing spectra
// and the envelope of audible attacks.
export function articulation(audio: ContinuousFeatures) {
    return 0.18 + 0.82 * clamp01(4 * audio.spectralFlux + 1.8 * audio.transient);
}

export const restingCycles = { shape: 0, depth: 0, dye: 0, orbit: 0, focus: 0, tide: 0, light: 0 };
export type Cycles = typeof restingCycles;

export const restingMotion = { phase: restingCycles, speed: restingCycles };

export function advanceMotion(
    previous: typeof restingMotion, dt: number, audio: ContinuousFeatures, shift: Shift,
    hits: number, bassHits: number,
) {
    const signal = presence(audio);
    const activity = articulation(audio);
    const phase = { ...previous.phase };
    const speed = { ...previous.speed };
    function move(key: keyof Cycles, inertia: number, limit: number, sustain: number, impulse = 0) {
        const next = drive(speed[key], dt, inertia, limit, signal * sustain, impulse);
        phase[key] = (phase[key] + next.travel) % 1;
        speed[key] = next.speed;
    }

    // The grid can give an offbeat accent extra weight. It never creates a stroke.
    const offbeat = audio.beatConfidence * (1 - Math.abs(2 * audio.beatPhase - 1));
    move('orbit', 0.82, 0.29, 0.045 * audio.mid + 0.09 * shift.rhythm * activity,
        hits * (0.043 + 0.022 * offbeat));
    move('focus', 0.42, 0.24, 0.026 * audio.lowMid, 0.065 * bassHits);

    // The bass bed can carry depth through a held note between camera pushes.
    move('depth', 1.35, 0.15, 0.034 * audio.bass + 0.045 * audio.subBass
        + activity * (0.052 * audio.bass + 0.09 * audio.bassExcite));
    move('shape', 0.58, 0.24, 0.06 * audio.lowMid + activity * (0.23 * audio.midExcite + 0.14 * audio.lowMidExcite));
    move('light', 0.29, 0.38, 0.04 * audio.highMid + 0.22 * audio.spectralFlux
        + activity * (0.31 * audio.trebleExcite + 0.21 * audio.highMidExcite));

    // Longer memories let a chord change or a new texture carry across a phrase.
    move('tide', 2.1, 0.105, 0.016 * audio.mid + 0.076 * shift.harmony);
    move('dye', 2.8, 0.08, 0.009 * audio.highMid + 0.034 * audio.spectralFlux + 0.092 * shift.texture);
    return { phase, speed };
}
