import type { ContinuousFeatures, TimedFeatureEvent } from './features';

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
    strike: number;
    thump: number;
    step: number;
    hold: number;
}

export const restingGesture: GestureState = {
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
    for (const event of onsets) {
        const low = event.metadata?.lowExcitation ?? 0;
        const force = Math.min(1, event.strength * 1.3);
        // Keep smaller subdivisions visible within a larger bass stroke.
        strike = Math.max(strike, force * force * (0.42 + 0.58 * low));
        thump = Math.max(thump, force * force * low);
        if (hold === 0 && event.strength >= 0.66 && low >= 0.4) change = true;
    }
    return {
        strike, thump,
        step: change ? (state.step + 1) % ACCENTS.length : state.step,
        hold: change ? 0.32 : hold,
        turn: (state.turn + seconds * (0.036 + 0.053 * audio.lowMid + 0.029 * audio.transient)) % 1,
        carrier: (state.carrier + seconds * (0.31 + 0.23 * audio.bass)) % 1,
        offset: (state.offset + seconds * (0.057 + 0.066 * audio.highMid + 0.11 * pan) + 1) % 1,
    };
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
