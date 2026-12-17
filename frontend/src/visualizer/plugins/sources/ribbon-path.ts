import type { VisualPluginDefinition } from '../../core/plugin';
import { character } from '../define';
import type { OnsetTrain } from '../fields/onset-train';

/**
 * A centre line with two transverse directions per sample. The vectors include the local
 * width. A downstream renderer can lay threads, dust or a surface on the same moving path.
 * The final components are the longitudinal coordinate, local light and spray.
 */
export interface Ribbon {
    samples: Float32Array;
    charge: number;
    phase: number;
    bend: number;
}
export const RIBBON_STRIDE = 12;

export function createRibbonPath(): VisualPluginDefinition {
    return {
        id: 'RibbonPath', version: 1, category: 'source',
        inputs: [{ name: 'pulses', type: 'event-stream', required: false }],
        outputs: [{ name: 'path', type: 'geometry', required: false }],
        capabilities: ['curve'],
        character: character({ geometricOrder: 0.7, motionEnergy: 0.55 }),
        cost: { cpu: 1, gpu: 0, memory: 1, renderPasses: 0, qualityScalable: false, dominant: false },
        activationRules: { activationWeight: 0 },
        parameters: { width: 0.32, depth: 0.25, speed: 0.3, twist: 0.2 },
        defaultBindings: [
            { parameter: 'width', feature: 'bass', outputRange: [0.18, 0.58], attack: 0.16, release: 0.32, curve: 'linear' },
            { parameter: 'depth', feature: 'mid', outputRange: [0.12, 0.46], attack: 0.3, release: 0.48, curve: 'linear' },
            { parameter: 'speed', feature: 'bass', outputRange: [0.07, 0.68], attack: 0.18, release: 0.25, curve: 'linear' },
            { parameter: 'twist', feature: 'mid', outputRange: [0.068, 0.51], attack: 0.3, release: 0.48, curve: 'linear' },
        ],
        deactivationPolicy: 'fade',
        create(context) {
            const ribbon: Ribbon = {
                samples: new Float32Array(513 * RIBBON_STRIDE), charge: 0,
                phase: context.seed * 2 * Math.PI, bend: context.seed * Math.PI,
            };
            return {
                initialize() {}, activate() {}, deactivate() {}, destroy() {},
                update(frame) {
                    const pulses = frame.readValue?.<OnsetTrain>(frame.inputs.pulses);
                    const { speed, twist, width, depth } = frame.parameters;
                    const calm = frame.reducedMotion;
                    const load = calm ? 0 : pulses?.charge ?? 0;
                    ribbon.charge = load;
                    ribbon.phase += frame.deltaSeconds * (calm ? 0.07 : speed + load * 1.07);
                    ribbon.bend += frame.deltaSeconds * (calm ? 0.05 : twist + load * 0.87);
                    fold(ribbon, ribbon.bend, calm ? 0.22 : width, calm ? 0.15 : depth, calm ? undefined : pulses);
                    if (context.outputs) frame.publishValue?.(context.outputs.path, ribbon);
                },
                render: () => [],
            };
        },
    };
}

function fold(path: Ribbon, bend: number, width: number, depth: number, pulses?: OnsetTrain): void {
    const { samples, phase, charge } = path;
    const winding = charge * charge;
    const single = 1 - 0.79 * winding;
    const count = samples.length / RIBBON_STRIDE - 1;
    for (let j = 0; j <= count; j++) {
        const u = j * Math.PI * 2 / count;
        const x = Math.cos(u);
        const y = Math.sin(u);
        let wave = 0;
        let heat = 0;
        let spray = 0;
        if (pulses) {
            for (const pulse of pulses.attacks) {
                const d = (1 - Math.cos(u - pulse.angle)) / (0.012 + 0.046 * pulse.age);
                if (d > 10) continue;
                const weight = pulse.strength * Math.exp(-d - pulse.age * 1.4);
                heat += weight;
                wave += weight * Math.sin(7 * pulse.age - 0.55 * d);
                spray += weight * pulse.age;
            }
        }
        const radius = 1 + 0.08 * Math.sin(3 * u - phase) + 0.113 * Math.cos(2 * u + bend) + 0.46 * wave;
        const secondary = 2 * u - phase * 0.55;
        const strand = 0.78 + 0.16 * Math.cos(3 * u + bend * 0.45);
        const curl = 3 * u + 1.62 * Math.cos(2 * u - phase * 0.83) + bend + 0.53 * Math.sin(5 * u + phase * 0.75) + wave;
        const span = width * (0.83 + 0.45 * Math.sin(3 * u + phase * 0.51) + 0.22 * Math.sin(u - bend) + 0.34 * heat);
        const a = span * Math.cos(curl);
        const b = span * Math.sin(curl);
        let k = j * RIBBON_STRIDE;
        // A second winding opens up as hits accumulate, keeping the same points in motion.
        samples[k++] = single * radius * x + winding * (1.14 * strand * Math.cos(secondary) + 0.38 * x);
        samples[k++] = single * radius * y + winding * (0.91 * strand * Math.sin(secondary) + 0.38 * y);
        samples[k++] = 0.37 * Math.sin(2 * u - phase * 0.64) + depth * Math.cos(3 * u + bend * 0.97)
            + 0.16 * Math.sin(u + phase * 0.5) + 0.41 * winding * Math.sin(3 * u + 0.35 * bend);
        samples[k++] = x * a * single;
        samples[k++] = y * a * single;
        samples[k++] = b;
        samples[k++] = -x * b * single;
        samples[k++] = -y * b * single;
        samples[k++] = a;
        samples[k++] = u;
        samples[k++] = heat;
        samples[k++] = spray;
    }
}
