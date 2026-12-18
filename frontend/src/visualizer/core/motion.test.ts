import { expect, test } from 'vitest';
import { createConductor } from './conductor';
import { silentFeatureBus } from './features';
import { advanceGestures, driftTime, restingGesture } from './gestures';
import { advanceMotion, drive, restingCycles, restingMotion } from './motion';
import { startProgramme } from './programme';
import { quietShift } from './sections';

const silence = silentFeatureBus().continuous;
const music = {
    ...silence, leftLevel: 0.02, rms: 0.55, bass: 0.6, lowMid: 0.35, mid: 0.4,
    highMid: 0.5, midExcite: 0.7, spectralFlux: 0.2,
};

test('silence supplies no movement, even with a grid, normalized noise or old section evidence', () => {
    const noise = { ...music, leftLevel: 0.00001, beatConfidence: 1, beatPhase: 0.5 };
    const shift = { ...quietShift, harmony: 1, texture: 1, rhythm: 1 };
    for (const audio of [silence, noise]) {
        expect(advanceMotion(restingMotion, 60, audio, shift, 0, 0)).toEqual(restingMotion);
        expect(advanceGestures(restingGesture, audio, 60)).toEqual(restingGesture);
    }
});

test('a build accelerates the drawing, a cut coasts to rest and the next note starts there', () => {
    const bed = { ...music, midExcite: 0, spectralFlux: 0 };
    const slow = advanceMotion(restingMotion, 2, bed, quietShift, 0, 0);
    const fast = advanceMotion(slow, 1, music, quietShift, 1, 1);
    expect(fast.speed.shape).toBeGreaterThan(4 * slow.speed.shape);
    expect(fast.speed.focus).toBeGreaterThan(2 * slow.speed.focus);
    const tail = advanceMotion(fast, 0.2, silence, quietShift, 0, 0);
    expect(tail.phase.focus).toBeGreaterThan(fast.phase.focus);
    expect(tail.speed.focus).toBeLessThan(fast.speed.focus);
    const rest = advanceMotion(tail, 24, silence, quietShift, 0, 0);
    expect(rest.speed).toEqual(restingCycles);
    expect(advanceMotion(rest, 60, silence, quietShift, 0, 0)).toEqual(rest);
    const resumed = advanceMotion(rest, 0.1, music, quietShift, 0, 0);
    expect(resumed.phase.shape - rest.phase.shape).toBeCloseTo(
        advanceMotion(restingMotion, 0.1, music, quietShift, 0, 0).phase.shape, 10,
    );
    const gesture = advanceGestures(restingGesture, music, 32);
    const settled = advanceGestures(gesture, silence, 24);
    expect(driftTime(settled)).toBeGreaterThan(driftTime(gesture));
    expect(advanceGestures(settled, silence, 60)).toEqual(settled);
});

test('harmony, texture and offbeat accents steer different parts at equal volume', () => {
    const run = (audio = music, shift = quietShift) => advanceMotion(restingMotion, 1, audio, shift, 1, 0).phase;
    const steady = run();
    const harmony = run(music, { ...quietShift, harmony: 1 });
    const texture = run(music, { ...quietShift, texture: 1 });
    const offbeat = run({ ...music, beatConfidence: 1, beatPhase: 0.5 });
    expect(harmony.tide).toBeGreaterThan(steady.tide);
    expect(harmony.dye).toBe(steady.dye);
    expect(texture.dye).toBeGreaterThan(steady.dye);
    expect(texture.tide).toBe(steady.tide);
    expect(offbeat.orbit).toBeGreaterThan(steady.orbit);
    expect(offbeat.focus).toBe(steady.focus);
});

test('a bass stroke charges once between section samples and a seek removes its momentum', () => {
    const conductor = createConductor();
    const state = startProgramme(1);
    const features = silentFeatureBus();
    const frame = {
        time: 1, duration: 180, generation: 1, features, minimumSeconds: 60,
        deltaSeconds: 0.1, held: false, reset: false,
    };
    features.events.onset.push({
        feature: 'onset', strength: 1, playbackTime: 1, audioTime: 1, metadata: { lowExcitation: 1 },
    });
    const first = conductor.advance(state, frame).cycles;
    features.events.onset.length = 0;
    expect(conductor.advance(state, { ...frame, deltaSeconds: 0 }).cycles).toEqual(first);
    const second = conductor.advance(state, frame).cycles;
    expect(second.focus).toBeGreaterThan(first.focus);
    expect(second.focus).toBeLessThan(2 * first.focus);
    expect(conductor.advance(state, { ...frame, reset: true }).cycles).toEqual(restingCycles);
});

test('attack distance and sustained travel agree across frame rates, including a limited roll', () => {
    function travel(fps: number) {
        let speed = 0;
        let distance = 0;
        for (let i = 0; i < fps * 3; i++) {
            const next = drive(speed, 1 / fps, 0.5, 0.3, i < fps ? 0.09 : 0, i === 0 ? 1 : 0);
            expect(next.speed).toBeLessThanOrEqual(0.3);
            distance += next.travel;
            speed = next.speed;
        }
        return distance;
    }
    expect(travel(24)).toBeCloseTo(travel(120), 10);
    expect(drive(0, 8, 0.5, 0.3, 0, 0.08).travel).toBeCloseTo(0.08, 6);
});
