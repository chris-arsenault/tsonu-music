/**
 * Analysis processor, running on the audio render thread.
 *
 * Detection happens here rather than by polling an `AnalyserNode` on the main thread so onset
 * timestamps do not inherit render-loop jank. That matters most exactly when the visualizer is
 * heaviest, which is when a main-thread detector would drift worst.
 *
 * This file is loaded through `addModule`, so it must stay self-contained apart from the pure core
 * modules Vite bundles into it. It must not allocate per render quantum.
 */

import { rms } from '../core/analysis';
import { createFrameAnalysis } from '../core/analysis-frame';

/** Analysis frames per posted snapshot. Decimated because per-quantum messaging is not viable. */
const FRAMES_PER_POST = 2;
/** Messages the main thread may send. */
export type AnalysisCommand = { kind: 'reset' };

class AnalysisProcessor extends AudioWorkletProcessor {
    private analysis = createFrameAnalysis(sampleRate);
    private readonly leftRing = new Float32Array(this.analysis.size);
    private readonly rightRing = new Float32Array(this.analysis.size);
    private writeIndex = 0;
    private samplesSinceFrame = 0;
    private framesSincePost = 0;

    constructor() {
        super();
        this.port.onmessage = (event: MessageEvent<AnalysisCommand>) => {
            if (event.data?.kind === 'reset') {
                this.reset();
            }
        };
    }

    process(inputs: Float32Array[][]): boolean {
        const input = inputs[0];
        if (!input || input.length === 0) {
            return true;
        }

        const left = input[0];
        const right = input.length > 1 ? input[1] : input[0];
        const quantum = left.length;
        const { size } = this.analysis;

        for (let i = 0; i < quantum; i += 1) {
            this.leftRing[this.writeIndex] = left[i];
            this.rightRing[this.writeIndex] = right[i];
            this.writeIndex = (this.writeIndex + 1) % size;
        }

        this.samplesSinceFrame += quantum;
        if (this.samplesSinceFrame < size / 2) return true;
        this.samplesSinceFrame = 0;

        const frame = this.analysis;
        for (let i = 0; i < size; i++) {
            const j = (this.writeIndex + i) % size;
            frame.left[i] = this.leftRing[j];
            frame.right[i] = this.rightRing[j];
        }

        // currentTime marks the start of this render quantum. The window
        // includes its samples. Send attacks without waiting for decimation.
        const attack = frame.analyse(currentTime + quantum / sampleRate);
        this.framesSincePost++;
        if (attack || this.framesSincePost >= FRAMES_PER_POST) {
            this.framesSincePost = 0;
            this.port.postMessage(frame.snapshot(currentTime, attack ? [attack] : [], rms(left), rms(right)));
        }
        return true;
    }

    private reset(): void {
        this.analysis = createFrameAnalysis(sampleRate);
        this.leftRing.fill(0);
        this.rightRing.fill(0);
        this.framesSincePost = 0;
        this.writeIndex = 0;
        this.samplesSinceFrame = 0;
    }
}

registerProcessor('tsonu-analysis', AnalysisProcessor);
