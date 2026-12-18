import { bindingMode, type ParameterBinding } from './bindings';
import { ease } from './choreography';
import type { AudioFeatureBus } from './features';
import { modulateParameters } from './modulation';
import { resolveParameters } from './parameters';

export interface Voice {
    parameters: Record<string, number>;
    bindings: readonly ParameterBinding[];
}

/** The opening and answer both hear the current audio. For a moving camera or
 * spinning object interpolate the velocities by integrating both from a common
 * position every frame. A reversal must brake, never wind back to an old angle. */
export function passageFrame(
    voice: Voice, opening: Voice | undefined, progress: number, features: AudioFeatureBus,
    dt: number, time: number, seed: number,
) {
    const advance = (part: Voice) => {
        const parameters = resolveParameters(part.parameters, part.bindings, features, dt);
        const drawn = modulateParameters(parameters, part.bindings, time, features.continuous.transient, seed);
        return { parameters, drawn };
    };
    const next = advance(voice);
    if (!opening || progress >= 1) return { ...next, opening: undefined };
    const previous = advance(opening);
    const t = ease(progress);
    for (const key of Object.keys(next.drawn)) {
        const a = previous.drawn[key];
        if (a !== undefined) next.drawn[key] = a + (next.drawn[key] - a) * t;
    }
    for (const binding of voice.bindings) {
        if (bindingMode(binding) !== 'rate') continue;
        const key = binding.parameter;
        previous.parameters[key] = next.parameters[key] = next.drawn[key];
    }
    return { ...next, opening: { parameters: previous.parameters, bindings: opening.bindings } };
}
