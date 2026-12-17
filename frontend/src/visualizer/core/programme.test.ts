import { describe, expect, test } from 'vitest';
import { advanceProgramme, selectComposition, startProgramme } from './programme';
import { silentFeatureBus } from './features';
import { emptyAuthoredScene } from './authored-scene';

const pieces = ['one', 'two', 'three'].map(id => ({
    id, title: id, minimumSeconds: 30, score: emptyAuthoredScene,
}));

describe('composition selection', () => {
    test('plays a full cycle and does not repeat across its boundary', () => {
        let current = selectComposition(pieces, 'first');
        const played = [current.composition.id];
        for (let i = 1; i < 30; i++) {
            const next = selectComposition(pieces, String(i), current);
            expect(next.composition).not.toBe(current.composition);
            played.push(next.composition.id);
            current = next;
        }
        for (let i = 0; i < played.length; i += 3) expect(new Set(played.slice(i, i + 3)).size).toBe(3);
    });

    test('a direct Lab selection starts a cycle with the requested piece', () => {
        const first = selectComposition(pieces, 'first');
        const next = selectComposition(pieces, 'next', first, first.composition.id);
        expect(next.composition).toBe(first.composition);
        expect(next.remaining).toHaveLength(2);
        expect(next.remaining).not.toContain(first.composition);
    });
});

describe('transition cues', () => {
    const accented = silentFeatureBus();
    accented.events.onset.push({ feature: 'onset', playbackTime: 30, audioTime: 30, strength: 0.8 });
    const state = { generation: 2, elapsed: 29.99, passage: 'answer' as const };
    const frame = { generation: 2, held: false, minimumSeconds: 30, deltaSeconds: 0.02, features: accented };

    test('the second passage starts on one accent without resetting the transition clock', () => {
        const halfway = { ...startProgramme(2), elapsed: 15 };
        const rest = advanceProgramme(halfway, { ...frame, features: silentFeatureBus() });
        expect(rest.cue).toBe('hold');
        const answer = advanceProgramme(rest.state, frame);
        expect(answer.cue).toBe('answer');
        expect(answer.state.elapsed).toBeCloseTo(15.04);
        expect(advanceProgramme(answer.state, frame).cue).toBe('hold');
        const late = { ...halfway, elapsed: 19 };
        expect(advanceProgramme(late, { ...frame, features: silentFeatureBus() }).cue).toBe('answer');
    });

    test('waits for the next accent after the minimum, then resets', () => {
        expect(advanceProgramme(startProgramme(2), frame).cue).toBe('hold');
        expect(advanceProgramme(state, frame)).toEqual({ state: startProgramme(2), cue: 'next' });
        const legato = { ...frame, features: silentFeatureBus() };
        expect(advanceProgramme(state, legato).cue).toBe('hold');
        expect(advanceProgramme({ ...state, elapsed: 38.99 }, legato).cue).toBe('next');
    });

    test('pause, reduced motion and the editor do not bank transitions', () => {
        for (const overrides of [{ deltaSeconds: 0 }, { reducedMotion: true }, { held: true, generation: 3 }]) {
            expect(advanceProgramme(state, { ...frame, ...overrides })).toEqual({ state, cue: 'hold' });
        }
    });

    test('a new track resets elapsed time and cannot also trigger a scheduled transition', () => {
        const newTrack = { ...frame, generation: 3 };
        const step = advanceProgramme(state, newTrack);
        expect(step).toEqual({ state: startProgramme(3), cue: 'next' });
        expect(advanceProgramme(step.state, newTrack).cue).toBe('hold');
    });
});
