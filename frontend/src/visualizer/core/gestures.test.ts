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
    const audio = silentFeatureBus({ leftLevel: 0.2, rightLevel: 0.2, rms: 0.5 }).continuous;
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

test('a bass hit moves the shape immediately, releases between beats and holds its new colour', () => {
    const audio = silentFeatureBus({ bassExcite: 1 }).continuous;
    const hit = [{ feature: 'onset', audioTime: 0, playbackTime: 0, strength: 0.9, metadata: { lowExcitation: 1 } }];
    for (const fps of [24, 60, 120]) {
        const step = 1 / fps;
        const idle = advanceGestures(restingGesture, audio, step);
        const down = advanceGestures(restingGesture, audio, step, hit);
        expect(gestureValues(down).swell - gestureValues(idle).swell).toBeCloseTo(0.4);
        expect(gestureValues(down).accent).not.toBe(gestureValues(idle).accent);
        expect(advanceGestures(down, audio, 0, hit)).toBe(down);

        let tail = down;
        for (let i = 0; i < fps / 4; i++) tail = advanceGestures(tail, audio, step);
        expect(tail.strike).toBeLessThan(0.03);
        expect(tail.thump).toBeLessThan(0.08);
        expect(gestureValues(tail).accent).toBe(gestureValues(down).accent);
        const roll = advanceGestures(tail, audio, step, hit);
        expect(roll.strike).toBe(1);
        expect(roll.step).toBe(down.step);
        expect(advanceGestures(roll, audio, 0.15, hit).step).not.toBe(roll.step);
    }
});

test('a bright attack and a weak bass note in one frame cannot combine into a downbeat', () => {
    const high = { feature: 'onset', strength: 0.9, audioTime: 1, playbackTime: 1, metadata: { lowExcitation: 0 } };
    const low = { ...high, strength: 0.18, metadata: { lowExcitation: 1 } };
    const audio = silentFeatureBus({ bassExcite: 1 }).continuous;
    const result = advanceGestures(restingGesture, audio, 1 / 30, [high, low]);
    expect(result.strike).toBeGreaterThan(0.3);
    expect(result.thump).toBeLessThan(0.1);
    expect(result.step).toBe(0);
});

test('a subdivision leaves the next strong bass note free to change colour', () => {
    const audio = silentFeatureBus({ bassExcite: 1 }).continuous;
    const high = { feature: 'onset', strength: 1, audioTime: 1, playbackTime: 1 };
    const unclassified = advanceGestures(restingGesture, audio, 0.01, [high]);
    expect(unclassified.thump).toBe(0);
    const note = { ...high, strength: 0.55, metadata: { lowExcitation: 1 } };
    const light = advanceGestures(unclassified, audio, 0.08, [note]);
    expect(light.thump).toBeGreaterThan(0);
    expect(light.step).toBe(0);
    const strong = advanceGestures(light, audio, 0.15, [{ ...note, strength: 0.9 }]);
    expect(strong.step).toBe(1);
});

test('opposing bindings stay coupled through modulation on different instances', () => {
    let state = restingGesture;
    let min = 1;
    let max = 0;
    for (let i = 0; i < 400; i++) {
        const bus = silentFeatureBus({ leftLevel: 0.1, lowMid: i % 2 });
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
