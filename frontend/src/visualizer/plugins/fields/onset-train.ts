import { clamp01 } from '../../core/bindings';
import type { FrameContext, VisualPluginDefinition } from '../../core/plugin';
import { character } from '../define';

/** Positions travel around a unit circle. Consumers decide what that circle represents. */
export interface Attack {
    angle: number;
    age: number;
    strength: number;
}

export interface OnsetTrain {
    attacks: Attack[];
    /** Kinetic energy accumulated over several seconds. */
    charge: number;
}

export function createOnsetTrain(): VisualPluginDefinition {
    return {
        id: 'OnsetTrain', version: 1, category: 'field',
        inputs: [],
        outputs: [{ name: 'attacks', type: 'event-stream', required: false }],
        capabilities: ['onsets'],
        character: character({ motionEnergy: 0.8, dominance: 'supporting' }),
        cost: { cpu: 1, gpu: 0, memory: 0, renderPasses: 0, qualityScalable: false, dominant: false },
        activationRules: { activationWeight: 0 },
        parameters: { travel: 2.65, threshold: 0.28 },
        defaultBindings: [
            { feature: 'mid', parameter: 'travel', outputRange: [2, 3.2], attack: 0.22, release: 0.52, curve: 'linear' },
            { feature: 'rms', parameter: 'threshold', outputRange: [0.24, 0.32], attack: 1, release: 2, curve: 'linear' },
        ],
        deactivationPolicy: 'fade',
        create(context) {
            const train: OnsetTrain = { attacks: [], charge: 0 };
            let energy = 0;
            let launch = context.seed * Math.PI * 2;
            function advance(frame: FrameContext) {
                const dt = frame.deltaSeconds;
                const attacks = train.attacks;
                if (frame.clearTransients) {
                    energy = train.charge = attacks.length = 0;
                }
                if (dt <= 0) return;
                for (const attack of attacks) {
                    attack.age += dt;
                    attack.angle += frame.parameters.travel * dt;
                }
                while (attacks.length && attacks[0].age > 2.4) attacks.shift();

                // Count distinct strikes. Dense percussion winds the form up, isolated notes
                // only send a travelling pulse. Waiting between launches also bounds storage.
                energy *= Math.exp(-dt / 2.6);
                const last = attacks[attacks.length - 1];
                if (!frame.reducedMotion && (!last || last.age >= 0.225)) {
                    let strength = 0;
                    for (const event of frame.features.events.onset) strength = Math.max(strength, event.strength);
                    if (strength > frame.parameters.threshold && strength > 0) {
                        attacks.push({ angle: launch, age: 0, strength });
                        launch = (launch + 2.399963) % (2 * Math.PI);
                        energy += strength;
                    }
                }
                train.charge += (clamp01((energy - 0.9) / 2.75) - train.charge) * (1 - Math.exp(-dt / 0.54));
            }
            return {
                initialize() {}, activate() {}, deactivate() {}, destroy() {},
                update(frame) {
                    advance(frame);
                    if (context.outputs) frame.publishValue?.(context.outputs.attacks, train);
                },
                render: () => [],
            };
        },
    };
}
