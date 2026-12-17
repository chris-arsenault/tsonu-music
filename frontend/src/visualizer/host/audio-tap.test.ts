import { afterEach, describe, expect, test, vi } from 'vitest';
import { acquireTap } from './audio-tap';

class FakeAudioNode {
    readonly connect = vi.fn();
    readonly disconnect = vi.fn();
}

class FakeAudioWorkletNode extends FakeAudioNode {
    static instances: FakeAudioWorkletNode[] = [];

    readonly port = {
        onmessage: null as ((event: MessageEvent) => void) | null,
        postMessage: vi.fn(),
    };

    constructor() {
        super();
        FakeAudioWorkletNode.instances.push(this);
    }
}

class FakeAudioContext {
    static instances: FakeAudioContext[] = [];

    readonly sampleRate = 48000;
    readonly splitter = new FakeAudioNode();
    readonly createChannelSplitter = vi.fn(() => this.splitter);
    readonly createAnalyser = vi.fn(() => Object.assign(new FakeAudioNode(), {
        frequencyBinCount: 4096,
        getFloatFrequencyData: vi.fn(),
    }));
    readonly source = new FakeAudioNode();
    readonly output = new FakeAudioNode() as FakeAudioNode & { gain: { value: number } };
    readonly destination = new FakeAudioNode();
    readonly audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
    readonly createMediaElementSource = vi.fn(() => this.source);
    readonly createGain = vi.fn(() => this.output);
    readonly resume = vi.fn().mockResolvedValue(undefined);
    readonly baseLatency = 0;
    readonly currentTime = 0;
    state: AudioContextState = 'running';

    constructor() {
        this.output.gain = { value: 0 };
        FakeAudioContext.instances.push(this);
    }
}

describe('audio tap lifetime', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        FakeAudioContext.instances = [];
        FakeAudioWorkletNode.instances = [];
    });

    test('the longer stereo windows only connect while listening for musical sections', async () => {
        vi.stubGlobal('AudioContext', FakeAudioContext);
        vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);
        const tap = await acquireTap({ paused: false } as HTMLMediaElement);
        const context = FakeAudioContext.instances[0];
        expect(context.createAnalyser).not.toHaveBeenCalled();
        const probe = tap.openSpectrum();
        expect(context.splitter.connect).toHaveBeenCalledTimes(2);
        const { left, right } = probe.read();
        expect(left).not.toBe(right);
        for (const { value: analyser } of context.createAnalyser.mock.results) {
            expect(analyser.getFloatFrequencyData).toHaveBeenCalledOnce();
            expect(analyser.connect).not.toHaveBeenCalled();
        }
        probe.dispose();
        expect(context.source.disconnect).toHaveBeenCalledExactlyOnceWith(context.splitter);
        expect(context.output.disconnect).not.toHaveBeenCalled();
        tap.dispose();
    });

    test('preserves short strikes between draws, discards old ones and flushes on seek', async () => {
        vi.stubGlobal('AudioContext', FakeAudioContext);
        vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);
        const tap = await acquireTap({ paused: false } as HTMLMediaElement);
        const post = (audioTime: number, hit = false) => FakeAudioWorkletNode.instances[0].port.onmessage?.({
            data: { audioTime, rms: 0.12, onsets: hit ? [{ audioTime, strength: 0.8, lowExcitation: 0.61 }] : [] },
        } as MessageEvent);
        post(1, true);
        post(3, true);
        post(3.02);
        expect(tap.takeSnapshot()).toMatchObject({ audioTime: 3.02, onsets: [{ audioTime: 3, strength: 0.8, lowExcitation: 0.61 }] });
        expect(tap.takeSnapshot()).toBeUndefined();
        post(4, true);
        tap.reset();
        expect(tap.takeSnapshot()).toBeUndefined();
        tap.dispose();
    });

    test('reconnects the same analysis branch when the visualizer reopens', async () => {
        vi.stubGlobal('AudioContext', FakeAudioContext);
        vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

        const element = { paused: false } as HTMLMediaElement;
        const tap = await acquireTap(element);
        const context = FakeAudioContext.instances[0];
        const analysis = FakeAudioWorkletNode.instances[0];

        expect(context.createMediaElementSource).toHaveBeenCalledOnce();
        expect(context.source.connect).toHaveBeenCalledWith(analysis);
        expect(analysis.port.onmessage).toBeTypeOf('function');

        tap.dispose();

        expect(context.source.disconnect).toHaveBeenCalledWith(analysis);
        expect(analysis.port.onmessage).toBeNull();

        const reopened = await acquireTap(element);
        await reopened.resume();

        expect(reopened).toBe(tap);
        expect(context.createMediaElementSource).toHaveBeenCalledOnce();
        expect(context.source.connect).toHaveBeenCalledTimes(3);
        expect(context.source.connect).toHaveBeenLastCalledWith(analysis);
        expect(analysis.port.onmessage).toBeTypeOf('function');
    });
});
