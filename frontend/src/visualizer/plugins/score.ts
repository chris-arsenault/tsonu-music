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

export function composition(entropy: string, nodes: Node[], edges: AuthoredEdge[], exposure: number): AuthoredScene {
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
