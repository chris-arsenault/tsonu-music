import type { AuthoredScene } from './authored-scene';
import { ease, STAGES, type Stage } from './choreography';
import { morphology, type Cue, type Cycles, type Morph } from './conductor';
import type { Shift } from './sections';

export const roles = ['colour', 'field', 'material', 'sky', 'camera', 'subject', 'companion', 'trails'] as const;
export type Role = typeof roles[number];
export interface Score {
    piece: string;
    document: AuthoredScene;
    /** Empty for the initial graph. A new prefix protects the identity of each arriving instrument. */
    prefix: string;
}

interface Part {
    from: Score;
    to?: Score;
    progress: number;
    seconds: number;
    reason?: Cue['reason'];
}

export interface Migration {
    namespace: string;
    target: Score;
    parts: Record<Role, Part>;
    elapsed: number;
    reason: Cue['reason'];
    redirected: boolean;
}

function ensemble<T>(make: (role: Role) => T) {
    return Object.fromEntries(roles.map(role => [role, make(role)])) as Record<Role, T>;
}

export function settledScore(target: Score, namespace = target.document.entropy): Migration {
    return {
        namespace, target, elapsed: 0, reason: '', redirected: false,
        parts: ensemble(() => ({ from: target, progress: 0, seconds: 0 })),
    };
}

export function travelling(state: Migration) {
    return roles.some(role => state.parts[role].from !== state.target);
}

export function redirect(state: Migration, target: Score, reason: Cue['reason']): Migration {
    // Preserve the parts already sounding, including both ends of any active
    // exchange. A third destination can take free slots immediately.
    return { ...state, target, reason, elapsed: 0, redirected: travelling(state) };
}

const order: Record<Cue['reason'], readonly Role[]> = {
    Harmony: ['colour', 'sky', 'material', 'companion', 'field', 'camera', 'subject', 'trails'],
    Texture: ['material', 'colour', 'field', 'camera', 'subject', 'sky', 'trails', 'companion'],
    Rhythm: ['field', 'camera', 'companion', 'material', 'subject', 'trails', 'colour', 'sky'],
    'Long passage': roles,
    '': roles,
};
const duration: Record<Role, number> = {
    colour: 9, field: 7, material: 10, sky: 14, camera: 16, subject: 12, companion: 9, trails: 7,
};

/** A cue starts a phrase. Each part can take its own time. Sustained spectral
 * changes bring related roles in early and speed them while they are playing. */
export function advanceMigration(state: Migration, dt: number, shift?: Shift): Migration {
    if (dt <= 0 || !travelling(state)) return state;
    const elapsed = state.elapsed + dt;
    const beat = state.reason === 'Rhythm' ? 3.1 : state.reason === 'Long passage' ? 5 : 4;
    const parts = ensemble(role => {
        const part = state.parts[role];
        if (part.from === state.target) return part;
        const drive = role === 'colour' || role === 'sky' || role === 'companion' ? shift?.harmony
            : role === 'field' || role === 'camera' || role === 'trails' ? shift?.rhythm : shift?.texture;
        const emphasis = Math.min(1, drive ?? 0);
        if (!part.to) {
            if (elapsed + emphasis * 3 < order[state.reason].indexOf(role) * beat) return part;
            return { ...part, to: state.target, seconds: duration[role], reason: state.reason };
        }
        const progress = part.progress + dt * (1 + 0.58 * emphasis) / part.seconds;
        if (progress >= 1) return { from: part.to, progress: 0, seconds: 0 };
        return { ...part, progress };
    });
    return { ...state, parts, elapsed };
}

export function migrationReadout(state: Migration) {
    const active = roles.filter(role => state.parts[role].to);
    return {
        destination: state.target.piece,
        redirected: state.redirected,
        subject: state.parts.subject.from.piece,
        active,
        progress: roles.reduce((total, role) => {
            const part = state.parts[role];
            return total + (part.from === state.target ? 1 : part.to === state.target ? part.progress : 0);
        }, 0) / roles.length,
    };
}

export function trailScore(part: Part) {
    return part.to && part.progress >= 0.5 ? part.to : part.from;
}

// Compile at wiring changes only. The lens, atmosphere and secondary
// figure keep a single instance even as the drawing behind them changes.
export function needsRewire(a: Migration, b: Migration) {
    if (trailScore(a.parts.trails) !== trailScore(b.parts.trails)) return true;
    return (['subject', 'field', 'material', 'sky'] as const).some(role =>
        a.parts[role].from !== b.parts[role].from || a.parts[role].to !== b.parts[role].to);
}

function between(a: number, b: number, weight: number) {
    return a + (b - a) * weight;
}

function hueBetween(a: number, b: number, weight: number) {
    const arc = b - a;
    return a + (arc - Math.round(arc)) * weight;
}

export function exposure(state: Migration) {
    const { from, to, progress } = state.parts.subject;
    const read = (score: Score) => score.document.kernel?.grade?.parameters?.exposure ?? 1;
    return to ? between(read(from), read(to), ease(progress)) : read(from);
}

export interface Instrument {
    score: Score;
    local: string;
}

/** Evaluate every donor against the same playback phases. A mixed score keeps
 * its original node names for choreography even when both graphs use "fold". */
export function migrationMorph(state: Migration, instruments: Map<string, Instrument>, cycles: Cycles): Morph {
    const directions = new Map<Score, Morph>();
    function movement(score: Score) {
        let move = directions.get(score);
        if (!move) {
            move = morphology(score.piece, cycles);
            directions.set(score, move);
        }
        return move;
    }
    const { parts } = state;
    function interpolate(part: Part, local: string, p: Record<string, number>) {
        const target = part.to ? { ...p } : undefined;
        movement(part.from)(local, p);
        if (!part.to || !target) return;
        movement(part.to)(local, target);
        const weight = ease(part.progress);
        for (const key of Object.keys(target)) {
            p[key] = (key === 'hue' ? hueBetween : between)(p[key], target[key], weight);
        }
    }
    // Shift the live pigment wheel, retaining its accent and dye modulation.
    // A drawing without a swatch strip lends its authored atmospheric hue.
    function pigment(score: Score) {
        const ink = score.document.nodes.find(node => node.id === 'ink')?.parameters?.hue;
        return ink === undefined ? STAGES[score.piece as Stage].hue : ink / 360;
    }
    const startHue = pigment(parts.colour.from);
    const hue = parts.colour.to
        ? hueBetween(startHue, pigment(parts.colour.to), ease(parts.colour.progress)) : startHue;
    const colour: Record<string, number> = {};
    interpolate(parts.colour, 'horizon', colour);
    return (id, p) => {
        if (id.startsWith('exchange-')) {
            const part = parts[id.slice('exchange-'.length) as Role];
            p.amount = ease(part.progress);
            if (id !== 'exchange-field') {
                p.contour = part.reason === 'Harmony' ? 1 : part.reason === 'Rhythm' ? 2 : part.reason === 'Texture' ? 3 : 0;
            }
            return;
        }
        if (id === 'horizon' || id === 'lens' || id === 'companion') {
            interpolate(id === 'lens' ? parts.camera : id === 'horizon' ? parts.sky : parts.companion, id, p);
            p.hue = colour.hue + (id === 'companion' ? 0.39 : 0);
            return;
        }
        const owner = instruments.get(id);
        if (!owner) return;
        movement(owner.score)(owner.local, p);
        if (owner.local === 'ink') p.hue += 360 * (hue - pigment(owner.score));
        if (owner.local === 'pigment') p.hue += hue - pigment(owner.score);
        if (id === 'memory' && parts.trails.to) {
            // Both operators display the same fresh drawing at midpoint.
            // History keeps accumulating in the same ping-pong targets.
            p.handoff = 1 - ease(Math.abs(2 * parts.trails.progress - 1));
            const weight = (score: Score) =>
                score.document.nodes.find(node => node.id === 'memory')!.parameters!.sourceWeight;
            p.sourceWeight = between(weight(parts.trails.from), weight(parts.trails.to), ease(parts.trails.progress));
        }
        if (owner.local === 'transport' && parts.trails.to) {
            const scale = ease(Math.abs(2 * parts.trails.progress - 1));
            p.strength *= scale;
            p.rotation *= scale;
        }
    };
}
