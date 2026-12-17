import type { AuthoredScene } from '../core/authored-scene';
import type { ParameterBinding } from '../core/bindings';
import type { Passage } from '../core/programme';
import { arrange, type Variation } from '../core/variation';
import { composition, link, trails, type Node } from './score';

const pigments = {
    periwinkle: [266, 42],
    azurite: [230, 31],
    garnet: [344, 43],
    topaz: [55, 52],
    malachite: [163, 38],
} as const;

function dye(stock: keyof typeof pigments, reach: number): Node {
    const [hue, spread] = pigments[stock];
    return {
        id: 'ink', pluginId: 'Pigments', parameters: { hue, spread, chroma: 0.24 },
        bindings: [
            value('hue', 'unfold', hue - reach, hue + reach, 0.7),
            value('spread', 'confluence', spread - 8, spread + 8),
        ],
    };
}

function value(parameter: string, feature: string, from: number, to: number, attack = 0, release = attack): ParameterBinding {
    return { parameter, feature, outputRange: [from, to], attack, release, curve: 'linear' };
}

export const orreryAxes = {
    metal: ['periwinkle', 'azurite', 'garnet', 'topaz', 'malachite'],
    crown: ['trefoil', 'quatrefoil', 'cinquefoil'],
    orbit: ['equatorial', 'polar'],
    spin: ['direct', 'retrograde'],
} as const;

export function orrery(entropy: string, passage: Passage = 'opening', pins?: Variation): AuthoredScene {
    const { metal, crown, orbit, spin } = arrange(orreryAxes, entropy, pins);
    const lobes = { trefoil: 3, quatrefoil: 4, cinquefoil: 5 }[crown];
    const direction = spin === 'direct' ? 1 : -1;
    const polar = orbit === 'polar';
    const opening = passage === 'opening';
    return composition(entropy, [
        dye(metal, opening ? 11 : 26),
        { id: 'sky', pluginId: 'Firmament' },
        {
            id: 'ripple', pluginId: 'AudioImpulseField:centre-shockwave',
            bindings: [{ ...value('onset', 'onset', 0, 0.64, 0.035, 0.57), mode: 'impulse' }],
        },
        {
            id: 'crown', pluginId: 'Armillary', parameters: { lobes },
            bindings: [
                value('tilt', 'unfold', polar ? 0.63 : 0.14, polar ? 1.27 : 0.76),
                value('flute', 'bass', 0.04, opening ? 0.135 : 0.165, 0.27, 0.48),
                { ...value('turn', 'mid', direction * 0.12, direction * (opening ? 0.36 : 0.58)), mode: 'rate' },
                value('scale', 'unfold', opening ? 0.37 : 0.54, opening ? 0.47 : 0.78, 1.28),
                value('pearl', 'confluence', opening ? 0.14 : 0.27, opening ? 0.28 : 0.39, 0.44),
                value('left', 'leftPulse', 0, 1),
                value('right', 'rightPulse', 0, 1),
            ],
        },
        { id: 'transport', pluginId: 'SceneHistoryWarp:rotate', parameters: { rotation: direction * 0.07 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:deposit',
            parameters: { historyWeight: 0.0001, inject: 0.49, sourceWeight: 1 }, bindings: [],
        },
    ], [
        link('ink', 'palette', 'sky', 'palette'),
        link('ripple', 'impulse', 'sky', 'field'),
        link('ink', 'palette', 'crown', 'palette'),
        link('sky', 'color', 'crown', 'sky'),
        link('ripple', 'impulse', 'crown', 'field'),
        ...trails('crown'),
    ], 0.87);
}

export const bloomAxes = {
    ink: ['garnet', 'azurite', 'topaz', 'malachite', 'periwinkle'],
    petals: ['five', 'eight', 'thirteen'],
    emulsion: ['beads', 'lakes', 'ribbons'],
    current: ['domain-warp', 'lattice', 'spiral'],
    rotation: ['parallel', 'counter'],
} as const;

export function bloom(entropy: string, passage: Passage = 'opening', pins?: Variation): AuthoredScene {
    const { ink, petals, emulsion, current, rotation } = arrange(bloomAxes, entropy, pins);
    const opening = passage === 'opening';
    const count = { five: 5, eight: 8, thirteen: 13 }[petals];
    const viscosity = { beads: 0.42, lakes: 0.85, ribbons: 0.56 }[emulsion];
    const pull = emulsion === 'ribbons' ? 0.154 : 0.061;
    const speed = rotation === 'parallel' ? 1 : -1;
    const plate = (id: 'oil' | 'water', sign: number): Node => ({
        id, pluginId: 'OilPlate', bindings: [
            { ...value('turn', 'mid', sign * 0.086, sign * 0.35), mode: 'rate' },
            value('viscosity', 'unfold', viscosity * 0.84, viscosity * 1.2),
            id === 'oil' ? value('scale', 'unfold', 1.04, 0.86) : value('scale', 'unfold', 0.62, 1.19),
            value('swell', id === 'oil' ? 'leftPulse' : 'rightPulse', 0, 1),
            value('pull', 'bass', pull * 0.62, pull, 0.41, 0.62),
        ],
    });
    return composition(entropy, [
        dye(ink, opening ? 16 : 38),
        { id: 'current', pluginId: `ProceduralVectorField:${current}`, parameters: { strength: 0.73, scale: 1.6 }, bindings: [] },
        plate('oil', 1),
        plate('water', speed * 0.79),
        {
            id: 'flower', pluginId: 'Overprint', parameters: { petals: count },
            bindings: [
                { ...value('turn', 'mid', 0.043 * speed, 0.21 * speed), mode: 'rate' },
                value('radius', 'unfold', opening ? 0.26 : 0.53, opening ? 0.41 : 0.79, 1.13),
                value('spread', 'bass', 0.21, 0.46, 0.18, 0.42),
                value('edge', 'trebleExcite', 0, 1, 0.04, 0.42),
                { ...value('register', 'onset', 0, 1, 0.03, 0.36), mode: 'impulse' },
                value('aperture', 'confluence', 0, opening ? 0 : 0.296, 0.51),
                value('paper', 'confluence', 0.31, 1),
            ],
        },
        { id: 'transport', pluginId: 'SceneHistoryWarp:field', parameters: { strength: 0.052 }, bindings: [] },
        {
            id: 'memory', pluginId: 'SceneStateCombine:deposit',
            parameters: { historyWeight: 0.001, inject: 0.21, sourceWeight: 1 }, bindings: [],
        },
    ], [
        link('current', 'flow', 'oil', 'field'),
        link('current', 'flow', 'water', 'field'),
        link('ink', 'palette', 'flower', 'palette'),
        link('oil', 'color', 'flower', 'oil'),
        link('water', 'color', 'flower', 'water'),
        link('current', 'flow', 'transport', 'field'),
        ...trails('flower'),
    ], 1.17);
}

export const sidebandAxes = {
    dusk: ['azurite', 'garnet', 'periwinkle', 'malachite'],
    district: ['stacks', 'towers', 'needle'],
    blocks: ['strips', 'squares', 'shards'],
    current: ['lattice', 'domain-warp', 'spiral'],
    journey: ['east', 'west'],
} as const;

export function sideband(entropy: string, passage: Passage = 'opening', pins?: Variation): AuthoredScene {
    const { dusk, district, blocks, current, journey } = arrange(sidebandAxes, entropy, pins);
    const opening = passage === 'opening';
    const speed = journey === 'east' ? 1 : -1;
    const [density, height] = { stacks: [12, 0.83], towers: [18, 0.99], needle: [27, 1.21] }[district];
    const [rows, aspect] = { strips: [55, 5], squares: [26, 1], shards: [16, 0.47] }[blocks];
    return composition(entropy, [
        dye(dusk, opening ? 10 : 25),
        { id: 'current', pluginId: `ProceduralVectorField:${current}`, parameters: { strength: 0.89, scale: 1.54 }, bindings: [] },
        {
            id: 'city', pluginId: 'Highline', parameters: { density, height },
            bindings: [
                { ...value('travel', 'lowMid', 0.014 * speed, speed * (opening ? 0.039 : 0.065)), mode: 'rate' },
                value('tide', 'bass', 0.052, 0.17, 0.21, 0.39),
                value('height', 'unfold', height * 0.84, height * 1.14),
                value('signal', 'trebleExcite', 0.12, 1.42, 0.04, 0.26),
                value('sun', 'unfold', speed * 0.29, speed * -0.29),
            ],
        },
        {
            id: 'packets', pluginId: 'PacketField', parameters: { rows, aspect },
            bindings: [
                value('loss', 'confluence', opening ? 0.11 : 0.24, opening ? 0.32 : 0.55, 0.65),
                { ...value('break', 'onset', 0, opening ? 0.63 : 0.93, 0.045, 0.31), mode: 'impulse' },
                value('push', 'bass', 0.086, opening ? 0.25 : 0.46, 0.18, 0.41),
            ],
        },
        { id: 'live', pluginId: 'Transmission' },
        { id: 'transport', pluginId: 'SceneHistoryWarp:field', parameters: { strength: 1 }, bindings: [] },
        { id: 'carry', pluginId: 'PacketCarry' },
        {
            id: 'memory', pluginId: 'SceneStateCombine:flow',
            parameters: { historyWeight: 0.52, inject: 0.82, sourceWeight: 0.89 }, bindings: [],
        },
    ], [
        link('ink', 'palette', 'city', 'palette'),
        link('current', 'flow', 'city', 'field'),
        link('current', 'flow', 'packets', 'field'),
        link('city', 'color', 'live', 'source'),
        link('packets', 'blocks', 'live', 'packets'),
        link('live', 'color', 'memory', 'source'),
        link('memory', 'color', 'transport', 'source', true),
        link('packets', 'blocks', 'transport', 'field'),
        link('transport', 'color', 'carry', 'source'),
        link('packets', 'blocks', 'carry', 'packets'),
        link('carry', 'color', 'memory', 'history'),
    ], 0.92);
}
