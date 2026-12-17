import { AUTHORED_SCENE_VERSION, edgeIdFor, type AuthoredScene, type AuthoredNode, type AuthoredEdge } from '../core/authored-scene';
import { layoutNodes } from '../core/graph-layout';
import type { Composition, Passage } from '../core/programme';
import { assetResourceId } from '../core/wiring';
import { createRng } from '../core/random';

type Node = Omit<AuthoredNode, 'position'>;

function link(fromId: string, output: string, toId: string, input: string, feedback = false): AuthoredEdge {
    const from = { node: fromId, port: output };
    const to = { node: toId, port: input };
    return { id: edgeIdFor(from, to, feedback), from, to, feedback };
}

function composition(entropy: string, nodes: Node[], edges: AuthoredEdge[], exposure: number): AuthoredScene {
    const positions = layoutNodes(nodes, edges.map(edge => ({
        from: edge.from.node, to: edge.to.node, feedback: edge.feedback,
    })), { rowHeight: 320 });
    return {
        version: AUTHORED_SCENE_VERSION, entropy,
        nodes: nodes.map(node => ({ ...node, position: positions[node.id] })),
        edges, assetBindings: [], present: { node: 'memory', port: 'display' },
        kernel: {
            grade: { parameters: { tint: 0, contrast: 0.92, saturation: 0.87, exposure }, bindings: [] },
            palette: { strength: 0 },
        },
    };
}

function trails(source: string): AuthoredEdge[] {
    return [
        link(source, 'color', 'memory', 'source'),
        link('memory', 'color', 'transport', 'source', true),
        link('transport', 'color', 'memory', 'history'),
    ];
}

export function filament(entropy: string, passage: Passage = 'opening'): AuthoredScene {
    const spin = createRng(entropy).fork('filament').chance(0.5) ? 1 : -1;
    return composition(entropy, [
        { id: 'strikes', pluginId: 'OnsetTrain' },
        {
            id: 'fold', pluginId: 'RibbonPath',
            // Unroll the bundle into a wide fan and turn against the flow of the dust.
            bindings: passage === 'opening' ? undefined : [
                { parameter: 'width', feature: 'mid', outputRange: [0.23, 0.79], attack: 0.87, release: 0.45, curve: 'sqrt' },
                { parameter: 'depth', feature: 'bass', outputRange: [0.06, 0.48], attack: 0.16, release: 0.39, curve: 'linear' },
                { parameter: 'speed', feature: 'treble', outputRange: [-0.57, 0.42], attack: 0.5, release: 1.1, curve: 'linear' },
                { parameter: 'twist', feature: 'bass', outputRange: [0.11, 1.1], attack: 0.2, release: 0.42, curve: 'linear' },
            ],
        },
        { id: 'silk', pluginId: 'ThreadRenderer' },
        {
            id: 'motes', pluginId: 'ParticleEmitter:region',
            parameters: {
                emissionRadius: 520, radius: 0.86, radiusJitter: 0.55, rate: 68, lifetime: 5,
                speed: 12, spread: 360, colorR: 0.46, colorG: 0.67, colorB: 1,
            },
            bindings: [],
        },
        {
            id: 'orbit', pluginId: 'ParticleForceField:vortex',
            parameters: { radius: 660, strength: spin * 18, inwardStrength: 6 }, bindings: [],
        },
        {
            id: 'drift', pluginId: 'ParticleSimulator',
            parameters: { particleCount: 350, drag: 0.37, collisionIterations: 1 }, bindings: [],
        },
        {
            id: 'dust', pluginId: 'ParticleRenderer:points',
            parameters: { wakeScale: 0.08 },
            bindings: [{
                feature: 'trebleExcite', parameter: 'brightness', outputRange: [0.19, 0.74],
                attack: 0.05, release: 0.45, curve: 'sqrt',
            }],
        },
        {
            id: 'air', pluginId: 'LayerMixer:add',
            parameters: { sourceWeight: 1, overlayWeight: 0.28 }, bindings: [],
        },
        {
            id: 'transport',
            pluginId: passage === 'opening' ? 'SceneHistoryWarp:rotate' : 'SceneHistoryWarp:spiral',
            parameters: { rotation: spin * 0.18, strength: -spin * 0.32 }, bindings: [],
        },
        {
            id: 'memory', pluginId: 'SceneStateCombine:deposit',
            parameters: { historyWeight: passage === 'opening' ? 0.003 : 0.14, inject: 1.25, sourceWeight: 0.93 },
            bindings: [],
        },
    ], [
        link('strikes', 'attacks', 'fold', 'pulses'),
        link('fold', 'path', 'silk', 'path'),
        link('motes', 'emitters', 'drift', 'emitters'),
        link('orbit', 'forces', 'drift', 'forces'),
        link('drift', 'state', 'dust', 'state'),
        link('dust', 'color', 'air', 'overlay'),
        link('silk', 'color', 'air', 'source'),
        ...trails('air'),
    ], 0.45);
}

export function tidelands(entropy: string, passage: Passage = 'opening'): AuthoredScene {
    return composition(entropy, [
        { id: 'strikes', pluginId: 'OnsetTrain' },
        { id: 'dunes', pluginId: 'SpectralRelief' },
        {
            id: 'tremor', pluginId: 'AudioImpulseField:centre-shockwave',
            bindings: [{
                feature: 'onset', parameter: 'onset', mode: 'impulse', role: 'burst',
                outputRange: [0, 0.39], attack: 0.03, release: 0.46, curve: 'sqrt',
            }],
        },
        {
            id: 'sun', pluginId: 'Eclipse',
            // Move into totality. The leading edge of a strike lights the corona.
            bindings: passage === 'opening' ? undefined : [
                { parameter: 'arc', feature: 'lowMid', outputRange: [0.93, 1.94], attack: 1.5, release: 1.82, curve: 'sqrt' },
                { parameter: 'radius', feature: 'bass', outputRange: [0.13, 0.189], attack: 1, release: 1.28, curve: 'linear' },
                { parameter: 'aura', feature: 'transient', outputRange: [0.49, 1.44], attack: 0.06, release: 0.69, curve: 'linear' },
            ],
        },
        { id: 'shore', pluginId: 'Horizon' },
        { id: 'transport', pluginId: 'SceneHistoryWarp:zoom', parameters: { strength: 0.055 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:flow',
            parameters: { historyWeight: 0.006, inject: 0.78, sourceWeight: 1 }, bindings: [],
        },
    ], [
        link('strikes', 'attacks', 'dunes', 'pulses'),
        link('dunes', 'depth', 'shore', 'relief'),
        link('tremor', 'impulse', 'sun', 'field'),
        link('sun', 'color', 'shore', 'sky'),
        ...trails('shore'),
    ], 0.84);
}

export function vesper(entropy: string, passage: Passage = 'opening'): AuthoredScene {
    return composition(entropy, [
        {
            id: 'resonance', pluginId: 'AudioImpulseField:centre-shockwave',
            bindings: [{
                feature: 'onset', parameter: 'onset', mode: 'impulse', role: 'burst',
                outputRange: [0, 0.85], attack: 0.03, release: 0.66, curve: 'sqrt',
            }],
        },
        {
            id: 'glass', pluginId: 'RoseWindow',
            // Enlarge the drawing in the glass itself. Magnifying the texture
            // in the nave would turn its fine leading into blocks of pixels.
            bindings: passage === 'opening' ? undefined : [
                { parameter: 'turn', mode: 'rate', feature: 'mid', outputRange: [0.08, 0.44], attack: 0, release: 0, curve: 'linear' },
                { parameter: 'bloom', feature: 'trebleExcite', outputRange: [0.11, 0.69], attack: 0.12, release: 0.68, curve: 'linear' },
                { parameter: 'cut', feature: 'bass', outputRange: [0.16, 0.39], attack: 0.18, release: 0.45, curve: 'linear' },
                { parameter: 'radius', feature: 'lowMid', outputRange: [1.44, 2.33], attack: 1.67, release: 2.2, curve: 'sqrt' },
            ],
        },
        {
            id: 'vault', pluginId: 'Nave',
            // Retreat through the arches. A rate binding reverses velocity without
            // changing the integrated camera position on the cue.
            bindings: passage === 'opening' ? undefined : [
                { parameter: 'travel', feature: 'mid', mode: 'rate', outputRange: [-0.14, -0.85], attack: 0, release: 0, curve: 'linear' },
                { parameter: 'aperture', feature: 'lowMid', outputRange: [1.78, 2.65], attack: 1.42, release: 2.2, curve: 'sqrt' },
                { parameter: 'lantern', feature: 'trebleExcite', outputRange: [0.15, 1.37], attack: 0.05, release: 0.4, curve: 'sqrt' },
                { parameter: 'ripple', feature: 'bass', outputRange: [0.46, 1.57], attack: 0.17, release: 0.64, curve: 'linear' },
            ],
        },
        { id: 'transport', pluginId: 'SceneHistoryWarp:zoom', parameters: { strength: 0.19 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:deposit',
            parameters: { historyWeight: 0.001, inject: 1.06, sourceWeight: 1 }, bindings: [],
        },
    ], [
        link('resonance', 'impulse', 'glass', 'field'),
        link('resonance', 'impulse', 'vault', 'field'),
        link('glass', 'color', 'vault', 'source'),
        ...trails('vault'),
    ], 0.71);
}

export function verdigris(entropy: string, passage: Passage = 'opening'): AuthoredScene {
    const rng = createRng(entropy).fork('verdigris');
    const mask = rng.pick(['branch-network', 'tree-of-life-full', 'tree-canopy'])!;
    const score = composition(entropy, [
        {
            id: 'current', pluginId: 'ProceduralVectorField:domain-warp',
            parameters: { strength: 0.72 }, bindings: [],
        },
        { id: 'stone', pluginId: 'Marbling' },
        {
            id: 'gilt', pluginId: 'Inlay',
            // Pull the gold apart along the same currents that drew the stone.
            bindings: passage === 'opening' ? undefined : [
                { parameter: 'break', feature: 'mid', outputRange: [0.42, 5.9], attack: 0.63, release: 1.05, curve: 'sqrt' },
                { parameter: 'shine', feature: 'treble', outputRange: [0.16, 0.98], attack: 0.21, release: 0.18, curve: 'linear' },
                { parameter: 'rise', feature: 'bass', mode: 'rate', outputRange: [-0.09, -0.58], attack: 0, release: 0, curve: 'linear' },
            ],
        },
        {
            id: 'join', pluginId: 'LayerMixer:add',
            parameters: { sourceWeight: 0.82, overlayWeight: 0.65 }, bindings: [],
        },
        { id: 'transport', pluginId: 'SceneHistoryWarp:field', parameters: { strength: 0.11 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:flow',
            parameters: { historyWeight: 0.047, inject: 0.87, sourceWeight: 1 }, bindings: [],
        },
    ], [
        link('current', 'flow', 'stone', 'field'),
        link('current', 'flow', 'gilt', 'field'),
        link('current', 'flow', 'transport', 'field'),
        link('stone', 'color', 'join', 'source'),
        link('gilt', 'color', 'join', 'overlay'),
        ...trails('join'),
    ], 0.87);
    score.assetBindings.push({ node: 'gilt', port: 'mask', resource: assetResourceId(`mask:${mask}`) });
    return score;
}

export const COMPOSITIONS: readonly Composition[] = [
    { id: 'filament', title: 'Filament', minimumSeconds: 44, score: filament },
    { id: 'tidelands', title: 'Tidelands', minimumSeconds: 38, score: tidelands },
    { id: 'vesper', title: 'Vesper', minimumSeconds: 40, score: vesper },
    { id: 'verdigris', title: 'Verdigris', minimumSeconds: 36, score: verdigris },
];
