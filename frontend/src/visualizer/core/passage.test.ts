import { expect, test } from 'vitest';
import { COMPOSITIONS } from '../plugins/compositions';
import { value } from '../plugins/score';
import { answerVariation, createConductor, morphology } from './conductor';
import { silentFeatureBus } from './features';
import { passageFrame, type Voice } from './passage';
import { startProgramme } from './programme';
import { arrange } from './variation';

test('the opening keeps reacting during a passage and a camera reversal brakes in place', () => {
    const input = silentFeatureBus();
    input.continuous.bass = 1;
    const camera = (speed: number, radius: number): Voice => ({
        parameters: { position: 53, radius: 0.1, rows: speed > 0 ? 12 : 36 },
        bindings: [
            { ...value('position', 'bass', 0, speed), mode: 'rate' },
            value('radius', 'bass', 0, radius),
        ],
    });
    const a = camera(2, 1);
    const b = camera(-2, 3);
    const start = passageFrame(b, a, 0, input, 0.1, 0, 0);
    expect(start.drawn.position).toBeCloseTo(53.2);
    expect(start.drawn.rows).toBe(12);
    const middle = passageFrame({ ...b, parameters: start.parameters }, start.opening, 0.5, input, 0.1, 0, 0);
    expect(middle.drawn.position).toBeCloseTo(53.2);
    expect(middle.drawn.rows).toBe(24);
    const end = passageFrame({ ...b, parameters: middle.parameters }, middle.opening, 1, input, 0.1, 0, 0);
    expect(end.drawn.position).toBeCloseTo(53);
    expect(end.drawn.rows).toBe(36);
    expect(end.opening).toBeUndefined();
    input.continuous.bass = 0;
    expect(passageFrame(b, a, 0.5, input, 0.1, 0, 0).drawn.radius).toBeLessThan(middle.drawn.radius);
});

test.each(COMPOSITIONS)('$title keeps its live nodes and ports across the answer', piece => {
    const pins = arrange(piece.axes ?? {}, 'show');
    const first = piece.score('show', 'opening', pins);
    const second = piece.score('show', 'answer', answerVariation(pins, piece.axes));
    const identities = (graph: typeof first) => graph.nodes.map(n => [n.id, n.pluginId, n.seed]);
    expect(identities(first)).toEqual(identities(second));
    expect(first.edges).toEqual(second.edges);
});

test('the camera, lighting and secondary subject move independently through a musical passage', () => {
    const conductor = createConductor();
    let state = startProgramme(1);
    const visits: Record<string, number>[] = [];
    const features = silentFeatureBus({ leftLevel: 0.1, bass: 0.7, lowMid: 0.6, mid: 0.75, highMid: 0.4 });
    for (let t = 0; t < 60; t += 0.125) {
        features.continuous.trebleExcite = t % 0.375 === 0 ? 1 : 0;
        features.events.onset = t % 0.5 === 0 ? [{
            feature: 'onset', strength: 0.7, playbackTime: t, audioTime: t, metadata: { lowExcitation: 0.8 },
        }] : [];
        const next = conductor.advance(state, {
            time: t, duration: 180, generation: 1, features, held: false,
            reset: false, minimumSeconds: 42, deltaSeconds: 0.125,
        });
        state = next.state;
        const move = morphology('orrery', next.cycles);
        const p: Record<string, number> = {};
        move('lens', p);
        move('companion', p);
        visits.push(p);
    }
    const range = (key: string) => {
        const values = visits.map(p => p[key]);
        return Math.max(...values) - Math.min(...values);
    };
    expect(range('zoom')).toBeGreaterThan(0.55);
    expect(range('film')).toBeGreaterThan(0.6);
    expect(range('bearing')).toBeGreaterThan(0.32);
    expect(visits.some(p => p.light > 0.9 && p.film < 0.4)).toBe(true);
});

test('independent scores meet at the same sky and orbit in the middle of a handoff', () => {
    const cycles = { shape: 0.16, depth: 0.62, dye: 0.45, orbit: 0.3, focus: 0.24, tide: 0.81, light: 0.28 };
    for (const node of ['horizon', 'companion']) {
        const states = COMPOSITIONS.map(({ id }) => {
            const params = {};
            morphology(id, cycles, 1)(node, params);
            return params;
        });
        for (const item of states) expect(item).toEqual(states[0]);
    }
});
