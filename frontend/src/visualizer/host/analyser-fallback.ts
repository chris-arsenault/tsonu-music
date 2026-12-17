/**
 * Main-thread analysis, for when the audio render thread is unavailable.
 *
 * `AudioWorklet` is a secure-context API. Over plain HTTP on anything but localhost it is simply not
 * there, so `addModule` throws and analysis stops before it starts — the visualizer then renders
 * perfectly while every feature reads zero, which looks like the music doing nothing rather than like
 * a failure. That is the worst possible way for this to break.
 *
 * An `AnalyserNode` carries no such restriction. It is measurably worse — the detector inherits
 * render-loop jank, which is exactly what ADR-0001 chose the worklet to avoid — but a scene that
 * responds with imprecise timing is far better than one that does not respond at all.
 *
 * The framing mirrors the worklet's and calls the same pure functions from `core/analysis-frame`, so the
 * two paths produce the same shape of snapshot from the same arithmetic.
 */

import { createPolledAnalysis } from '../core/analysis-frame';
import type { FeatureSnapshot } from '../core/features';

export interface AnalyserAnalysis {
    /** Computes a snapshot from the current analyser contents. Called once per frame by the loop. */
    pull(): FeatureSnapshot;
    reset(): void;
    connect(): void;
    disconnect(): void;
    dispose(): void;
}

export function createAnalyserAnalysis(
    context: AudioContext,
    source: AudioNode,
): AnalyserAnalysis {
    let frame = createPolledAnalysis(context.sampleRate);
    const splitter = context.createChannelSplitter(2);
    const left = context.createAnalyser();
    const right = context.createAnalyser();
    for (const analyser of [left, right]) {
        analyser.fftSize = frame.size;
        analyser.smoothingTimeConstant = 0;
    }

    let connected = false;

    const connect = (): void => {
        if (connected) {
            return;
        }

        // A parallel branch that terminates here, exactly as the worklet's did: none of these nodes
        // is connected onward, so nothing on the analysis side can reach the output.
        source.connect(splitter);
        splitter.connect(left, 0);
        splitter.connect(right, 1);
        connected = true;
    };

    connect();

    return {
        pull(): FeatureSnapshot {
            left.getFloatTimeDomainData(frame.left);
            right.getFloatTimeDomainData(frame.right);
            return frame.pull(context.currentTime);
        },

        reset(): void {
            frame = createPolledAnalysis(context.sampleRate);
        },

        connect,

        disconnect(): void {
            if (!connected) {
                return;
            }

            source.disconnect(splitter);
            connected = false;
        },

        dispose(): void {
            this.disconnect();
            splitter.disconnect();
        },
    };
}
