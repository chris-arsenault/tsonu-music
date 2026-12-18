import { edgeIdFor, type AuthoredEdge, type AuthoredNode, type AuthoredScene } from './authored-scene';
import type { Stage } from './choreography';
import { layoutNodes } from './graph-layout';
import { trailScore, type Instrument, type Migration, type Score } from './migration';
import { instanceSeed } from './random';

type Socket = AuthoredEdge['from'];
type PortRole = 'field' | 'material' | 'subject' | 'sky';

// Each socket is chosen for the way its image is used by the surrounding
// drawing. A city can be the sky reflected in chrome, an oil plate can move
// behind the dunes, and the cathedral can refract either through its nave.
// Upstream of these cuts, the drawings need only their own assets and the
// shared motion field. No socket depends on the lens or on image history.
const scenery: Record<Stage, [string, string]> = {
    orrery: ['crown', 'sky'],
    tidelands: ['shore', 'sky'],
    vesper: ['vault', 'source'],
    bloom: ['flower', 'water'],
    verdigris: ['join', 'source'],
    moth: ['tissue', 'overlay'],
    filament: ['air', 'overlay'],
    sideband: ['live', 'source'],
};

// These marked inputs, not a search for arbitrary matching types, define what
// another score may supply. Each donor brings its upstream dependencies.
function outlet(score: Score, role: PortRole): Socket {
    const [node, port] = role === 'sky' ? scenery[score.piece as Stage]
        : role === 'field' ? ['horizon', 'field']
        : ['lens', role === 'subject' ? 'source' : 'material'];
    const edge = score.document.edges.find(e => e.to.node === node && e.to.port === port);
    if (!edge) throw new Error(`${score.piece} has no ${role} at ${node}.${port}`);
    return edge.from;
}

const shared = new Set(['memory', 'lens', 'horizon', 'companion']);

export function migrationGraph(state: Migration) {
    const nodes: AuthoredNode[] = [];
    const edges: AuthoredEdge[] = [];
    const assetBindings: AuthoredScene['assetBindings'] = [];
    const instruments = new Map<string, Instrument>();
    const ports = new Map<PortRole, Socket>();

    function connect(from: Socket, node: string, port: string, feedback = false) {
        const to = { node, port };
        edges.push({ from, to, feedback, id: edgeIdFor(from, to, feedback) });
    }

    function collect(score: Score, local: string): string {
        const id = shared.has(local) ? local : score.prefix + local;
        if (instruments.has(id)) return id;
        const doc = score.document;
        const original = doc.nodes.find(node => node.id === local)!;
        const seed = original.seed ?? instanceSeed(shared.has(local) ? state.namespace : doc.entropy, local);
        instruments.set(id, { score, local });
        nodes.push({ ...original, id, seed });
        for (const asset of doc.assetBindings) {
            if (asset.node === local) assetBindings.push({ ...asset, node: id });
        }
        const field = outlet(score, 'field');
        const [backdrop, port] = scenery[score.piece as Stage];
        for (const { from, to, feedback } of doc.edges) {
            if (to.node !== local) continue;
            let input: Socket;
            if (local === 'lens' && to.port === 'source') input = exchange('subject');
            else if (local === 'lens' && to.port === 'material') input = exchange('material');
            else if (local === backdrop && to.port === port) input = exchange('sky');
            else if (from.node === field.node && from.port === field.port) input = exchange('field');
            else input = { node: collect(score, from.node), port: from.port };
            connect(input, id, to.port, feedback);
        }
        return id;
    }

    function exchange(role: PortRole): Socket {
        const cached = ports.get(role);
        if (cached) return cached;
        const take = (score: Score) => {
            const socket = outlet(score, role);
            return { node: collect(score, socket.node), port: socket.port };
        };
        const { from, to } = state.parts[role];
        let output = take(from);
        if (to) {
            const id = 'exchange-' + role;
            nodes.push({
                id, pluginId: role === 'field' ? 'FieldExchange' : 'ImageExchange',
                parameters: { amount: 0 }, bindings: [], position: { x: 0, y: 0 },
            });
            connect(output, id, 'departing');
            connect(take(to), id, 'arriving');
            if (role !== 'field') connect(exchange('field'), id, 'field');
            output = { node: id, port: role === 'field' ? 'flow' : 'color' };
        }
        ports.set(role, output);
        return output;
    }

    // Only this root may pull in a historical edge. The state resource keeps
    // its namespace even as the spatial transport and its dependencies change.
    const root = trailScore(state.parts.trails);
    collect(root, 'memory');
    const positions = layoutNodes(nodes, edges.map(e => ({
        from: e.from.node, to: e.to.node, feedback: e.feedback,
    })), { rowHeight: 320 });
    const document: AuthoredScene = {
        ...root.document, entropy: state.namespace, edges, assetBindings,
        nodes: nodes.map(node => ({ ...node, position: positions[node.id] })),
    };
    return { document, instruments };
}
