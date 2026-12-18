import type { Cycles, Morph, Cue } from './conductor';

// Signed bank distinguishes a horizontal landscape from a freely tumbling object.
// The colour, spacing and silhouette belong to the score. Shared phase belongs
// to the performance so two scores can meet in the same moving space.
export const STAGES = {
    filament:  { hue: 0.99, bank: 0.62, distance: 0.36, curl: 0.85, lace: 0.16 },
    tidelands: { hue: 0.53, bank: 0.05, distance: 0.53, curl: 0.08, lace: 0.03 },
    vesper:    { hue: 0.10, bank: 0.18, distance: 0.08, curl: 0.93, lace: 0.64 },
    verdigris: { hue: 0.43, bank: -0.24, distance: 0.29, curl: 0.29, lace: 0.93 },
    orrery:    { hue: 0.62, bank: -0.45, distance: 0.48, curl: 0.18, lace: 0.08 },
    bloom:     { hue: 0.88, bank: -0.78, distance: 0.11, curl: 0.80, lace: 1.06 },
    sideband:  { hue: 0.81, bank: -0.04, distance: 0.62, curl: 0.02, lace: 0.12 },
    moth:      { hue: 0.73, bank: 0.36, distance: 0.18, curl: 0.67, lace: 0.92 },
};
export type Stage = keyof typeof STAGES;

const tau = 2 * Math.PI;
const wave = (turn: number) => Math.sin(tau * turn);
const crest = (turn: number) => 0.5 - 0.5 * Math.cos(tau * turn);
export function ease(progress: number) {
    const x = Math.max(0, Math.min(progress, 1));
    return x * x * (3 - 2 * x);
}

// The two graphs converge on a common moving horizon and satellite during a
// change. Outside the overlap their cameras and silhouettes are independent.
export function choreography(piece: string, cycles: Cycles, transit = 0, reason?: Cue['reason']): Morph {
    const score = STAGES[piece as Stage];
    if (!score) return () => {};
    const { shape, depth, dye, orbit, focus, tide, light } = cycles;
    const bank = score.bank;
    const own = 1 - transit;
    const lead = ease((crest(tide + score.curl * 0.4) - 0.42) / 0.58);
    const turn = wave(orbit);
    const close = crest(focus + bank);
    const hue = score.hue * own + transit * 0.61 + 0.18 * wave(dye) + 0.065 * wave(light);
    return (node, p) => {
        switch (node) {
            case 'horizon':
                p.hue = hue;
                p.tide = wave(shape);
                p.curl = score.curl * own + 0.5 * transit + 0.26 * wave(depth);
                p.roll = bank * own * turn + 0.22 * wave(tide);
                p.travel = tau * orbit;
                break;
            case 'companion':
                p.hue = hue + 0.39;
                p.orbit = tau * focus;
                p.bearing = score.distance * own * (1 - 0.83 * lead);
                p.bank = 1.02 + (1.35 - score.lace * own) * crest(depth);
                p.lace = (score.lace * own + 0.62 * transit) * (0.55 + 0.54 * wave(shape));
                p.radius = 0.09 + 0.12 * crest(light) + 0.25 * (lead * own + transit);
                break;
            case 'lens':
                p.hue = hue;
                p.pan = 0.13 * turn * (0.42 + close);
                p.lift = 0.068 * wave(focus) * (1 - Math.abs(bank) * 0.44);
                p.zoom = 1.03 + 0.46 * close + 0.18 * wave(depth) + 0.45 * transit;
                p.roll = bank * (0.86 * wave(depth) + 0.25 * turn);
                p.bend = 0.22 * wave(shape) * close;
                p.iris = -0.16 + 0.32 * crest(orbit + bank) + 0.39 * lead;
                p.film = 0.08 + 0.72 * crest(light + bank);
                p.light = (0.04 + 0.94 * lead) * own + 0.95 * transit;
                p.bearing = tau * tide;
                p.transit = transit;
                p.contour = reason === 'Harmony' ? 1 : reason === 'Rhythm' ? 2 : reason === 'Texture' ? 3 : 0;
                break;
            case 'material':
                // Each role accepts a small set of compatible materials.
                if ('viscosity' in p) {
                    p.scale *= 1 + 0.31 * turn;
                    p.viscosity *= 1 - 0.28 * wave(depth);
                } else if ('cut' in p) {
                    p.radius *= 1.6 + 0.78 * wave(tide);
                    p.cut *= 1 + 0.22 * turn;
                } else if ('arc' in p) {
                    p.arc += 0.38 * wave(light);
                    p.radius *= 1.2 + 0.34 * wave(orbit);
                } else if ('leaf' in p) {
                    p.fold += 0.16 * turn;
                    p.leaf *= 1 + 0.34 * wave(tide);
                }
                break;
            case 'transport':
                if ('strength' in p) p.strength *= 1 + 0.65 * turn;
                if ('rotation' in p) p.rotation *= 1 + 0.78 * wave(focus);
                break;
            case 'memory':
                // The declared loop gain remains the upper bound. Change the
                // persistence in seconds, never the amount injected per frame.
                p.historyWeight **= 1 + 2.6 * crest(light);
                break;
        }
    };
}
