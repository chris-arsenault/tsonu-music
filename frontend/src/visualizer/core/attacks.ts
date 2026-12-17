import { createOnsetDetector, detectOnset } from './analysis';
import type { RawOnset } from './features';
import { clamp01 } from './bindings';

/** A bin must exceed its recent peak to count as new energy. A vibrating
 * string moving back into a bin it just occupied isn't another pluck. */
export function createAttackState(bins: number) {
    return {
        peaks: new Float32Array(bins),
        level: 0,
        time: 0,
        rise: 0,
        pair: 0,
        rising: false,
        bass: 0,
        lowPair: 0,
        lastWasLow: false,
        detector: createOnsetDetector(),
    };
}

type AttackState = ReturnType<typeof createAttackState>;

// Minimum change relative to recent signal energy, even during a quiet passage.
const ATTACK_FLOOR = 0.22;

/** Reuse the spectral scratch buffer in place, as with the FFT. */
export function detectAttack(
    state: AttackState, magnitude: Float32Array, sampleRate: number, time: number,
): RawOnset | undefined {
    const dt = Math.max(0, time - state.time);
    const release = Math.exp(-dt / 0.14);
    const binHz = sampleRate / (2 * magnitude.length);
    let energy = 0;
    let low = 0;
    let body = 0;
    let air = 0;
    for (let i = 1; i < magnitude.length; i++) {
        const value = magnitude[i];
        const rise = Math.max(0, value - state.peaks[i]);
        state.peaks[i] = Math.max(value, state.peaks[i] * release);
        energy += value * value;
        const hz = i * binHz;
        if (hz < 125) low += rise * rise;
        else if (hz < 2000) body += rise * rise;
        else air += rise * rise;
    }
    // Normalize all three against the same recent programme level. Normalizing
    // a near-empty bass band against itself turns leakage into a full kick.
    state.level = Math.max(0.006, Math.sqrt(energy), state.level * Math.exp(-dt / 0.45));
    state.time = time;
    const bass = Math.sqrt(low) / state.level;
    // Pair adjacent, overlapping windows. A kick starts high and sweeps
    // down. Its leading click and its low body belong to the same stroke.
    const rise = Math.sqrt(low + body + air * 4) / state.level;
    const overlap = dt <= 0.75 / binHz;
    const pair = overlap ? Math.hypot(rise, state.rise) : rise;
    const lowPair = overlap ? Math.max(bass, state.bass) : bass;
    // Confirm a local maximum one hop later. Sparse analyser polls have
    // no overlapping window, so present the observation immediately.
    const peak = !overlap || (state.rising && state.pair > pair);
    const level = overlap ? state.pair : pair;
    const lowRise = overlap ? Math.max(state.lowPair, bass) : bass;
    const audioTime = Math.max(0, time - (overlap ? dt : 0) - 0.5 / binHz);
    const lowExcitation = clamp01((lowRise - 0.04) * 4);
    const isLow = lowExcitation >= 0.4;
    // A high note just before a distinct bass stroke must not swallow it.
    // Still leave room for the click and body of a single kick to coincide.
    const result = detectOnset(state.detector, level, audioTime, {
        floor: ATTACK_FLOOR,
        candidate: peak,
        minimumGap: isLow && !state.lastWasLow ? 0.03 : undefined,
    });
    state.rising = pair >= state.pair;
    state.pair = pair;
    state.rise = rise;
    state.bass = bass;
    state.lowPair = lowPair;
    state.detector = result.state;
    if (!result.onset) return;
    state.lastWasLow = isLow;
    return { audioTime, strength: result.strength, lowExcitation };
}
