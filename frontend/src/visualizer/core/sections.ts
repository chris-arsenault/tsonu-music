import { clamp01 } from './bindings';

export interface StereoSpectrum {
    /** Web Audio magnitudes in dB. The arrays are borrowed for one observation. */
    left: Float32Array;
    right: Float32Array;
    sampleRate: number;
}

interface Observation {
    time: number;
    colour: number[];
    pitch: number[];
    hits: number;
    bass: number;
    seconds: number;
}

export interface Shift {
    harmony: number;
    texture: number;
    rhythm: number;
    strength: number;
    reason: 'Harmony' | 'Texture' | 'Rhythm' | '';
}

export const quietShift: Shift = { harmony: 0, texture: 0, rhythm: 0, strength: 0, reason: '' };

function unit(values: number[]): number[] {
    const length = Math.hypot(...values) || 1;
    return values.map(x => x / length);
}

// Use a much longer window than the drum detector. Fold local spectral peaks
// onto pitch classes with fractional votes to avoid jumps across bin edges.
function describe({ left, right, sampleRate }: StereoSpectrum) {
    const colour = Array<number>(9).fill(0);
    const pitch = Array<number>(12).fill(0);
    const hz = sampleRate / (2 * left.length);
    let previous = 0;
    let current = 0;
    for (let i = 1; i < left.length && i * hz < 16000; i++) {
        const next = 10 ** (left[i] / 10) + 10 ** (right[i] / 10);
        const frequency = (i - 1) * hz;
        if (frequency >= 35) {
            colour[Math.min(8, Math.floor(Math.log2(frequency / 35)))] += current;
        }
        if (frequency >= 95 && frequency < 2300 && current > previous && current >= next) {
            const offset = 0.5 * (next - previous) / (2 * current - previous - next);
            const note = 69 + 12 * Math.log2((frequency + offset * hz) / 440);
            const fraction = note - Math.floor(note);
            const index = Math.floor(note) % 12;
            pitch[index] += (1 - fraction) * Math.sqrt(current);
            pitch[(index + 1) % 12] += fraction * Math.sqrt(current);
        }
        previous = current;
        current = next;
    }
    // A master gain change preserves both directions. Silence has no direction.
    if (colour.reduce((a, b) => a + b, 0) < 1e-8) return;
    return { colour: unit(colour.map(Math.sqrt)), pitch: unit(pitch) };
}

function summarize(samples: Observation[]) {
    const pitch = Array<number>(12).fill(0);
    const colour = Array<number>(9).fill(0);
    let seconds = 0;
    let hits = 0;
    let bass = 0;
    for (const sample of samples) {
        seconds += sample.seconds;
        hits += sample.hits;
        bass += sample.bass;
        for (let i = 0; i < 12; i++) pitch[i] += sample.pitch[i] * sample.seconds;
        for (let i = 0; i < 9; i++) colour[i] += sample.colour[i] * sample.seconds;
    }
    return { pitch: unit(pitch), colour: unit(colour), hits: hits / seconds, bass: bass / seconds };
}

function distance(a: number[], b: number[]) {
    return Math.hypot(...a.map((x, i) => x - b[i]));
}

/** Compare the last two seconds with the preceding eight. Silence, a seek or
 * an interruption cannot become evidence for a new musical section. */
export function createSectionTracker() {
    let history: Observation[] = [];
    let last = 0;
    return (spectrum: StereoSpectrum, time: number, hits: number, bass: number): Shift => {
        const seconds = time - last;
        last = time;
        const shape = describe(spectrum);
        if (seconds > 0.6 || !shape) history = [];
        if (!shape || seconds <= 0 || seconds > 0.6) return quietShift;
        history.push({ ...shape, time, hits, bass, seconds });
        while (time - history[0].time >= 10) history.shift();
        if (time - history[0].time < 6) return quietShift;
        const split = history.findIndex(sample => time - sample.time < 2);
        const prior = summarize(history.slice(0, split));
        const recent = summarize(history.slice(split));
        const harmony = distance(prior.pitch, recent.pitch);
        const texture = distance(prior.colour, recent.colour);
        const rhythm = Math.hypot((recent.hits - prior.hits) / 3, (recent.bass - prior.bass) / 1.6);
        const evidence = [harmony / 1.12, texture / 0.57, rhythm / 1.16];
        const strongest = Math.max(...evidence);
        const reason = (['Harmony', 'Texture', 'Rhythm'] as const)[evidence.indexOf(strongest)];
        const support = evidence.reduce((a, b) => a + b, 0) - strongest;
        return { harmony, texture, rhythm, strength: clamp01(0.72 * strongest + 0.28 * support), reason };
    };
}
