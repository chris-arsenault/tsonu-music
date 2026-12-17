import { describe, expect, test } from 'vitest';
import { resolveAuthoredScene } from '../core/authored-scene';
import { serializeScene, parseScene } from '../core/authored-scene-io';
import { graphCycles } from '../core/loop-gain';
import { isSuppressedByQuality } from '../core/passes';
import { QUALITY_LADDER } from '../core/performance';
import { createImpactBus } from '../core/impact';
import { silentFeatureBus } from '../core/features';
import { initialClock } from '../core/clock';
import type { FrameContext } from '../core/plugin';
import { COMPOSITIONS } from './compositions';
import { createM1Registry } from './registry';
import { createOnsetTrain, type OnsetTrain } from './fields/onset-train';
import { createRibbonPath, type Ribbon } from './sources/ribbon-path';
import { createThreadRenderer } from './sources/threads';

const registry = createM1Registry();

describe.each(COMPOSITIONS)('$title', piece => {
    test('replays the complete editable graph, including its grade and bounded feedback', () => {
        for (let seed = 0; seed < 12; seed++) {
            const passage = seed % 2 === 0 ? 'opening' : 'answer';
            const document = piece.score(String(seed), passage);
            expect(document).toEqual(piece.score(String(seed), passage));
            const parsed = parseScene(serializeScene(document));
            if (!parsed.ok) throw new Error(JSON.stringify(parsed));
            const resolved = resolveAuthoredScene(parsed.scene, registry, { requireSceneState: true });
            if (!resolved.ok) throw new Error(JSON.stringify(resolved.problems));
            expect(resolved.warnings).toEqual([]);
            const { graph, bindings, kernel, parameters, wired } = resolved.scene;
            expect(graph.state?.combineInstanceId).toBe('memory');
            expect(graph.present).toBe(graph.order.find(node => node.instanceId === 'memory')?.outputs.display);
            expect(kernel.gradeParameters).toMatchObject(document.kernel!.grade!.parameters!);
            expect(kernel.gradeBindings).toEqual([]);
            const nodes = wired.nodes.map(node => ({
                ...node,
                definition: {
                    ...node.definition,
                    defaultBindings: bindings.find(b => b.instanceId === node.instanceId)!.bindings,
                },
            }));
            const cycles = graphCycles(nodes, wired.edges, parameters);
            expect(cycles).toHaveLength(1);
            expect(cycles[0].gain).toBe(parameters.memory.historyWeight);
            expect(cycles[0].gain).toBeGreaterThan(0);
            expect(cycles[0].gain).toBeLessThan(1);
            for (const { instanceId, definition } of nodes) {
                for (const name of Object.keys(parameters[instanceId])) {
                    expect(definition.parameters, definition.id).toHaveProperty(name);
                }
            }
        }
    });

    test('each authored choice changes the graph and every combination resolves in both passages', () => {
        if (!piece.axes) return;
        let choices: Record<string, string>[] = [{}];
        for (const [axis, options] of Object.entries(piece.axes)) {
            const variants = options.map(value => serializeScene(piece.score('axis', 'opening', { [axis]: value })));
            expect(new Set(variants).size, axis).toBe(options.length);
            choices = choices.flatMap(pins => options.map(value => ({ ...pins, [axis]: value })));
        }
        for (const pins of choices) {
            for (const passage of ['opening', 'answer'] as const) {
                const graph = piece.score('axis', passage, pins);
                const result = resolveAuthoredScene(graph, registry, { requireSceneState: true });
                if (!result.ok || result.warnings.length) {
                    throw new Error(JSON.stringify({ pins, passage, problems: result.ok ? result.warnings : result.problems }));
                }
            }
        }
    });

    test('retains a visible path through every active quality level', () => {
        const result = resolveAuthoredScene(piece.score('floor'), registry, { requireSceneState: true });
        if (!result.ok) throw new Error(JSON.stringify(result.problems));
        const { graph } = result.scene;
        for (const profile of QUALITY_LADDER.filter(p => !p.suspended)) {
            const live = new Set<string>();
            for (const node of graph.order) {
                const { capabilities, character, cost } = node.definition;
                if (isSuppressedByQuality(capabilities, character.dominance, cost.gpu, profile)) continue;
                if (node.definition.category === 'source' || Object.values(node.inputs).some(id => live.has(id))) {
                    for (const output of node.definition.outputs) {
                        if (output.type === 'color-texture') live.add(node.outputs[output.name]);
                    }
                }
            }
            expect(live.has(graph.present!)).toBe(true);
        }
    });
});

function ribbonScene() {
    const values = new Map<string, unknown>();
    const events = createOnsetTrain();
    const fold = createRibbonPath();
    const ink = createThreadRenderer();
    const ctx = { seed: 0.25, registerShader() {} };
    const pulses = events.create({ ...ctx, instanceId: 'strikes', outputs: { attacks: 'hits' } });
    const path = fold.create({ ...ctx, instanceId: 'fold', outputs: { path: 'curve' } });
    const threads = ink.create({ ...ctx, instanceId: 'silk' });
    const frame: FrameContext = {
        seed: 0.25, parameters: {}, inputs: {}, clock: { ...initialClock, state: 'playing' },
        features: silentFeatureBus(), renderWidth: 640, renderHeight: 360, deltaSeconds: 0.05,
        impacts: createImpactBus(), publishImpacts() {}, uploadGeometry() {}, readField: () => undefined,
        readValue: <T>(id?: string) => values.get(id ?? '') as T | undefined,
        publishValue: (id, value) => values.set(id, value),
    };
    return (strength: number, overrides: Partial<FrameContext> = {}) => {
        const features = silentFeatureBus();
        if (strength) features.events.onset.push({ feature: 'onset', strength, audioTime: 0, playbackTime: 0 });
        const base = { ...frame, features, ...overrides };
        pulses.update({ ...base, parameters: events.parameters! });
        path.update({ ...base, inputs: { pulses: 'hits' }, parameters: fold.parameters! });
        threads.update({ ...base, inputs: { path: 'curve' }, parameters: ink.parameters! });
        const passes = threads.render({ ...frame, outputs: { color: 'threads' }, previous: {} });
        return {
            train: values.get('hits') as OnsetTrain,
            ribbon: values.get('curve') as Ribbon,
            passes,
        };
    };
}

describe('Filament', () => {
    test('a strike changes the geometry, not just the global light', () => {
        const quiet = ribbonScene()(0);
        const hit = ribbonScene()(1);
        const after = hit.ribbon.samples;
        let moved = 0;
        for (let i = 0; i < after.length; i += 12) {
            if (Math.abs(after[i] - quiet.ribbon.samples[i]) > 0.0001) moved++;
        }
        // The neighbourhood of the impulse moves. The rest of the loop stays put.
        expect(moved).toBeGreaterThan(0);
        expect(moved).toBeLessThan(after.length / 24);
    });

    test('distinct hits wind up the path, hold on pause and clear on a seek', () => {
        const draw = ribbonScene();
        for (let i = 0; i < 90; i++) draw(1);
        const { train, ribbon } = draw(0);
        expect(train.charge).toBeGreaterThan(0.8);
        expect(train.attacks.length).toBeLessThanOrEqual(11);
        const before = ribbon.samples.slice();
        expect(draw(1, { deltaSeconds: 0 }).ribbon.samples).toEqual(before);
        draw(0, { deltaSeconds: 0, clearTransients: true });
        expect(train).toEqual({ charge: 0, attacks: [] });
    });

    test('reduced motion suppresses launches and the quality ladder reduces instance counts', () => {
        const draw = ribbonScene();
        const { train, passes } = draw(1, { reducedMotion: true, particleScale: 0.25 });
        expect(train.attacks).toHaveLength(0);
        expect(passes[0]).toMatchObject({ primitive: 'line-strip', clear: true, instanceCount: 24 });
        expect(draw(0).passes[0]).toMatchObject({ instanceCount: 96 });
    });
});
