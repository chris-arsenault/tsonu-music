import { expect, test } from 'vitest';
import { answerVariation, createConductor, morphology, restingCycles, transitionFrom } from './conductor';
import { silentFeatureBus } from './features';
import { selectComposition, startProgramme } from './programme';
import { createSectionTracker, type StereoSpectrum } from './sections';
import { COMPOSITIONS } from '../plugins/compositions';

function chord(notes: number[], gain = -25): StereoSpectrum {
    const channel = new Float32Array(4096).fill(-Infinity);
    for (const hz of notes) channel[Math.round(hz * 8192 / 48000)] = gain;
    return { left: channel, right: channel, sampleRate: 48000 };
}

const tonic = chord([330, 440, 554]);
const shift = chord([349, 466, 587]);

function play(duration: number, music: (time: number) => StereoSpectrum, end = 180) {
    const conductor = createConductor();
    let state = startProgramme(1);
    const cues = [];
    for (let t = 0.125; t <= duration; t += 0.125) {
        const features = silentFeatureBus();
        if (t % 0.5 === 0) features.events.onset.push({
            feature: 'onset', audioTime: t, playbackTime: t, strength: 0.8,
        });
        const step = conductor.advance(state, {
            generation: 1, held: false, reset: false, time: t, duration: end,
            minimumSeconds: 40, deltaSeconds: 0.125, features, spectrum: music(t),
        });
        if (step.cue !== 'hold') cues.push(step.last!);
        state = step.state;
    }
    return cues;
}

test('a passage and a whole composition can change on sustained harmonic shifts at equal loudness', () => {
    const cues = play(40, t => t < 14 || t >= 32 ? tonic : shift);
    expect(cues.map(({ kind, reason }) => [kind, reason])).toEqual([['answer', 'Harmony'], ['next', 'Harmony']]);
    for (const [i, cue] of cues.entries()) {
        expect(cue.time).toBeGreaterThan([14, 32][i]);
        expect(cue.time).toBeLessThan([18, 36][i]);
        expect(cue.time % 0.5).toBe(0);
    }
});

test('a single crash and a gain step do not replace a composition, steady music gets a slow fallback', () => {
    const louder = chord([330, 440, 554], -8);
    const crash = chord([4000, 5500, 6200], -3);
    const cues = play(50, t => t === 15 ? crash : t < 17 ? tonic : louder);
    expect(cues.map(cue => cue.reason)).toEqual(['Long passage', 'Long passage']);
    expect(cues[1].time).toBeGreaterThan(40);
    expect(play(45, () => tonic, 45)).toHaveLength(1);
});

test('rhythmic density can change independently of an identical spectrum', () => {
    const track = createSectionTracker();
    for (let t = 0.125; t <= 10; t += 0.125) track(tonic, t, 0, 0);
    for (let t = 10.125; t < 12; t += 0.125) track(tonic, t, 0.55, 0.24);
    const delta = track(tonic, 12, 0.55, 0.24);
    expect(delta.reason).toBe('Rhythm');
    expect(delta.strength).toBeGreaterThan(0.8);
    expect(delta.harmony).toBeCloseTo(0);
    expect(delta.texture).toBeCloseTo(0);
    expect(track(chord([]), 12.125, 0, 0).strength).toBe(0);
    expect(track(shift, 12.25, 0, 0).strength).toBe(0);
});

test('held, paused and reduced-motion frames bank no motion or cues, seeking clears a pending change', () => {
    const conductor = createConductor();
    const frame = {
        generation: 1, held: false, reset: false, time: 30, duration: 120,
        minimumSeconds: 40, deltaSeconds: 0.125, features: silentFeatureBus(),
    };
    let state = { ...startProgramme(1), elapsed: 21.9 };
    for (let i = 0; i < 72; i++) {
        const step = conductor.advance(state, { ...frame, ...[{ held: true }, { reducedMotion: true }, { deltaSeconds: 0 }][i % 3] });
        expect(step.cycles.shape).toBe(0);
        expect(step.state).toEqual(state);
    }
    for (let i = 0; i < 70; i++) state = conductor.advance(state, frame).state;
    expect(conductor.advance(state, frame).pending).toBe('Long passage');
    const reset = conductor.advance(state, { ...frame, reset: true, deltaSeconds: 0 });
    expect(reset.pending).toBeUndefined();
    expect(reset.cycles.depth).toBe(0);
    expect(reset.state.elapsed).toBe(0);
    const next = conductor.advance(state, { ...frame, generation: 2 });
    expect(next.cue).toBe('next');
    expect(next.last).toBeUndefined();
});

test('circular harmonics pass through fractional shapes and close at a full cycle', () => {
    const samples = Array.from({ length: 101 }, (_, i) => {
        const p = { lobes: 3, tilt: 0.7, pearl: 0.2 };
        morphology('orrery', { ...restingCycles, shape: i / 100 })('crown', p);
        return p.lobes;
    });
    expect(samples[0]).toBeCloseTo(samples[100]);
    expect(Math.max(...samples)).toBeCloseTo(5);
    expect(samples.slice(1).every((x, i) => Math.abs(x - samples[i]) < 0.07)).toBe(true);
});

test('a blend carries the metal to the flower, a passage changes one choice and preferences respect the catalogue', () => {
    const state = startProgramme(1);
    const direction = createConductor().advance(state, {
        time: 0, duration: 120, reset: false, features: silentFeatureBus(), generation: 1,
        deltaSeconds: 0, minimumSeconds: 42, held: false,
    });
    const first = selectComposition(COMPOSITIONS, 'a', undefined, 'orrery');
    const choices = { metal: 'garnet', orbit: 'polar', crown: 'trefoil', spin: 'direct' };
    const transition = transitionFrom('orrery', choices, {
        ...direction, last: { time: 40, kind: 'next', reason: 'Texture' },
    });
    expect(transitionFrom('orrery', choices, {
        ...direction, last: { time: 40, kind: 'next', reason: 'Rhythm' },
    }).preferred).toBe('sideband');
    expect(transition.pins.rotation).toBe('parallel');
    expect(transition.pins.ink).toBe('garnet');
    expect(answerVariation(choices, first.composition.axes)).toEqual({ ...choices, orbit: 'equatorial' });
    const next = selectComposition(COMPOSITIONS, 'b', first, undefined, transition.preferred);
    expect(next.composition.id).toBe('bloom');
    expect(selectComposition(COMPOSITIONS, 'c', next, undefined, 'orrery').composition.id).not.toBe('orrery');
});

test('a sustained harmony change redirects a migration once, without scheduling an answer over it', () => {
    const conductor = createConductor();
    let state = startProgramme(1);
    const changes = [];
    for (let time = 0.125; time <= 52; time += 0.125) {
        const step = conductor.advance(state, {
            generation: 1, time, duration: 100, held: false, reset: false, minimumSeconds: 50,
            deltaSeconds: 0.125, features: silentFeatureBus(), migration: { redirected: changes.length > 0 },
            spectrum: time < 15 || time > 35 ? tonic : shift,
        });
        if (step.cue !== 'hold') changes.push(step.last);
        state = step.state;
    }
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: 'next', reason: 'Harmony' });
    expect(state.elapsed).toBe(0);
});
