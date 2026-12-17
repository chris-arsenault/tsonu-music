import type { ContinuousFeatures } from './features';

export const GESTURES = ['unfold', 'leftPulse', 'rightPulse', 'confluence'] as const;
export type Gesture = typeof GESTURES[number];
export type GestureValues = Record<Gesture, number>;

export function isGesture(feature: string): feature is Gesture {
    return GESTURES.some(name => name === feature);
}

export interface GestureState {
    turn: number;
    carrier: number;
    offset: number;
}

export const restingGesture: GestureState = { turn: 0, carrier: 0, offset: 0 };

/**
 * A slow opening and two slightly detuned visual oscillators shared by the whole graph.
 * Integrate speed so a change of level never jumps phase. The stereo image pulls the
 * relative speed, with a small beating motion still present on a centred mono track.
 */
export function advanceGestures(
    state: GestureState, audio: ContinuousFeatures, seconds: number,
): GestureState {
    if (seconds <= 0) return state;
    const total = audio.leftLevel + audio.rightLevel;
    const pan = total > 0.0001 ? (audio.rightLevel - audio.leftLevel) / total : 0;
    return {
        turn: (state.turn + seconds * (0.036 + 0.053 * audio.lowMid + 0.029 * audio.transient)) % 1,
        carrier: (state.carrier + seconds * (0.31 + 0.23 * audio.bass)) % 1,
        offset: (state.offset + seconds * (0.057 + 0.066 * audio.highMid + 0.11 * pan) + 1) % 1,
    };
}

function wave(turns: number): number {
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * turns);
}

export function gestureValues({ turn, carrier, offset }: GestureState): GestureValues {
    return {
        unfold: wave(turn),
        leftPulse: wave(carrier),
        rightPulse: wave(carrier + offset),
        confluence: 1 - wave(offset),
    };
}
