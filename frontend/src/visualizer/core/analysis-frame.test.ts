import { expect, test } from 'vitest';
import { createFrameAnalysis, createPolledAnalysis } from './analysis-frame';
import type { RawOnset } from './features';

function tone(hz: number, seconds: number) {
    return Math.sin(2 * Math.PI * hz * seconds);
}

function pluck(hz: number, age: number) {
    return age < 0 ? 0 : Math.min(1, age / 0.006) * Math.exp(-8 * age) * tone(hz, age);
}

// A stereo drone beats at 1.6 Hz when collapsed to mono. Its apparent
// swells must never drive the flutes, crown or palette as percussion.
test.each([44100, 48000, 96000])('distinguishes stereo beating, treble and repeated bass at %i Hz', rate => {
    const frame = createFrameAnalysis(rate);
    const hits: RawOnset[] = [];
    for (let end = frame.size; end < 4 * rate; end += frame.size / 2) {
        for (let i = 0; i < frame.size; i++) {
            const time = (end - frame.size + i) / rate;
            const level = 0.1 * Math.min(1, time / 1.1);
            const notes = 0.22 * pluck(830, time - 2)
                + 0.5 * (pluck(64, time - 3) + pluck(64, time - 3.625));
            frame.left[i] = level * tone(220, time) + notes;
            frame.right[i] = level * tone(221.6, time) + notes;
        }
        const attack = frame.analyse(end / rate);
        if (attack) {
            expect(end / rate - attack.audioTime).toBeLessThan(0.025);
            hits.push(attack);
        }
    }

    expect(hits).toHaveLength(3);
    for (const [i, start] of [2, 3, 3.625].entries()) {
        expect(hits[i].audioTime).toBeGreaterThanOrEqual(start);
        expect(hits[i].audioTime - start).toBeLessThan(0.04);
    }
    expect(hits[0].lowExcitation).toBeLessThan(0.1);
    expect(hits[1].lowExcitation).toBeGreaterThan(0.4);
    expect(hits[2].lowExcitation).toBeGreaterThan(0.4);
});

test('opposite polarity preserves stereo levels even when the drawn waveform cancels', () => {
    const frame = createFrameAnalysis(48000);
    for (let i = 0; i < frame.size; i++) {
        frame.left[i] = tone(440, i / 48000);
        frame.right[i] = -frame.left[i];
    }
    expect(frame.analyse(1)).toBeUndefined();
    const snapshot = frame.snapshot(1, []);
    expect(snapshot.rms).toBeCloseTo(Math.SQRT1_2, 2);
    expect(snapshot.peak).toBeCloseTo(1, 3);
    expect(snapshot.spectralCentroidHz).toBeCloseTo(440, -1);
    expect(snapshot.waveform.every(value => value === 0)).toBe(true);
    expect(snapshot.onsets).toEqual([]);
});

test('a short high note 40 ms earlier does not consume the bass attack', () => {
    const rate = 48000;
    for (const offset of [0, 128, 256, 384]) {
        const frame = createFrameAnalysis(rate);
        const hits: RawOnset[] = [];
        for (let end = frame.size + offset; end < rate * 1.2; end += frame.size / 2) {
            for (let i = 0; i < frame.size; i++) {
                const t = (end - frame.size + i) / rate;
                frame.left[i] = 0.1 * tone(220, t) + 0.08 * pluck(880, t - 0.96) + 0.45 * pluck(60, t - 1);
            }
            frame.right.set(frame.left);
            const hit = frame.analyse(end / rate);
            if (hit) hits.push(hit);
        }
        expect(hits).toHaveLength(2);
        expect(hits[0].lowExcitation).toBeLessThan(0.1);
        expect(hits[1].lowExcitation).toBeGreaterThan(0.4);
        expect(hits[1].audioTime).toBeGreaterThanOrEqual(1);
    }
});

test('irregular screen polls catch exactly the same attacks as every audio hop', () => {
    const rate = 48000;
    const stream = createFrameAnalysis(rate);
    const poll = createPolledAnalysis(rate);
    const pcm = Float32Array.from({ length: 2 * rate }, (_, i) => {
        const t = i / rate;
        return 0.1 * tone(220, t) + 0.2 * pluck(740, t - 1) + 0.45 * pluck(70, t - 1.4);
    });
    const expected: RawOnset[] = [];
    for (let end = poll.size; end <= pcm.length; end += stream.size / 2) {
        stream.left.set(pcm.subarray(end - stream.size, end));
        stream.right.set(stream.left);
        const attack = stream.analyse(end / rate);
        if (attack) expected.push(attack);
    }
    expect(expected).toHaveLength(2);

    const actual: RawOnset[] = [];
    const intervals = [128, 1024, 2816, 768, 256];
    let tick = 0;
    for (let end = poll.size; end <= pcm.length; end += intervals[tick++ % intervals.length]) {
        poll.left.set(pcm.subarray(end - poll.size, end));
        poll.right.set(poll.left);
        actual.push(...poll.pull(end / rate).onsets);
        expect(poll.pull(end / rate).onsets).toEqual([]);
    }
    expect(actual).toEqual(expected);
});
