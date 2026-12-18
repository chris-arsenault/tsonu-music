import { createRng } from '../core/random';
import { STAGES, type Stage } from '../core/choreography';
import type { ParameterBinding } from '../core/bindings';
import { AUTHORED_SCENE_VERSION, edgeIdFor, type AuthoredScene, type AuthoredNode, type AuthoredEdge } from '../core/authored-scene';
import { layoutNodes } from '../core/graph-layout';

export type Node = Omit<AuthoredNode, 'position'>;

export function value(parameter: string, feature: string, from: number, to: number, attack = 0, release = attack): ParameterBinding {
    return { parameter, feature, outputRange: [from, to], attack, release, curve: 'linear' };
}

export function link(fromId: string, output: string, toId: string, input: string, feedback = false): AuthoredEdge {
    const from = { node: fromId, port: output };
    const to = { node: toId, port: input };
    return { id: edgeIdFor(from, to, feedback), from, to, feedback };
}

// A drawing may supply pigments to another score without dragging its
// camera, grade or feedback loop with it. Keep that casting across passages.
const materials: Record<Stage, readonly [string, string]> = {
    filament: ['RoseWindow', 'OilPlate'],
    tidelands: ['Marbling', 'OilPlate'],
    vesper: ['Eclipse', 'Marbling'],
    verdigris: ['Eclipse', 'RoseWindow'],
    orrery: ['OilPlate', 'Marbling'],
    bloom: ['RoseWindow', 'Eclipse'],
    sideband: ['Marbling', 'Eclipse'],
    moth: ['RoseWindow', 'OilPlate'],
};

export function composition(stage: Stage, entropy: string, nodes: Node[], edges: AuthoredEdge[], exposure: number): AuthoredScene {
    // The camera and both independent plates are editable parts of the graph.
    // Feed the combined image into the original authored transport and memory.
    const source = edges.find(edge => edge.to.node === 'memory' && edge.to.port === 'source')!;
    const { hue, curl, distance, lace } = STAGES[stage];
    const fields = {
        filament: ['shock', 'impulse'], tidelands: ['tremor', 'impulse'], vesper: ['resonance', 'impulse'],
        verdigris: ['current', 'flow'], orrery: ['ripple', 'impulse'], bloom: ['current', 'flow'],
        sideband: ['current', 'flow'], moth: ['breath', 'flow'],
    };
    const [field, port] = fields[stage];
    const material = createRng(entropy).fork('material').pick(materials[stage])!;
    if (stage === 'filament') nodes.push({ id: 'shock', pluginId: 'AudioImpulseField:centre-shockwave' });
    nodes.push(
        { id: 'material', pluginId: material },
        { id: 'horizon', pluginId: 'Meridian', parameters: { hue, curl }, bindings: [value('glow', 'swell', 0, 1)] },
        { id: 'companion', pluginId: 'Guilloche', parameters: { hue: hue + 0.39, bearing: distance, lace },
            bindings: [value('attack', 'strike', 0, 1)] },
        { id: 'lens', pluginId: 'StageLens', parameters: { hue }, bindings: [value('pulse', 'thump', 0, 1)] },
    );
    edges = [
        ...edges.filter(edge => edge !== source),
        link(field, port, 'material', 'field'),
        link('material', 'color', 'lens', 'material'),
        link(field, port, 'horizon', 'field'),
        link(field, port, 'companion', 'field'),
        link(source.from.node, source.from.port, 'lens', 'source'),
        link('horizon', 'color', 'lens', 'sky'),
        link('companion', 'color', 'lens', 'satellite'),
        link('lens', 'color', 'memory', 'source'),
    ];
    if (stage === 'orrery') edges.push(link('horizon', 'color', 'crown', 'reflection'));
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

export function trails(source: string): AuthoredEdge[] {
    return [
        link(source, 'color', 'memory', 'source'),
        link('memory', 'color', 'transport', 'source', true),
        link('transport', 'color', 'memory', 'history'),
    ];
}
