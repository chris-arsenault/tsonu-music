import {
    createBeatTracker,
    observeOnset,
    peak,
    rms,
    SPECTRAL_BANDS,
    bandEnergy,
    spectralCentroid,
    spectralFlux,
    type BandName,
} from './analysis';
import { createAttackState, detectAttack } from './attacks';
import { computeStereoSpectrum, createSpectrumScratch } from './fft';
import type { FeatureSnapshot, RawOnset } from './features';

const POSTED_SPECTRUM_BINS = 64;
const POSTED_WAVEFORM_SAMPLES = 128;

/** Per-stream scratch, shared by the worklet and the polling fallback.
 * The caller supplies both channels in chronological order for each window. */
export function createFrameAnalysis(sampleRate: number) {
    // Keep about 21 ms of sound at both standard and high sample rates.
    // A fixed 1024 samples at 96 kHz leaves just one non-DC bin below 125 Hz.
    const size = Math.max(256, 2 ** Math.round(Math.log2(sampleRate * 0.021)));
    const left = new Float32Array(size);
    const right = new Float32Array(size);
    const scratch = createSpectrumScratch(size);
    const previous = new Float32Array(size / 2);
    const attacks = createAttackState(size / 2);
    let flux = 0;
    let primed = false;
    let beat = createBeatTracker();

    function analyse(endTime: number): RawOnset | undefined {
        computeStereoSpectrum(scratch, left, right);
        flux = primed ? spectralFlux(scratch.magnitude, previous) : 0;
        previous.set(scratch.magnitude);
        primed = true;
        const attack = detectAttack(attacks, scratch.magnitude, sampleRate, endTime);
        if (attack) beat = observeOnset(beat, attack.audioTime);
        return attack;
    }

    function snapshot(
        audioTime: number, onsets: RawOnset[], leftLevel?: number, rightLevel?: number,
    ): FeatureSnapshot {
        const { magnitude } = scratch;
        const bands = {} as Record<BandName, number>;
        for (const band of SPECTRAL_BANDS) {
            bands[band.name] = bandEnergy(magnitude, size, sampleRate, band.lowHz, band.highHz);
        }
        const leftRms = rms(left);
        const rightRms = rms(right);
        const level = Math.hypot(leftRms, rightRms) * Math.SQRT1_2;
        const highest = Math.max(peak(left), peak(right));
        // Mono is only for drawing the waveform. Reuse the finished FFT buffer.
        for (let i = 0; i < size; i++) scratch.real[i] = (left[i] + right[i]) * 0.5;
        return {
            audioTime, rms: level, peak: highest, bands,
            leftLevel: leftLevel ?? leftRms, rightLevel: rightLevel ?? rightRms,
            spectralCentroidHz: spectralCentroid(magnitude, size, sampleRate),
            spectralFlux: flux,
            beatPeriodSeconds: beat.periodSeconds,
            beatConfidence: beat.confidence,
            beatAnchorAudioTime: beat.anchorTime,
            onsets,
            spectrum: decimate(magnitude, POSTED_SPECTRUM_BINS),
            waveform: decimate(scratch.real, POSTED_WAVEFORM_SAMPLES),
        };
    }

    return { size, left, right, analyse, snapshot };
}

/**
 * AnalyserNode supplies a rolling history. Advance by half a window of audio
 * even if a screen refresh covers several hops, or none. Read at most seven
 * windows after a stall and never replay history from before a reset.
 */
export function createPolledAnalysis(sampleRate: number) {
    const frame = createFrameAnalysis(sampleRate);
    const size = 4 * frame.size;
    const left = new Float32Array(size);
    const right = new Float32Array(size);
    let nextEnd: number | undefined;

    function pull(audioTime: number): FeatureSnapshot {
        const now = Math.round(audioTime * sampleRate);
        const earliestEnd = now - size + frame.size;
        let end = Math.max(nextEnd ?? now, earliestEnd);
        const onsets: RawOnset[] = [];
        for (; end <= now; end += frame.size / 2) {
            const offset = size + end - now;
            frame.left.set(left.subarray(offset - frame.size, offset));
            frame.right.set(right.subarray(offset - frame.size, offset));
            const attack = frame.analyse(end / sampleRate);
            if (attack) onsets.push(attack);
        }
        nextEnd = end;
        return frame.snapshot(audioTime, onsets);
    }

    return { size, left, right, pull };
}

/** Averages `source` down to `length` buckets. */
function decimate(source: Float32Array, length: number): Float32Array {
    const output = new Float32Array(length);
    const stride = source.length / length;

    for (let i = 0; i < length; i += 1) {
        const start = Math.floor(i * stride);
        const end = Math.min(source.length, Math.floor((i + 1) * stride));

        let sum = 0;
        for (let j = start; j < end; j += 1) {
            sum += source[j];
        }
        output[i] = end > start ? sum / (end - start) : 0;
    }

    return output;
}
