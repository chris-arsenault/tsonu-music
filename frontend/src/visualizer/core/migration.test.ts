import { expect, test } from 'vitest';
import { COMPOSITIONS } from '../plugins/compositions';
import { createM1Registry } from '../plugins/registry';
import { resolveAuthoredScene } from './authored-scene';
import { restingCycles } from './conductor';
import { migrationGraph } from './migration-graph';
import {
    advanceMigration, migrationMorph, needsRewire, redirect, settledScore, travelling,
    type Migration, type Score,
} from './migration';

const registry = createM1Registry();

function score(piece: string, prefix = ''): Score {
    const selected = COMPOSITIONS.find(item => item.id === piece)!;
    return { piece, prefix, document: selected.score(piece, prefix ? 'opening' : 'answer') };
}

function compile(state: Migration) {
    const result = migrationGraph(state);
    const compiled = resolveAuthoredScene(result.document, registry, { requireSceneState: true });
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.problems));
    expect(compiled.warnings).toEqual([]);
    const { graph, parameters } = compiled.scene;
    expect(graph.resourceNamespace).toBe(state.namespace);
    expect(graph.state?.combineInstanceId).toBe('memory');
    const draw = migrationMorph(state, result.instruments, restingCycles);
    for (const [id, p] of Object.entries(parameters)) {
        draw(id, p);
        expect(Object.values(p).every(Number.isFinite), id).toBe(true);
    }
    return { graph, parameters };
}

test('an interrupted change inherits the live field and material, then releases the old drawings', () => {
    const original = settledScore(score('orrery'));
    const { graph } = compile(original);
    const crown = graph.order.find(n => n.instanceId === 'crown')!;
    let state = redirect(original, score('bloom', 'b_'), 'Texture');
    let changed = false;
    for (let frame = 0; frame < 360; frame++) {
        if (frame === 76) {
            expect(state.parts.material.from.piece).toEqual('bloom');
            expect(state.parts.subject.to?.piece).toEqual('bloom');
            const subject = state.parts.subject;
            state = redirect(state, score('sideband', 'c_'), 'Rhythm');
            expect(state.parts.subject).toBe(subject);
            expect(state.redirected).toBe(true);
            const partial = compile(state).graph;
            expect(partial.order.find(n => n.instanceId === 'crown')?.outputs).toEqual(crown.outputs);
            expect(partial.order.find(n => n.instanceId === 'crown')?.inputs.field).toEqual(
                partial.order.find(n => n.instanceId === 'b_current')?.outputs.flow,
            );
        }
        const next = advanceMigration(state, 0.25);
        if (needsRewire(state, next)) {
            const live = compile(next).graph;
            expect(live.state?.stateResource).toBe(graph.state?.stateResource);
            expect(live.order.filter(n => n.definition.temporalCombine)).toHaveLength(1);
            changed = true;
        }
        state = next;
    }
    expect(changed).toBe(true);
    expect(travelling(state)).toBe(false);
    const ids = compile(state).graph.order.map(n => n.instanceId);
    expect(ids).toContain('c_city');
    expect(ids).not.toContain('crown');
    expect(ids.some(id => id.startsWith('b_'))).toBe(false);
});

test('harmonic motion leaves the subject intact while its pigments move, and pauses exactly', () => {
    const start = settledScore(score('moth'));
    let state = redirect(start, score('vesper', 'v_'), 'Harmony');
    for (let i = 0; i < 24; i++) state = advanceMigration(state, 0.25);
    expect(state.parts.colour.progress).toBeGreaterThan(0.5);
    expect(state.parts.subject.to).toBeUndefined();
    expect(advanceMigration(state, 0)).toBe(state);
    expect(compile(state).parameters.lens.hue).not.toBe(compile(start).parameters.lens.hue);
    for (let i = 0; i < 200; i++) {
        const next = advanceMigration(state, 0.25);
        if (needsRewire(state, next)) compile(next);
        state = next;
    }
    expect(migrationGraph(state).document.assetBindings).toEqual([]);
});

test('the flower and the crown can share one flowing oil plate before the crown leaves', () => {
    let state = redirect(settledScore(score('orrery')), score('bloom', 'b_'), 'Long passage');
    for (let i = 0; i < 124; i++) state = advanceMigration(state, 0.25);
    const { graph } = compile(state);
    const oil = graph.order.find(node => node.instanceId === 'b_water')!.outputs.color;
    expect(graph.order.find(node => node.instanceId === 'crown')?.inputs.sky).toBe(oil);
    expect(graph.order.find(node => node.instanceId === 'b_flower')?.inputs.water).toBe(oil);
    expect(graph.order.find(node => node.instanceId === 'exchange-subject')).toBeDefined();
});
