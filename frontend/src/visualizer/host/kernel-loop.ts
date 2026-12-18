/**
 * The frame loop.
 *
 * `requestAnimationFrame` schedules work here and contributes nothing to visual time: every value
 * the loop produces comes from the playback clock and the audio thread. When the clock is frozen the
 * loop still runs, but it advances nothing — which is what retains the current visual state through
 * pause, stall, and seek instead of resetting it.
 */

import {
    advanceClock,
    playbackDelta,
    initialClock,
    isFrozen,
    type ClockEffect,
    type ClockEvent,
    type PlaybackClock,
} from '../core/clock';
import {
    advanceFeatureBus,
    createFeatureBusState,
    type AudioFeatureBus,
} from '../core/features';
import {
    albumArtAssetFrom,
    availableAssetIds,
    type VisualAsset,
} from '../core/assets';
import { loadMaskAssets, loadTextures } from './asset-loader';
import {
    createDiagnosticsControls,
    recordActivation,
    type DiagnosticsControls,
} from '../core/diagnostics';
import type { migrationReadout } from '../core/migration';
import type { Conductor, Direction } from '../core/conductor';
import type { Variation } from '../core/variation';
import { advanceProgramme, startProgramme, type Passage } from '../core/programme';
import {
    advancePerformance,
    applyReducedMotion,
    createPerformanceState,
    profileFor,
    suspendedProfile,
    type PerformanceState,
    type QualityProfile,
} from '../core/performance';
import type { AuthoredProblem, AuthoredScene } from '../core/authored-scene';
import type { ParameterBinding } from '../core/bindings';
import { acquireTap, type AudioTap } from './audio-tap';
import { initialMediaEvents, subscribeMediaEvents } from './media-events';
import { createRenderer, type Renderer, type RendererFailure } from './renderer';

export interface KernelReadout {
    clock: PlaybackClock;
    frozen: boolean;
    bus: AudioFeatureBus;
    latencySeconds: number;
    contextState: AudioContextState | 'starting' | 'failed';
    /**
     * Where audio analysis is running. `main-thread` means `AudioWorklet` was unavailable — most
     * often because the page is not a secure context — and precision is reduced accordingly.
     */
    analysisPath: 'worklet' | 'main-thread' | 'starting';
    flatlined: boolean;
    /** Wall-clock milliseconds for the last frame, for the performance controller in M2. */
    frameTimeMs: number;
    direction?: Direction;
    /** Absent when no canvas was supplied or the renderer could not start. */
    render?: {
        passesExecuted: number;
        targetsAllocated: number;
        skippedPasses: number;
        suppressedPlugins: number;
        /** Programs still linking. Non-zero only briefly after a scene change. */
        pendingShaders: number;
        problems: string[];
    };
    renderFailure?: RendererFailure;
    /** Current quality level and profile, and the scene the scheduler assembled. */
    performance?: {
        level: number;
        downgrades: number;
        bufferConstrained: boolean;
        profile: QualityProfile;
    };
    scene?: {
        themeId: string;
        passage?: Passage;
        variation?: Variation;
        migration?: ReturnType<typeof migrationReadout>;
        pluginIds: string[];
        instanceIds: string[];
        resourceIds: string[];
        edges: string[];
        assets: readonly string[];
        activationHistory: readonly string[];
        estimatedTextureBytes: number;
        /** The most recent mutation the scheduler applied. */
        lastMutation: string;
        /** Layers the compositor is blending this frame. */
        layerCount: number;
        /** Visible branches interacting before final presentation. */
        materialBranchCount: number;
        /** Independently phased, audio-bound parameters moving this frame. */
        activeModulatorCount: number;
        /**
         * Gain of each cycle in the live scene, largest first.
         *
         * This was the kernel accumulation's survival per second, which described one buffer that no
         * longer exists (ADR-0013). How long a scene remembers is now a property of its loops: at 0.9
         * a cycle settles at ten copies of what enters it, and at one or above it never settles.
         */
        loopGains: readonly number[];
        /** Every live instance's resolved parameters, so the editor can show them moving. */
        parameters: Record<string, Record<string, number>>;
        /** The document in control, if one is. */
        authored?: AuthoredScene;
        /** Why the last document did not resolve, anchored to its nodes and edges. */
        problems: readonly AuthoredProblem[];
    };
    gpu?: {
        floatRenderTargets: boolean;
        maxTextureSize: number;
        maxPixelRatio: number;
        renderWidth: number;
        renderHeight: number;
        /** True while the GL context is gone. The fallback ladder reads this to pick a tier. */
        contextLost: boolean;
    };
}

/** Controls the overlay drives. Read every frame, so a change takes effect immediately. */
export interface KernelControlHandle {
    setControls(controls: DiagnosticsControls): void;
    /** Start a new performance of the given composition or advance through the catalogue. */
    newScene(compositionId?: string): boolean;

    /** Freezes whatever is rendering into an editable document. */
    captureScene(): AuthoredScene | undefined;
    /** Puts a document in control. Returns why it could not be, or an empty list. */
    setAuthoredScene(document: AuthoredScene): AuthoredProblem[];
    /** Hands the scene back to the scheduler. */
    clearAuthoredScene(): boolean;
    /** The document in control, if any. */
    authoredScene(): AuthoredScene | undefined;
    /** Writes one parameter on one live node, taking effect next frame with no teardown. */
    setNodeParameter(nodeId: string, parameter: string, value: number): boolean;
    /** Replaces what drives one live node's parameters. */
    setNodeBindings(nodeId: string, bindings: readonly ParameterBinding[]): boolean;
}

export interface KernelOptions {
    element: HTMLMediaElement;
    /** Current track identity. Changing it is what bumps the clock's generation. */
    trackId: string | null;
    trackDurationSeconds: number;
    /** Omit to run analysis only, with no rendering. */
    canvas?: HTMLCanvasElement;
    initialComposition?: string;
    /** Honoured as a low-energy profile rather than by slowing everything down. */
    prefersReducedMotion?: boolean;
    /** Reports HLS forward-buffer health. Omit when unavailable; frame time is then the only input. */
    bufferHealth?: () => { forwardBufferSeconds?: number; stalled?: boolean };
    /** Album artwork for asset-derivation plugins. Omit to run without artwork. */
    artworkSrc?: string;
    /** Called at a throttled rate for display; never once per frame. */
    onReadout: (readout: KernelReadout) => void;
    /**
     * Readout callbacks per second. The player's overlay is text and does not need many; a meter
     * being watched to judge whether a feature moves does, and at twelve the meter itself looks like
     * the thing under test is stuttering.
     */
    readoutHz?: number;
}

export interface KernelHandle extends KernelControlHandle {
    setConductor(next?: Conductor): void;
    /** Audition the next passage in the Lab while keeping the current performance. */
    playAnswer(): boolean;
    vary(axis: string, value: string): boolean;
    setTrack(trackId: string | null, durationSeconds: number): void;
    /** Uploads a new track's artwork. A no-op when the source has not changed. */
    setArtwork(src: string | undefined): void;
    stop(): void;
}

/** Default readout callbacks per second. Display only — the loop itself runs every frame. */
const READOUT_HZ = 12;

export function startKernel(options: KernelOptions): KernelHandle {
    const { element, onReadout } = options;

    let clock = initialClock;
    let features = createFeatureBusState();
    let tap: AudioTap | undefined;
    let contextState: KernelReadout['contextState'] = 'starting';

    const queue: ClockEvent[] = [];
    const emit = (event: ClockEvent) => queue.push(event);

    let trackId = options.trackId;
    let trackDuration = options.trackDurationSeconds;
    const initial = advanceClock(clock, { kind: 'track-changed', trackId, duration: trackDuration });
    clock = initial.clock;
    let initialEffects = initial.effects;
    for (const event of initialMediaEvents(element)) {
        emit(event);
    }

    const unsubscribe = subscribeMediaEvents(element, emit);

    let running = true;
    let frameHandle = 0;
    let lastFrameTime = 0;
    let lastReadoutTime = 0;

    let renderer: Renderer | undefined;
    let renderFailure: RendererFailure | undefined;
    let renderStats: KernelReadout['render'];
    /** Milliseconds the last frame spent inside `renderFrame`. Drives the quality ladder. */
    let renderCostMs = 0;

    let performance: PerformanceState = createPerformanceState();
    let programme = startProgramme(clock.generation);
    let conductor: Conductor | undefined;
    let direction: Direction | undefined;
    let spectrum: ReturnType<AudioTap['openSpectrum']> | undefined;
    let controls: DiagnosticsControls = createDiagnosticsControls();
    let activationHistory: readonly string[] = [];
    let lastMutation = 'none';

    const currentProfile = (): QualityProfile => {
        if (typeof document !== 'undefined' && document.hidden) {
            return suspendedProfile();
        }

        // A scene under study is rendered at full quality whatever the ladder thinks.
        //
        // From level five the ladder stops reducing resolution and starts dropping whole plugins, so
        // a graph being examined would lose the node in question the moment frame time slipped, and
        // the picture would change for a reason nothing on screen accounts for. The ladder's own
        // reading still advances and is still reported; it simply does not reach the graph.
        const profile = profileFor(controls.authoring ? 0 : performance.level);
        return options.prefersReducedMotion ? applyReducedMotion(profile) : profile;
    };

    if (options.canvas) {
        const result = createRenderer(options.canvas, {
            compositionId: options.initialComposition,
            profile: currentProfile(),
        });

        if (result.ok) {
            renderer = result.renderer;
        } else {
            renderFailure = result.failure;
            console.warn('[visualizer] renderer unavailable', result.failure, result.detail ?? '');
        }
    }

    /** Every asset whose texture actually uploaded, so a plugin is never activated for a missing one. */
    let usableAssets: VisualAsset[] = [];
    let artworkSrc = options.artworkSrc;

    /**
     * Uploads a set of assets and republishes what the graph may use.
     *
     * This was a single fire-and-forget block that ran once per `startKernel`. Masks are fine that
     * way — they are same-origin, they do not change, and they are the reason the block existed. The
     * artwork is neither: it is one per track, it is the only cross-origin asset in the system, and
     * `artworkSrc` was read from a ref deliberately excluded from the effect's dependencies. So the
     * texture uploaded was whatever track was selected when the visualizer opened, and every track
     * after that showed the first one's artwork or none at all.
     */
    const publishAssets = async (assets: readonly VisualAsset[]): Promise<void> => {
        if (assets.length === 0 || !running || !renderer) {
            return;
        }

        const loaded = await loadTextures(assets.map((asset) => ({
            assetId: asset.id,
            src: 'src' in asset ? asset.src : '',
        })));

        if (!running || !renderer) {
            return;
        }

        const uploadedIds = new Set<string>();
        for (const texture of loaded) {
            const asset = assets.find((candidate) => candidate.id === texture.assetId);
            if (!asset || (asset.kind !== 'mask' && asset.kind !== 'album-art')) {
                continue;
            }

            renderer.uploadAsset(asset.id, asset.kind, texture.image);
            uploadedIds.add(asset.id);
        }

        // Said out loud rather than dropped. An asset that fails to load is indistinguishable from a
        // scene that chose not to draw one, and the artwork is the only asset that can fail — masks
        // are bundled and same-origin. Reported as a warning because it is not fatal: the scene is
        // still valid, it simply cannot contain the plugins that would have read it.
        for (const asset of assets) {
            if (!uploadedIds.has(asset.id)) {
                console.warn('[visualizer] asset did not load', asset.kind, asset.id);
            }
        }

        // Replacing this kind's entries rather than appending, so a track change swaps the artwork
        // instead of accumulating one per track.
        const kinds = new Set(assets.map((asset) => asset.kind));
        usableAssets = [
            ...usableAssets.filter((asset) => !kinds.has(asset.kind)),
            ...assets.filter((asset) => uploadedIds.has(asset.id)),
        ];

        if (usableAssets.length === 0) {
            return;
        }

        renderer.setAssets(availableAssetIds(usableAssets));
    };

    // Asset ports resolve by id as soon as an upload arrives. The graph stays intact.
    void (async () => {
        const masks = await loadMaskAssets();
        const assets: VisualAsset[] = [...masks];
        if (artworkSrc) {
            assets.push(albumArtAssetFrom(artworkSrc));
        }

        await publishAssets(assets);
    })();

    void acquireTap(element)
        .then(async (acquired) => {
            if (!running) {
                acquired.dispose();
                return;
            }

            tap = acquired;
            await acquired.resume();
            contextState = acquired.context.state;
        })
        .catch((error: unknown) => {
            contextState = 'failed';
            console.warn('[visualizer] could not start audio analysis', error);
        });

    const frame = (now: number) => {
        if (!running) {
            return;
        }

        const wallDelta = lastFrameTime === 0 ? 0 : (now - lastFrameTime) / 1000;
        lastFrameTime = now;

        const previous = clock;
        const effects: ClockEffect[] = initialEffects;
        initialEffects = [];
        while (queue.length > 0) {
            const transition = advanceClock(clock, queue.shift()!);
            clock = transition.clock;
            effects.push(...transition.effects);
        }

        // Section 6.2 and 6.3: a frozen clock advances nothing. Passing zero here is what freezes
        // smoothing, beat phase, and every simulator that will later read this delta.
        clock = advanceClock(clock, { kind: 'time', playbackTime: element.currentTime }).clock;
        const frozen = isFrozen(clock);
        const deltaSeconds = playbackDelta(previous, clock, effects);

        if (tap) {
            contextState = tap.context.state;

            // Autoplay policy can suspend the context after it was started. Recover on the frames
            // where audio is genuinely playing.
            if (tap.context.state === 'suspended' && !element.paused) {
                void tap.resume();
            }

            // Short-term history is dropped in the worklet, not just in the bus, so a stale onset
            // cannot arrive after the reset.
            if (effects.includes('clear-analysis-history')) {
                tap.reset();
            }
        }

        features = advanceFeatureBus(features, {
            snapshot: tap?.takeSnapshot(),
            clock,
            effects,
            currentAudioTime: tap?.context.currentTime ?? 0,
            latencySeconds: tap?.latencySeconds() ?? 0,
            deltaSeconds,
        });

        const buffer = options.bufferHealth?.();
        performance = advancePerformance(performance, {
            // The cost of the previous frame's render, not the interval between frames.
            //
            // The interval is floored by the display's refresh rate, so on a 60 Hz panel it cannot go
            // below 16.7 ms however little work the frame did — and the recovery budget is 12 ms.
            // Recovery was therefore unreachable by construction: the ladder only ever descended, and
            // one hiccup was permanent. Observed dropping 0 to 1 to 3 to 6 to 9 with no return, which
            // matters because level 6 suppresses the particle renderer outright, so particles vanish
            // from a scene that still lists them.
            //
            // Measuring the work makes both budgets mean what they are named. It lags by a frame,
            // since the sample is taken before this frame renders; against counters of thirty and a
            // hundred and eighty frames that is immaterial.
            frameTimeMs: renderCostMs,
            forwardBufferSeconds: buffer?.forwardBufferSeconds,
            bufferStalled: buffer?.stalled,
        });

        const profile = currentProfile();

        if (renderer && !profile.suspended) {
            // A held document owns the graph through track and quality changes. The
            // adaptive ladder scales scheduled pieces without rewriting their wiring.
            const input = {
                generation: clock.generation, deltaSeconds, features: features.bus,
                held: controls.freezeMutations || controls.authoring || !!renderer.authoredScene(),
                reducedMotion: profile.reducedMotion, minimumSeconds: renderer.minimumSeconds(),
            };
            const sample = conductor?.sampleDue(deltaSeconds) && tap && !input.held && !profile.reducedMotion
                ? (spectrum ??= tap.openSpectrum()).read() : undefined;
            direction = conductor?.advance(programme, {
                ...input, migration: renderer.migration(), spectrum: sample, time: clock.playbackTime, duration: clock.duration,
                reset: effects.includes('clear-analysis-history'),
            });
            const step = direction ?? advanceProgramme(programme, input);
            if (step.cue === 'hold') {
                programme = step.state;
            } else if (step.cue === 'answer') {
                const choices = conductor?.answerVariation(renderer.variation(), renderer.axes());
                if (renderer.playAnswer(choices, direction?.blendSeconds)) {
                    programme = step.state;
                    lastMutation = 'second passage';
                }
            } else {
                const transition = direction?.last && conductor?.transitionFrom(
                    renderer.themeId(), renderer.variation(), direction,
                );
                if (renderer.newScene(undefined, transition)) {
                    programme = step.state;
                    lastMutation = 'scene';
                    activationHistory = recordActivation(activationHistory, renderer.themeId());
                }
            }

            const renderStart = globalThis.performance.now();
            const stats = renderer.renderFrame({
                shift: direction?.shift,
                cycles: !profile.reducedMotion && !input.held ? direction?.cycles : undefined,
                clock,
                features: features.bus,
                deltaSeconds,
                profile,
                // Impacts are transient history, dropped alongside audio events on seek and track change.
                clearTransients: effects.includes('clear-analysis-history'),
                controls,
            });
            renderCostMs = globalThis.performance.now() - renderStart;
            renderStats = { ...stats, problems: renderer.problems() };
        }

        if (now - lastReadoutTime >= 1000 / (options.readoutHz ?? READOUT_HZ)) {
            lastReadoutTime = now;
            onReadout({
                direction,
                clock,
                frozen,
                bus: features.bus,
                latencySeconds: tap?.latencySeconds() ?? 0,
                contextState,
                analysisPath: tap?.analysisPath() ?? 'starting',
                flatlined: tap?.isFlatlined() ?? false,
                frameTimeMs: wallDelta * 1000,
                render: renderStats,
                renderFailure,
                performance: {
                    level: performance.level,
                    downgrades: performance.downgrades,
                    bufferConstrained: performance.bufferConstrained,
                    profile,
                },
                scene: renderer
                    ? {
                        themeId: renderer.themeId(),
                        passage: renderer.authoredScene() ? undefined : programme.passage,
                        migration: renderer.migration(),
                        variation: renderer.authoredScene() ? undefined : renderer.variation(),
                        pluginIds: renderer.activePluginIds(),
                        instanceIds: renderer.activeInstanceIds(),
                        resourceIds: renderer.resourceIds(),
                        edges: renderer.edgeSummary(),
                        assets: renderer.availableAssets(),
                        activationHistory,
                        estimatedTextureBytes: renderer.estimatedTextureBytes(),
                        lastMutation,
                        layerCount: renderer.layerCount(),
                        materialBranchCount: renderer.materialBranchCount(),
                        activeModulatorCount: renderer.activeModulatorCount(),
                        loopGains: [...renderer.loopGains()].sort((left, right) => right - left),
                        parameters: renderer.liveParameters(),
                        authored: renderer.authoredScene(),
                        problems: renderer.sceneProblems(),
                    }
                    : undefined,
                gpu: renderer
                    ? {
                        ...renderer.gpuCapabilities(),
                        renderWidth: renderer.renderSize().width,
                        renderHeight: renderer.renderSize().height,
                    }
                    : undefined,
            });
        }

        frameHandle = requestAnimationFrame(frame);
    };

    frameHandle = requestAnimationFrame(frame);

    return {
        setConductor(next) {
            spectrum?.dispose();
            spectrum = undefined;
            conductor = next;
            direction = undefined;
            programme = { ...programme, elapsed: 0 };
        },

        setControls(next) {
            controls = next;
        },

        vary(axis, value) {
            if (!renderer?.vary(axis, value, programme.passage)) return false;
            lastMutation = axis + ' → ' + value;
            return true;
        },

        playAnswer() {
            if (programme.passage === 'answer' || !renderer?.playAnswer()) return false;
            programme = { ...programme, passage: 'answer' };
            lastMutation = 'second passage';
            return true;
        },

        newScene(compositionId) {
            const rebuilt = renderer?.newScene(compositionId) ?? false;
            if (rebuilt && renderer) {
                activationHistory = renderer.activeInstanceIds().reduce<readonly string[]>(
                    (history, instanceId) => recordActivation(history, instanceId),
                    [],
                );
                lastMutation = 'scene';
                programme = startProgramme(clock.generation);
            }
            return rebuilt;
        },

        captureScene() {
            return renderer?.captureCurrentScene();
        },

        setAuthoredScene(document) {
            if (!renderer) {
                return [{ kind: 'compile', detail: 'the renderer is not running' }];
            }

            const problems = renderer.setAuthoredScene(document);
            if (problems.length === 0) {
                // The scheduler's timers are meaningless while a document is in control, and leaving
                // them running would bank a mutation that fires the moment it is handed back.
                programme = startProgramme(clock.generation);
                lastMutation = 'none';
            }

            return problems;
        },

        clearAuthoredScene() {
            const cleared = renderer?.clearAuthoredScene() ?? false;
            if (cleared) {
                programme = startProgramme(clock.generation);
                lastMutation = 'scene';
            }

            return cleared;
        },

        authoredScene() {
            return renderer?.authoredScene();
        },

        setNodeParameter(nodeId, parameter, value) {
            return renderer?.setNodeParameter(nodeId, parameter, value) ?? false;
        },

        setNodeBindings(nodeId, bindings) {
            return renderer?.setNodeBindings(nodeId, bindings) ?? false;
        },

        setTrack(nextTrackId, durationSeconds) {
            if (nextTrackId === trackId && durationSeconds === trackDuration) {
                return;
            }

            trackId = nextTrackId;
            trackDuration = durationSeconds;
            emit({ kind: 'track-changed', trackId: nextTrackId, duration: durationSeconds });
        },

        setArtwork(src) {
            if (src === artworkSrc) {
                return;
            }

            artworkSrc = src;
            if (src) {
                void publishAssets([albumArtAssetFrom(src)]);
            }
        },

        stop() {
            running = false;
            cancelAnimationFrame(frameHandle);
            unsubscribe();
            spectrum?.dispose();
            renderer?.dispose();
            // The tap's media-element source is never detached; only the analysis branch is released.
            tap?.dispose();
        },
    };
}
