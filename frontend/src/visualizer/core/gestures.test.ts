import { expect, test } from 'vitest';
import { advanceGestures, gestureValues, restingGesture } from './gestures';
import { silentFeatureBus } from './features';
import { resolveParameters } from './parameters';
import { modulateParameters } from './modulation';
import { arrange } from './variation';

test('an axis keeps its own draw across pins, new axes and invalid input', () => {
    const axes = { silk: ['indigo', 'gold'], fold: ['two', 'four'] } as const;
    for (let i = 0; i < 100; i++) {
        const key = String(i);
        const original = arrange(axes, key);
        expect(arrange({ detail: ['fine', 'bold'], ...axes }, key)).toMatchObject(original);
        expect(arrange(axes, key, { silk: 'absent', extraneous: 'ignored' })).toEqual(original);
        expect(arrange(axes, key, { fold: 'two' })).toEqual({ ...original, fold: 'two' });
    }
});

test('paired motion drifts on mono, responds to stereo and holds on pause', () => {
    const audio = silentFeatureBus({ leftLevel: 0.2, rightLevel: 0.2 }).continuous;
    const mono = advanceGestures(restingGesture, audio, 3);
    const pair = gestureValues(mono);
    expect(pair.leftPulse).not.toBeCloseTo(pair.rightPulse);
    const stereo = advanceGestures(restingGesture, { ...audio, rightLevel: 0.7 }, 3);
    expect(stereo.carrier).toBe(mono.carrier);
    expect(stereo.offset).toBeGreaterThan(mono.offset);
    expect(advanceGestures(stereo, audio, 0)).toBe(stereo);
    let stepped = restingGesture;
    for (let i = 0; i < 180; i++) stepped = advanceGestures(stepped, audio, 1 / 60);
    expect(stepped.turn).toBeCloseTo(mono.turn, 8);
    expect(stepped.carrier).toBeCloseTo(mono.carrier, 8);
    expect(stepped.offset).toBeCloseTo(mono.offset, 8);
});

test('opposing bindings stay coupled through modulation on different instances', () => {
    let state = restingGesture;
    let min = 1;
    let max = 0;
    for (let i = 0; i < 400; i++) {
        const bus = silentFeatureBus({ lowMid: i % 2 });
        state = advanceGestures(state, bus.continuous, 0.05);
        bus.gestures = gestureValues(state);
        function parameter(seed: number, outputRange: [number, number]) {
            const bindings = [{
                parameter: 'x', feature: 'unfold', curve: 'linear' as const,
                outputRange, attack: 0, release: 0,
            }];
            const resolved = resolveParameters({ x: 0 }, bindings, bus, 0.05);
            return modulateParameters(resolved, bindings, i * 0.05, 0, seed).x;
        }
        const x = parameter(0.27, [0, 1]);
        const y = parameter(0.95, [1, 0]);
        expect(x + y).toBeCloseTo(1, 10);
        min = Math.min(min, x);
        max = Math.max(max, x);
    }
    expect(max - min).toBeGreaterThan(0.99);
});
