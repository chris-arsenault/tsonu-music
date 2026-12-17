/**
 * Target allocation planning.
 *
 * Turns a compiled graph plus a render size into the set of framebuffers to allocate and which slot a
 * ping-pong resource reads from and writes to this frame. Pure, so the ping-pong alternation and the
 * quality scaling are testable without a GL context.
 */

import type { CompiledGraph, CompiledNode } from './graph';
import { isValuePortType, type PortType } from './plugin';
import type { ResourceId } from './passes';

export interface TargetPlanEntry {
    /** Device pool key. A ping-pong resource contributes two. */
    key: string;
    resource: ResourceId;
    width: number;
    height: number;
    /** Slot 0 or 1 for a ping-pong resource; undefined for a single-buffered one. */
    slot?: 0 | 1;
}

export interface RenderPlan {
    width: number;
    height: number;
    targets: TargetPlanEntry[];
    /** Resource to the key it is written to this frame. */
    writeKeys: Record<ResourceId, string>;
    /** Resource to the key holding the previous frame, for declared feedback reads. */
    readKeys: Record<ResourceId, string>;
    /** Allocated size per resource, since not every resource is the render size. */
    sizes: Record<ResourceId, { width: number; height: number }>;
    presentKey: string | undefined;
}

/** Smallest useful render dimension. Below this, feedback and blur read as mush. */
const MINIMUM_DIMENSION = 16;

function clampScale(value: number): number {
    return value <= 0 ? 0 : value > 1 ? 1 : value;
}

export function targetKey(resource: ResourceId, slot?: 0 | 1): string {
    return slot === undefined ? resource : `${resource}#${slot}`;
}

/**
 * Plans this frame's targets.
 *
 * `frameParity` alternates which slot a ping-pong resource writes. A feedback consumer reads the other
 * slot, so it sees the previous frame rather than the one being written — which is what stops a
 * feedback loop from sampling its own partial output.
 */
/**
 * Per-port-type size multipliers and pixel budgets.
 *
 * A resource is not always the render size. A vector field consumed by advection needs no pixel detail,
 * and a particle buffer is one texel per particle rather than one per screen pixel — sizing it to the
 * viewport would silently change the particle count with the window.
 */
export const RESOURCE_SIZING: Partial<Record<PortType, { scale?: number; fixed?: number }>> = {
    'vector-field': { scale: 0.5 },
    'collision-field': { scale: 0.5 },
    'reaction-diffusion-state': { scale: 0.5 },
    'wave-field-state': { scale: 0.5 },
    'motion-field': { scale: 0.5 },
    'distance-field': { scale: 0.5 },
    // One texel per particle. Sixty-four squared is four thousand of them, which is the count at which
    // particles can be large enough to read as bodies and still have room not to overlap: at sixteen
    // thousand, contact-sized discs cover seventy-eight percent of the frame, past the density at
    // which discs can be packed at all without crystallising.
    'particle-buffer': { fixed: 64 },
    // A palette is a strip of swatches, not an image.
    palette: { fixed: 64 },
};

/**
 * Sizes for individual ports whose needs differ from their type's.
 *
 * The particle simulator's spatial bins are a particle buffer by type — they hold a position and a
 * velocity per texel — but they are indexed by *location* rather than by particle, so the grid has to
 * be fine enough that one cell is one contact diameter while the state buffer stays sized to the
 * particle count. Keyed by port name, checked before the type.
 */
export const PORT_SIZING: Record<string, { scale?: number; fixed?: number }> = {
    bins: { fixed: 128 },
};

/**
 * Extends a graph with the resources of plugins that have left it but are still rendering.
 *
 * A retiring plugin draws into the resources it already owned, so the plan has to cover them. Its
 * ping-pong slots have to come too: a departing feedback plugin planned with one buffer samples the
 * texture it is writing, which the driver rejects outright. The draw is dropped and the branch
 * renders nothing for the whole of its retirement — which, with mutation running every ten to
 * eighteen seconds, is most of the time.
 */
export function withRetiringNodes(
    graph: CompiledGraph,
    retiring: readonly CompiledNode[],
): CompiledGraph {
    if (retiring.length === 0) {
        return graph;
    }

    return {
        ...graph,
        order: [...graph.order, ...retiring],
        resources: [
            ...graph.resources,
            ...retiring.flatMap((node) => node.definition.outputs.map((port) => ({
                id: node.outputs[port.name],
                type: port.type,
                producedBy: node.instanceId,
                port: port.name,
            }))),
        ],
        // Whatever a retiring node reads as a previous frame needs two slots, exactly as it did while
        // the node was still part of the graph.
        pingPong: [
            ...new Set([
                ...graph.pingPong,
                ...retiring.flatMap((node) => Object.values(node.previous)),
            ]),
        ],
    };
}

/** A colour intermediate lives from its producer through its last reader.
 * A draw may never write into its own input, so reuse only on a strictly
 * later node. Colour outputs with no graph readers may still be layers.
 * History, presentation and the inspector all outlive the graph traversal. */
function transientColors(
    graph: CompiledGraph,
    lastRead: ReadonlyMap<ResourceId, number>,
    retained: ReadonlySet<ResourceId | undefined>,
): Map<ResourceId, ResourceId> {
    const aliases = new Map<ResourceId, ResourceId>();
    const pool: { key: ResourceId; through: number }[] = [];
    graph.order.forEach((node, index) => {
        for (const port of node.definition.outputs) {
            if (port.type !== 'color-texture' || PORT_SIZING[port.name]) continue;
            const id = node.outputs[port.name];
            const through = lastRead.get(id);
            if (through === undefined || through <= index || retained.has(id)) continue;
            const free = pool.find(slot => slot.through < index);
            if (free) {
                aliases.set(id, free.key);
                free.through = through;
            } else {
                pool.push({ key: id, through });
            }
        }
    });
    return aliases;
}

export function planTargets(
    graph: CompiledGraph,
    renderWidth: number,
    renderHeight: number,
    qualityScale: number,
    frameParity: number,
    /** Simulation-resolution multiplier from the quality ladder, applied to field and buffer resources. */
    simulationScale = 1,
    inspectResource?: ResourceId,
    layerColors: readonly (ResourceId | undefined)[] = [],
): RenderPlan {
    const scale = clampScale(qualityScale);
    const width = Math.max(MINIMUM_DIMENSION, Math.round(renderWidth * scale));
    const height = Math.max(MINIMUM_DIMENSION, Math.round(renderHeight * scale));

    const pingPong = new Set(graph.pingPong);
    // The catalogue publishes a second, independent pass for a transform's motion.
    // A purely visual chain only needs those fields when a downstream node (or
    // the Lab inspector) actually reads them. Feedback readers have two slots.
    const lastRead = new Map<ResourceId, number>();
    graph.order.forEach((node, i) => {
        for (const input of Object.values(node.inputs)) lastRead.set(input, i);
    });
    const retained = new Set([...graph.pingPong, graph.present, inspectResource, ...layerColors]);
    const aliases = transientColors(graph, lastRead, retained);
    const targets: TargetPlanEntry[] = [];
    const writeKeys: Record<ResourceId, string> = {};
    const readKeys: Record<ResourceId, string> = {};
    const sizes: Record<ResourceId, { width: number; height: number }> = {};

    const writeSlot: 0 | 1 = frameParity % 2 === 0 ? 0 : 1;
    const readSlot: 0 | 1 = writeSlot === 0 ? 1 : 0;

    for (const resource of graph.resources) {
        if (isValuePortType(resource.type)) {
            continue;
        }
        if (resource.type === 'vector-field' && resource.port === 'motion'
            && !retained.has(resource.id) && !lastRead.has(resource.id)) continue;

        // Sized by what the resource is for, so a field or particle buffer is not needlessly allocated at
        // full viewport resolution — and so the size is stable across frames rather than recomputed per
        // pass, which is what previously caused a delete-and-recreate every frame.
        const portName = resource.id.slice(resource.id.lastIndexOf('.') + 1);
        const sizing = PORT_SIZING[portName] ?? RESOURCE_SIZING[resource.type];
        let resourceWidth = width;
        let resourceHeight = height;

        if (sizing?.fixed !== undefined) {
            resourceWidth = sizing.fixed;
            resourceHeight = sizing.fixed;
        } else if (sizing?.scale !== undefined) {
            const combined = sizing.scale * clampScale(simulationScale);
            resourceWidth = Math.max(MINIMUM_DIMENSION, Math.round(width * combined));
            resourceHeight = Math.max(MINIMUM_DIMENSION, Math.round(height * combined));
        }

        if (pingPong.has(resource.id)) {
            targets.push({ key: targetKey(resource.id, 0), resource: resource.id, width: resourceWidth, height: resourceHeight, slot: 0 });
            targets.push({ key: targetKey(resource.id, 1), resource: resource.id, width: resourceWidth, height: resourceHeight, slot: 1 });
            writeKeys[resource.id] = targetKey(resource.id, writeSlot);
            readKeys[resource.id] = targetKey(resource.id, readSlot);
        } else if (aliases.has(resource.id)) {
            const key = targetKey(aliases.get(resource.id)!);
            writeKeys[resource.id] = readKeys[resource.id] = key;
        } else {
            targets.push({ key: targetKey(resource.id), resource: resource.id, width: resourceWidth, height: resourceHeight });
            writeKeys[resource.id] = targetKey(resource.id);
            readKeys[resource.id] = targetKey(resource.id);
        }

        sizes[resource.id] = { width: resourceWidth, height: resourceHeight };
    }

    return {
        width,
        height,
        targets,
        writeKeys,
        readKeys,
        sizes,
        presentKey: graph.present ? writeKeys[graph.present] : undefined,
    };
}

/** Every pool key the plan uses, for releasing what a scene change left behind. */
export function liveKeys(plan: RenderPlan): Set<string> {
    return new Set(plan.targets.map((target) => target.key));
}

/** Approximate bytes the plan's targets occupy, at 8 bytes per RGBA16F pixel. */
export function estimateTargetMemory(plan: RenderPlan, bytesPerPixel = 8): number {
    return plan.targets.reduce((total, target) => total + target.width * target.height * bytesPerPixel, 0);
}
