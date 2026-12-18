import type { ContinuousFeatures, TimedFeatureEvent } from './features';
import { articulation, drive, presence } from './motion';

export const GESTURES = [
    'unfold', 'leftPulse', 'rightPulse', 'confluence',
    'strike', 'thump', 'accent', 'swell',
] as const;
export type Gesture = typeof GESTURES[number];
export type GestureValues = Record<Gesture, number>;

export function isGesture(feature: string): feature is Gesture {
    return GESTURES.some(name => name === feature);
}

export interface GestureState {
    turn: number;
    carrier: number;
    offset: number;
    speed: { turn: number; carrier: number; offset: number };
    strike: number;
    thump: number;
    step: number;
    hold: number;
}

export const restingGesture: GestureState = {
    speed: { turn: 0, carrier: 0, offset: 0 },
    turn: 0, carrier: 0, offset: 0, strike: 0, thump: 0, step: 0, hold: 0,
};

// Resolve back to the authored colour after excursions to either side of it.
const ACCENTS = [0.5, 1, 0.25, 0.75, 0] as const;

/**
 * Share the attack, bass response, colour steps and slower oscillators across the graph.
 * Integrate speed so a change of level never jumps phase. The stereo image pulls the
 * relative speed, with a small beating motion still present on a centred mono track.
 */
export function advanceGestures(
    state: GestureState, audio: ContinuousFeatures, seconds: number,
    onsets: readonly TimedFeatureEvent[] = [],
): GestureState {
    if (seconds <= 0) return state;
    const total = audio.leftLevel + audio.rightLevel;
    const pan = total > 0.0001 ? (audio.rightLevel - audio.leftLevel) / total : 0;
    // Take only attacks released for this frame. The slower transient envelope
    // is still high when the next subdivision arrives and would mask that hit.
    let strike = state.strike * Math.exp(-seconds / 0.062);
    let thump = state.thump * Math.exp(-seconds / 0.096);
    // A roll can keep articulating the drawing without cycling the entire palette.
    const hold = Math.max(0, state.hold - seconds);
    let change = false;
    let kicks = 0;
    for (const event of onsets) {
        const low = event.metadata?.lowExcitation ?? 0;
        kicks += event.strength * low;
        const force = Math.min(1, event.strength * 1.3);
        // Keep smaller subdivisions visible within a larger bass stroke.
        strike = Math.max(strike, force * force * (0.42 + 0.58 * low));
        thump = Math.max(thump, force * force * low);
        if (hold === 0 && event.strength >= 0.66 && low >= 0.4) change = true;
    }
    const signal = presence(audio);
    const activity = articulation(audio);
    const turn = drive(state.speed.turn, seconds, 1.1, 0.17,
        signal * (0.078 * audio.lowMid + activity * (0.14 * audio.lowMidExcite + 0.1 * audio.rmsExcite)));
    const carrier = drive(state.speed.carrier, seconds, 0.36, 1.05,
        signal * (0.08 * audio.rms + 0.12 * audio.bass + 0.32 * audio.transient
            + 0.5 * activity * audio.bassExcite), 0.15 * kicks);
    const offset = drive(state.speed.offset, seconds, 0.7, 0.29,
        signal * (0.075 * audio.rms + 0.10 * audio.highMid + 0.14 * audio.trebleExcite) * (1 + 0.95 * pan));
    return {
        strike, thump,
        step: change ? (state.step + 1) % ACCENTS.length : state.step,
        hold: change ? 0.32 : hold,
        speed: { turn: turn.speed, carrier: carrier.speed, offset: offset.speed },
        // Keep full turns so fine parameter drift can follow the same journey.
        turn: state.turn + turn.travel,
        carrier: (state.carrier + carrier.travel) % 1,
        offset: (state.offset + offset.travel) % 1,
    };
}

/** Scale a full unfolding to sixteen units of the authored drift curves. */
export function driftTime(state: GestureState) {
    return state.turn * 16;
}

function wave(turns: number): number {
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * turns);
}

export function gestureValues({ turn, carrier, offset, thump, strike, step }: GestureState): GestureValues {
    return {
        unfold: wave(turn),
        strike, thump,
        swell: 0.6 * wave(turn) + 0.4 * thump,
        accent: ACCENTS[step],
        leftPulse: wave(carrier),
        rightPulse: wave(carrier + offset),
        confluence: 1 - wave(offset),
    };
}
