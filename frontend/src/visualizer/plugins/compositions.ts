import type { AuthoredScene } from '../core/authored-scene';
import { bloom, bloomAxes, orrery, orreryAxes, sideband, sidebandAxes } from './studies';
import { composition, link, trails, value } from './score';
import type { Composition, Passage } from '../core/programme';
import { assetResourceId } from '../core/wiring';
import { arrange, type Variation } from '../core/variation';
import { createRng } from '../core/random';

export function filament(entropy: string, passage: Passage = 'opening'): AuthoredScene {
    const spin = createRng(entropy).fork('filament').chance(0.5) ? 1 : -1;
    return composition('filament', entropy, [
        { id: 'strikes', pluginId: 'OnsetTrain' },
        {
            id: 'fold', pluginId: 'RibbonPath',
            // Unroll the bundle into a wide fan and turn against the flow of the dust.
            bindings: [
                value('width', 'thump', 0.21, passage === 'opening' ? 0.6 : 0.81),
                value('depth', 'strike', 0.12, 0.49),
                value('speed', 'strike', 0.26, passage === 'opening' ? 2.25 : -2.5),
                value('twist', 'thump', 0.21, 1.8),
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
            pluginId: 'SceneHistoryWarp:spiral',
            parameters: { strength: spin * (passage === 'opening' ? 0.12 : -0.32) }, bindings: [],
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
    return composition('tidelands', entropy, [
        { id: 'strikes', pluginId: 'OnsetTrain' },
        {
            id: 'dunes', pluginId: 'SpectralRelief',
            bindings: [value('speed', 'strike', 4, 19), value('height', 'thump', 0.13, 0.4)],
        },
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
            bindings: [
                passage === 'opening'
                    ? value('arc', 'mid', 1.08, 0.66, 1.2, 1.75)
                    : value('arc', 'lowMid', 0.93, 1.94, 1.5, 1.82),
                value('radius', 'thump', 0.126, passage === 'opening' ? 0.19 : 0.224),
                value('aura', 'strike', 0.36, 1.65),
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
    return composition('vesper', entropy, [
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
            bindings: [
                passage === 'opening'
                    ? { ...value('turn', 'strike', 0.16, 1.8), mode: 'rate' }
                    : { ...value('turn', 'mid', 0.22, 0.92), mode: 'rate' },
                value('bloom', 'trebleExcite', 0.21, 1.07, 0.03, 0.15),
                value('cut', 'strike', 0.19, 0.4),
                passage === 'opening'
                    ? value('radius', 'thump', 0.94, 1.23)
                    : value('radius', 'swell', 1.44, 2.53),
            ],
        },
        {
            id: 'vault', pluginId: 'Nave',
            // Retreat through the arches. A rate binding reverses velocity without
            // changing the integrated camera position on the cue.
            bindings: passage === 'opening' ? undefined : [
                { ...value('travel', 'mid', -0.24, -1.32), mode: 'rate' },
                value('aperture', 'strike', 1.74, 2.65),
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
    const score = composition('verdigris', entropy, [
        {
            id: 'current', pluginId: 'ProceduralVectorField:domain-warp',
            parameters: { strength: 0.72 }, bindings: [],
        },
        {
            id: 'stone', pluginId: 'Marbling',
            bindings: [
                { ...value('flow', 'strike', 0.14, 1.42), mode: 'rate' },
                value('fold', 'thump', 0.43, 0.61),
                value('leaf', 'strike', 0.29, 1.46),
            ],
        },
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

const mothAxes = {
    wings: ['inkblot-symmetric', 'inkblot-tall', 'inkblot-scattered'],
    veins: ['branch-network', 'root-network', 'elvish-interlace'],
    scales: ['cellular', 'value-noise', 'stripes'],
    current: ['lattice', 'spiral', 'domain-warp'],
    fold: ['horizontal', 'four-way', 'kaleidoscope'],
    silk: ['ultraviolet', 'blue-morpho', 'citron'],
} as const;

const silk = {
    ultraviolet: { hue: 0.235, edge: 'sobel' },
    'blue-morpho': { hue: 0.41, edge: 'gradient-colour' },
    citron: { hue: 0.725, edge: 'luminous' },
};

/** An arrangement of existing catalogue plugins. The order of the two masks matters:
 * cut rings into veins first, then cut the whole illuminated surface into wings. */
export function moth(entropy: string, passage: Passage = 'opening', pins?: Variation): AuthoredScene {
    const choices = arrange(mothAxes, entropy, pins);
    const { hue, edge } = silk[choices.silk];
    const striped = choices.scales === 'stripes';
    const opening = passage === 'opening';
    const score = composition('moth', entropy, [
        {
            id: 'breath', pluginId: `ProceduralVectorField:${choices.current}`,
            parameters: { strength: 0.5, scale: 1.27 },
            bindings: [
                value('strength', 'thump', 0.26, 0.98),
                { parameter: 'scale', feature: 'unfold', outputRange: [1.06, 1.51], attack: 0, release: 0, curve: 'linear' },
            ],
        },
        {
            id: 'scales', pluginId: `ProceduralTextureSource:${choices.scales}`,
            parameters: { scale: striped ? 4.75 : 6.3, contrast: striped ? 0.69 : 0.61 }, bindings: [],
        },
        {
            id: 'waves', pluginId: 'ProceduralTextureSource:rings',
            parameters: { scale: 3.79, contrast: 0.11 }, bindings: [],
        },
        { id: 'veins', pluginId: 'MaskRouter:apply', bindings: [] },
        {
            id: 'tissue', pluginId: 'LayerMixer:add',
            parameters: { sourceWeight: 0.41, overlayWeight: 0.52 },
            bindings: [
                { parameter: 'overlayWeight', feature: 'trebleExcite', outputRange: [0.36, 0.69], attack: 0.044, release: 0.24, curve: 'sqrt' },
            ],
        },
        { id: 'wings', pluginId: 'MaskRouter:apply', bindings: [] },
        {
            // A faint impression outside the stencil becomes the main image.
            // It also leaves material to draw while the masks are loading.
            id: 'reveal', pluginId: 'LayerMixer:add',
            parameters: { sourceWeight: 0.87, overlayWeight: 0.062 },
            bindings: opening ? [] : [
                { parameter: 'sourceWeight', feature: 'lowMid', outputRange: [0.59, 0.32], attack: 1.3, release: 1.3, curve: 'linear' },
                { parameter: 'overlayWeight', feature: 'lowMid', outputRange: [0.56, 0.79], attack: 1.3, release: 1.3, curve: 'linear' },
            ],
        },
        {
            id: 'fold', pluginId: 'DomainWarpTransform:vector',
            bindings: [{
                parameter: 'amount', feature: 'unfold', outputRange: [0.93, 0.46],
                attack: 0, release: 0, curve: 'linear',
            }],
        },
        {
            id: 'mirror', pluginId: `SymmetryTransform:${choices.fold}`, parameters: { sectors: 6 },
            bindings: choices.fold === 'kaleidoscope' ? [{
                parameter: 'spin', mode: 'rate', feature: 'strike', outputRange: [0.08, 1.14],
                attack: 0, release: 0, curve: 'linear',
            }] : [],
        },
        {
            id: 'pigment', pluginId: 'ProceduralPalette', seed: 0.18,
            parameters: { hue, depth: 1, spread: -0.39 },
            bindings: [
                value('hue', 'accent', hue - 0.24, hue + 0.24),
                value('spread', 'unfold', -0.39, opening ? -0.32 : -0.57),
            ],
        },
        { id: 'dye', pluginId: 'PaletteMapper', parameters: { strength: 0.985 }, bindings: [] },
        { id: 'outline', pluginId: `EdgeContourTransform:${edge}`, parameters: { strength: 0.24 }, bindings: [] },
        {
            id: 'relief', pluginId: 'LayerMixer:add',
            parameters: { sourceWeight: 0.79, overlayWeight: 0.27 },
            bindings: [
                value('overlayWeight', 'strike', 0.17, 0.87),
            ],
        },
        { id: 'transport', pluginId: 'SceneHistoryWarp:zoom', parameters: { strength: 0.17 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:deposit',
            parameters: { historyWeight: 0.003, inject: 1.14, sourceWeight: 1.04 }, bindings: [],
        },
    ], [
        link('breath', 'flow', 'scales', 'field'),
        link('waves', 'color', 'veins', 'source'),
        link('scales', 'color', 'tissue', 'source'),
        link('veins', 'color', 'tissue', 'overlay'),
        link('tissue', 'color', 'wings', 'source'),
        link('wings', 'color', 'reveal', 'source'),
        link('tissue', 'color', 'reveal', 'overlay'),
        link('reveal', 'color', 'fold', 'source'),
        link('breath', 'flow', 'fold', 'field'),
        link('fold', 'color', 'mirror', 'source'),
        link('mirror', 'color', 'dye', 'source'),
        link('pigment', 'palette', 'dye', 'palette'),
        link('mirror', 'color', 'outline', 'source'),
        link('dye', 'color', 'relief', 'source'),
        link('outline', 'color', 'relief', 'overlay'),
        ...trails('relief'),
    ], 0.5);
    score.assetBindings.push(
        { node: 'wings', port: 'mask', resource: assetResourceId(`mask:${choices.wings}`) },
        { node: 'veins', port: 'mask', resource: assetResourceId(`mask:${choices.veins}`) },
    );
    return score;
}

export const COMPOSITIONS: readonly Composition[] = [
    { id: 'filament', title: 'Filament', minimumSeconds: 66, score: filament },
    { id: 'tidelands', title: 'Tidelands', minimumSeconds: 64, score: tidelands },
    { id: 'vesper', title: 'Vesper', minimumSeconds: 72, score: vesper },
    { id: 'verdigris', title: 'Verdigris', minimumSeconds: 58, score: verdigris },
    { id: 'orrery', title: 'Orrery', minimumSeconds: 68, score: orrery, axes: orreryAxes },
    { id: 'bloom', title: 'Acid Bloom', minimumSeconds: 60, score: bloom, axes: bloomAxes },
    { id: 'sideband', title: 'Sideband', minimumSeconds: 50, score: sideband, axes: sidebandAxes },
    { id: 'moth', title: 'Moth', minimumSeconds: 56, score: moth, axes: mothAxes },
];
