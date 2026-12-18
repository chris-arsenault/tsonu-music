/**
 * Owns the canvas, device, runtime, and the active scene's plugin instances.
 *
 * Sits between the kernel loop and the device so the loop stays about time and the device stays about
 * GL. Handles canvas sizing and context-loss recovery, rebuilding GPU state from retained plugin
 * metadata rather than resetting the scene.
 */

import { morphology, type Cycles, type Transition } from '../core/conductor';
import {
    advanceMigration, exposure, migrationMorph, migrationReadout, needsRewire, redirect, settledScore, travelling,
    type Migration, type Instrument,
} from '../core/migration';
import { migrationGraph } from '../core/migration-graph';
import type { Shift } from '../core/sections';
import type { CompiledGraph } from '../core/graph';
import {
    advanceCrossfade,
    createLayer,
    crossfadesBetween,
    isCrossfadeComplete,
    layersForGraph,
    type Crossfade,
    type VisualLayer,
} from '../core/layers';
import {
    buildScenePalette,
    driftPalette,
    scenePaletteFrom,
    type ScenePalette,
} from '../core/palette';
import { CURATED_PALETTES, type PaletteCharacter } from '../core/palettes';
import { resolveParameters } from '../core/parameters';
import { modulateParameters } from '../core/modulation';
import {
    advanceRetirement,
    beginRetirement,
    isRetired,
    retirementFeedbackParticipation,
    retirementOpacity,
    type Retirement,
} from '../core/deactivation';
import type { AudioFeatureBus } from '../core/features';
import type { PlaybackClock } from '../core/clock';
import type { QualityProfile } from '../core/performance';
import { simulationDelta, type DiagnosticsControls } from '../core/diagnostics';
import { graphCycles } from '../core/loop-gain';
import { planTargets } from '../core/render-plan';
import { freshSceneEntropy, instanceSeed } from '../core/random';
import { selectComposition, type Composition, type Passage } from '../core/programme';
import { arrange, type Variation } from '../core/variation';
import { advanceGestures, driftTime, gestureValues, restingGesture } from '../core/gestures';
import { COMPOSITIONS } from '../plugins/compositions';
import {
    resolveAuthoredScene,
    type AuthoredProblem,
    type AuthoredScene,
    type ResolvedKernel,
} from '../core/authored-scene';
import { selectKernelInputs } from '../core/kernel-inputs';
import { applyLayerOverrides, type LayerOverride } from '../core/layers';
import { setParameter } from '../core/authored-scene-edit';
import type { VisualPluginDefinition } from '../core/plugin';
import { assetResourceId } from '../core/wiring';
import { createM1Registry } from '../plugins/registry';
import { satisfiableThemes } from '../plugins/themes';
import { PRESENT_SHADER, PRESENT_SHADER_ID } from '../plugins/postprocess/tone-mapper';
import { createDevice, MAX_PIXEL_RATIO, type Device } from './device';
import { createRuntime, type ActiveInstance, type RuntimeStats } from './runtime';
import type { DistributedBinding } from '../core/audio-mapping';
import type { ParameterBinding } from '../core/bindings';

export interface RendererFrame {
    cycles?: Cycles;
    shift?: Shift;
    clock: PlaybackClock;
    features: AudioFeatureBus;
    deltaSeconds: number;
    profile: QualityProfile;
    clearTransients?: boolean;
    controls?: DiagnosticsControls;
}

export interface Renderer {
    renderFrame(frame: RendererFrame): RuntimeStats;
    /** Compile errors and shader failures, for the diagnostics overlay. */
    problems(): string[];
    /**
     * Puts a document in control of the graph.
     *
     * Instances the document keeps are kept, so editing one edge does not reset the simulations
     * everywhere else. A document that does not resolve changes nothing and returns why.
     */
    setAuthoredScene(document: AuthoredScene): AuthoredProblem[];
    /** Hands the scene back to the scheduler, starting a fresh one. */
    clearAuthoredScene(): boolean;
    /** The document in control, or undefined when the scheduler has the scene. */
    authoredScene(): AuthoredScene | undefined;
    /** Freezes whatever is currently rendering into an editable document. */
    captureCurrentScene(): AuthoredScene;
    /** Why the last document did not resolve. Empty when it did. */
    sceneProblems(): AuthoredProblem[];
    /**
     * Every live instance's resolved parameters, by node id.
     *
     * A snapshot rather than a stream: the readout is throttled, and a value the editor shows moving
     * is worth far more than one it shows exactly.
     */
    liveParameters(): Record<string, Record<string, number>>;
    /**
     * Writes one parameter on one live instance.
     *
     * Takes effect on the next frame with nothing torn down, which is what lets a value be dragged
     * while watching what it does. A bound parameter is resolved from its binding every frame, so
     * writing one sets an initial condition the binding then moves away from.
     */
    setNodeParameter(nodeId: string, parameter: string, value: number): boolean;
    /** Replaces what drives one live instance's parameters. No teardown. */
    setNodeBindings(nodeId: string, bindings: readonly ParameterBinding[]): boolean;
    /** Select a fresh performance, optionally of a specific composition in the Lab. */
    newScene(compositionId?: string, transition?: Transition): boolean;
    migration(): ReturnType<typeof migrationReadout> | undefined;
    minimumSeconds(): number;
    playAnswer(choices?: Variation, seconds?: number): boolean;
    variation(): Variation;
    axes(): Composition['axes'];
    vary(axis: string, value: string, passage: Passage): boolean;
    /** Replaces the resolvable asset set. Takes effect on the next rebuild. */
    setAssets(ids: readonly string[]): void;
    /** Uploads a loaded asset image so the graph can bind it. */
    uploadAsset(assetId: string, kind: 'album-art' | 'mask', image: HTMLImageElement): void;
    availableAssets(): readonly string[];
    /** Ids of the active plugins, for the diagnostics overlay. */
    activePluginIds(): string[];
    /** Instance ids in graph order, for the diagnostics overlay's disable controls. */
    activeInstanceIds(): string[];
    /** Every resource the graph allocates, so an intermediate one can be inspected. */
    resourceIds(): string[];
    /** Graph edges as `from -> to`, feedback marked. */
    edgeSummary(): string[];
    gpuCapabilities(): {
        floatRenderTargets: boolean;
        maxTextureSize: number;
        maxPixelRatio: number;
        contextLost: boolean;
    };
    renderSize(): { width: number; height: number };
    estimatedTextureBytes(): number;
    themeId(): string;
    /** Layers the compositor is blending, for the diagnostics overlay. */
    layerCount(): number;
    /** Visible material producers participating before final post-processing. */
    materialBranchCount(): number;
    /** Audio-bound parameters also receiving concurrent slow modulation. */
    activeModulatorCount(): number;
    /**
     * Gain of each cycle in the live scene, as the diagnostics overlay reports it.
     *
     * This was `persistence()`, reporting the kernel accumulation's survival and punch. There is no
     * kernel accumulation (ADR-0013), and the question it was standing in for — how long does this
     * scene remember — is now answered per loop, by the product of the gains around it.
     */
    loopGains(): readonly number[];
    resize(): void;
    dispose(): void;
}

export type RendererFailure =
    | 'no-webgl2'
    | 'no-float-render-targets'
    | 'invalid-scene';

export type RendererResult =
    | { ok: true; renderer: Renderer }
    | { ok: false; failure: RendererFailure; detail?: string };

export interface RendererOptions {
    compositionId?: string;
    entropy?: string;
    profile: QualityProfile;
    /**
     * Asset ids currently resolvable, for plugins declaring `requiredAssets`. An empty list is normal
     * and is what keeps artwork and masks optional rather than required.
     */
    assets?: readonly string[];
}

export function createRenderer(canvas: HTMLCanvasElement, options: RendererOptions): RendererResult {
    const device = createDevice(canvas);
    if (!device) {
        return { ok: false, failure: 'no-webgl2' };
    }

    if (!device.capabilities.floatRenderTargets) {
        device.dispose();
        return { ok: false, failure: 'no-float-render-targets' };
    }

    const registry = createM1Registry();
    const categories = new Set(registry.all().map((definition) => definition.category));
    const themes = satisfiableThemes(categories);
    let assetIds: readonly string[] = options.assets ?? [];
    const entropy = options.entropy ?? freshSceneEntropy();
    let selection = selectComposition(COMPOSITIONS, entropy, undefined, options.compositionId);
    let gestures = restingGesture;
    let variation = arrange(selection.composition.axes ?? {}, entropy);
    let document = selection.composition.score(entropy, 'opening', variation);
    const initial = resolveAuthoredScene(document, registry, { requireSceneState: true });
    if (!initial.ok) {
        device.dispose();
        return { ok: false, failure: 'invalid-scene', detail: initial.problems.map(p => p.detail).join(', ') };
    }

    const runtime = createRuntime(device, PRESENT_SHADER_ID);
    device.registerShader(PRESENT_SHADER);

    let scene = initial.scene;
    let instances = instantiate(
        device,
        scene.graph,
        scene.bindings,
        [],
        scene.parameters,
        scene.entropy,
        scene.seeds,
    ).instances;
    let layers = selectKernelInputs(layersForGraph(scene.graph), scene.kernel.compositeInputs);
    let crossfades: readonly Crossfade[] = [];
    let migration: Migration | undefined;
    let instruments = new Map<string, Instrument>();
    let sequence = 0;
    let lastCycles: Cycles | undefined;
    let passageDuration = 0;
    let passageProgress = 1;
    runtime.setGraph(scene.graph, instances);
    let clearSceneHistory = true;

    let lostHandled = false;

    /**
     * The compositor's own parameter state, advanced each frame exactly as a plugin instance's is.
     *
     * Held here rather than inside the runtime because it belongs to the scene: a new scene draws a
     * new colour scheme, and these are the values grading it.
     */
    let gradeParameters: Record<string, number> = { ...scene.kernel.gradeParameters };
    /** Authored choice for the otherwise theme/entropy-derived scheme. */
    let paletteOverride: ResolvedKernel['palette'] = scene.kernel.palette;
    let basePalette: ScenePalette = drawPalette();

    /** The document in control of the graph, if any. Undefined while the scheduler owns the scene. */
    let held = false;
    /** Why the last document did not resolve. Reported rather than logged, so the editor can show it. */
    let sceneProblems: AuthoredProblem[] = [];
    /** What drives the grade. A document may replace these exactly as it replaces a plugin's. */
    let gradeBindings: readonly ParameterBinding[] = scene.kernel.gradeBindings;
    let layerOverrides: Record<string, LayerOverride> | undefined = scene.kernel.layers;

    function colourStrength(): number {
        return paletteOverride?.strength ?? themes.find(t => t.id === scene.themeId)?.colorPolicy?.strength ?? 0.75;
    }

    /**
     * Which family of schemes the theme's colour policy admits.
     *
     * Section 16 gives a theme a colour source, and it was recorded and unread. A policy naming
     * complementary colour should not draw the same schemes as one naming a curated palette.
     */
    function paletteCharacter(): PaletteCharacter | undefined {
        switch (themes.find(t => t.id === scene.themeId)?.colorPolicy?.source) {
            case 'complementary':
                return 'high-contrast';
            case 'curated':
                return 'hue-anchored';
            case 'album-palette':
                // Artwork brings its own colour, so the scheme around it stays dark and lets it read.
                return 'dark-dominant';
            default:
                return undefined;
        }
    }

    function drawPalette(): ScenePalette {
        const selected = paletteOverride?.id
            ? CURATED_PALETTES.find((palette) => palette.id === paletteOverride?.id)
            : undefined;

        if (selected) {
            return scenePaletteFrom(selected, colourStrength(), 4);
        }

        return buildScenePalette(
            scene.entropy,
            colourStrength(),
            4,
            paletteCharacter(),
        );
    }

    // Last clock seen, so a retirement triggered by a rebuild can be given real playback context.
    let lastClock: PlaybackClock = {
        trackId: null,
        playbackTime: 0,
        duration: 0,
        state: 'idle',
        generation: 0,
    };

    function sizeCanvas(): void {
        // Re-read rather than taken from the capabilities snapshot, which is captured once when the
        // device is created. Moving the window to a display with a different pixel density, or
        // zooming, changes `devicePixelRatio` and fires a resize — which then recomputed the backing
        // store at the ratio from session start and rendered soft for the rest of the session.
        const ratio = Math.min(
            MAX_PIXEL_RATIO,
            typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
        );
        const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
        const height = Math.max(1, Math.round(canvas.clientHeight * ratio));

        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
    }

    sizeCanvas();

    // Bound after the capability guards above, so the closures below need no further narrowing.
    const activeDevice: Device = device;

    const retiring: { active: ActiveInstance; retirement: Retirement }[] = [];

    const retiringLayers = (): VisualLayer[] => retiring.flatMap((entry) => {
        if (!entry.active.node.definition.temporalCombine) {
            return [];
        }
        const combine = entry.active.node.definition.temporalCombine;
        const id = entry.active.node.outputs[combine.output];
        const resource = entry.active.node.outputs[combine.displayOutput ?? combine.output];
        return [createLayer(id, resource, {
            order: 1000,
            blendMode: 'screen',
            // The paired crossfade already supplies this image's outgoing weight.
            opacity: 1,
            feedbackParticipation: retirementFeedbackParticipation(entry.retirement),
        })];
    });

    // Both scheduled and held documents take this path. A rejected edit leaves the last
    // good graph, its controls and the current scheduler position untouched.
    function applyDocument(next: AuthoredScene, hold: boolean, answerSeconds = 0, swapping = false): boolean {
        const resolved = resolveAuthoredScene(next, registry, { requireSceneState: true });
        if (!resolved.ok) {
            sceneProblems = resolved.problems;
            return false;
        }
        const built = resolved.scene;
        const changed = scene.graph.resourceNamespace !== built.graph.resourceNamespace;
        const rebuilt = instantiate(
            activeDevice, built.graph, built.bindings, instances, built.parameters,
            built.entropy, built.seeds, scene.parameters,
        );

        // A new donor or exchange shader may take several frames to link.
        // The device caches its program. Keep the current instruments playing
        // until the new wiring can draw its very first frame.
        if (swapping && activeDevice.pendingShaderCount()) {
            for (const entry of rebuilt.instances) {
                if (!instances.some(current => current.instance === entry.instance)) entry.instance.destroy();
            }
            return false;
        }

        // One outgoing graph at most, including when New scene is pressed repeatedly
        // while paused. An in-place edit must never draw over a replacement's targets.
        if (changed) {
            for (const entry of retiring) entry.active.instance.destroy();
            retiring.length = 0;
        }
        for (const departing of rebuilt.retired) {
            const policy = departing.node.definition.deactivationPolicy ?? 'immediate';
            departing.instance.deactivate({ policy, clock: lastClock });
            const retirement = beginRetirement(departing.instanceId, policy);
            if (changed && !isRetired(retirement) && lastClock.state === 'playing') {
                retiring.push({ active: departing, retirement });
            } else {
                departing.instance.destroy();
            }
        }

        passageDuration = answerSeconds;
        passageProgress = answerSeconds > 0 ? 0 : 1;
        if (changed || hold) {
            migration = undefined;
            instruments.clear();
            lastCycles = undefined;
        }
        const previousLayers = layers;
        const previous = new Map(instances.map(entry => [entry.instanceId, entry]));
        instances = rebuilt.instances;
        for (const active of instances) {
            const prior = previous.get(active.instanceId);
            active.opening = answerSeconds > 0 && prior && prior.instance === active.instance
                ? { parameters: prior.parameters, bindings: prior.bindings ?? prior.node.definition.defaultBindings ?? [] }
                : undefined;
        }
        scene = built;
        document = next;
        held = hold;
        sceneProblems = [];
        layers = selectKernelInputs(layersForGraph(scene.graph), scene.kernel.compositeInputs);
        if (changed) {
            crossfades = retiring.length ? crossfadesBetween(previousLayers, layers) : [];
            clearSceneHistory = true;
        }
        runtime.setGraph(scene.graph, instances);
        paletteOverride = scene.kernel.palette;
        basePalette = drawPalette();
        gradeParameters = { ...scene.kernel.gradeParameters };
        gradeBindings = scene.kernel.gradeBindings;
        layerOverrides = scene.kernel.layers;
        return true;
    }

    function play(compositionId?: string, transition?: Transition): boolean {
        const token = freshSceneEntropy();
        const next = selectComposition(COMPOSITIONS, token, selection, compositionId, transition?.preferred);
        const choices = arrange(next.composition.axes ?? {}, token, transition?.pins);
        const score = next.composition.score(token, 'opening', choices);
        if (transition) {
            if (!migration) {
                migration = settledScore({ piece: selection.composition.id, document, prefix: '' });
                instruments = migrationGraph(migration).instruments;
            }
            migration = redirect(migration, {
                piece: next.composition.id, document: score, prefix: `take${++sequence}_`,
            }, transition.reason ?? 'Long passage');
        } else if (!applyDocument(score, false)) return false;
        variation = choices;
        selection = next;
        return true;
    }

    function install(next: Migration, seconds = 0) {
        const built = migrationGraph(next);
        if (!applyDocument(built.document, false, seconds, true)) return false;
        migration = next;
        instruments = built.instruments;
        return true;
    }

    function rescore(passage: Passage, choices: Variation, seconds = 0) {
        if (held) return false;
        const seed = migration?.target.document.entropy ?? scene.entropy;
        const score = selection.composition.score(seed, passage, choices);
        if (!migration) return applyDocument(score, false, seconds);
        const next = settledScore({ ...migration.target, document: score }, migration.namespace);
        return install(next, seconds);
    }

    return {
        ok: true,
        renderer: {
            renderFrame(frame) {
                // Section 21.3: nothing renders when suspended, at the ladder's floor or page-hidden.
                if (frame.profile.suspended) {
                    return { passesExecuted: 0, targetsAllocated: 0, skippedPasses: 0, suppressedPlugins: 0, pendingShaders: 0 };
                }

                if (device.isLost()) {
                    // Rebuild once per loss. Plugin and asset metadata is retained, so the scene
                    // reappears rather than needing reassembly.
                    if (!lostHandled) {
                        lostHandled = true;
                        runtime.reinitialize();
                        device.registerShader(PRESENT_SHADER);
                    }
                    return { passesExecuted: 0, targetsAllocated: 0, skippedPasses: 0, suppressedPlugins: 0, pendingShaders: 0 };
                }

                lostHandled = false;
                lastClock = frame.clock;
                sizeCanvas();

                // Frozen-aware, so a retirement holds mid-drain while the track is paused rather than
                // completing invisibly.
                // Keep the outgoing graph visible until incoming programs have linked.
                const fadeDelta = device.pendingShaderCount() ? 0 : frame.deltaSeconds;
                if (frame.cycles) lastCycles = frame.cycles;
                if (migration && !frame.profile.reducedMotion && !frame.controls?.freezeMutations) {
                    const next = advanceMigration(migration, fadeDelta, frame.shift);
                    if (needsRewire(migration, next)) install(next);
                    else migration = next;
                }
                for (let index = retiring.length - 1; index >= 0; index -= 1) {
                    const entry = retiring[index];
                    entry.retirement = advanceRetirement(entry.retirement, fadeDelta);

                    if (isRetired(entry.retirement)) {
                        entry.active.instance.destroy();
                        retiring.splice(index, 1);
                    }
                }

                // Overridden before anything reads them, so a pinned blend mode or opacity reaches the
                // feedback weighting below as well as the composite.
                const composedLayers = applyLayerOverrides(
                    [...layers, ...retiringLayers()],
                    layerOverrides,
                );

                // A frozen clock passes zero delta, so a transition holds mid-fade rather than
                // completing while paused.
                crossfades = crossfades
                    .map((crossfade) => advanceCrossfade(crossfade, fadeDelta))
                    .filter((crossfade) => !isCrossfadeComplete(crossfade));

                if (passageDuration > 0) passageProgress = Math.min(1, passageProgress + fadeDelta / passageDuration);
                if (frame.clearTransients) gestures = restingGesture;
                const step = frame.controls ? simulationDelta(frame.controls, frame.deltaSeconds) : frame.deltaSeconds;
                gestures = advanceGestures(
                    gestures, frame.features.continuous, frame.profile.reducedMotion ? 0 : step,
                    frame.features.events.onset,
                );
                const features = { ...frame.features, gestures: gestureValues(gestures) };
                gradeParameters = resolveParameters(
                    gradeParameters,
                    gradeBindings,
                    features,
                    frame.deltaSeconds,
                );
                const drift = driftTime(gestures);
                const grade = modulateParameters(
                    gradeParameters,
                    gradeBindings,
                    drift,
                    frame.features.continuous.transient,
                    0,
                );

                if (migration) grade.exposure = exposure(migration);
                const stats = runtime.renderFrame({
                    drift,
                    clock: frame.clock,
                    features,
                    morph: migration && lastCycles ? migrationMorph(migration, instruments, lastCycles)
                        : frame.cycles ? morphology(selection.composition.id, frame.cycles) : undefined,
                    passageProgress,
                    deltaSeconds: frame.deltaSeconds,
                    qualityScale: frame.profile.renderScale,
                    renderWidth: canvas.width,
                    renderHeight: canvas.height,
                    layers: composedLayers,
                    crossfades,
                    // Walked along the scheme's own colours by the integrated drift, rather than
                    // hue-rotated: rotating a designed palette destroys the relationships that made
                    // it designed within a few seconds.
                    palette: driftPalette(basePalette, grade.hueDrift ?? 0),
                    grade,
                    // A seek or a new track lands on unrelated material; keeping the old image in the
                    // scene's historical slots would drag the previous passage across the new one.
                    clearHistory: frame.clearTransients || clearSceneHistory,
                    clearTransients: frame.clearTransients,
                    controls: frame.controls,
                    muted: scene.muted,
                    profile: frame.profile,
                    retiring: retiring.map((entry) => ({
                        active: entry.active,
                        opacity: retirementOpacity(entry.retirement),
                        emitting: entry.retirement.emitting,
                    })),
                });
                clearSceneHistory = false;
                return stats;
            },

            problems() {
                return [
                    ...device.shaderErrors().map((error) => `${error.id}: ${error.message}`),
                    ...sceneProblems.map((problem) => problem.detail),
                ];
            },

            setAuthoredScene(document) {
                applyDocument(document, true);
                return sceneProblems;
            },

            clearAuthoredScene() {
                return play();
            },

            authoredScene() {
                return held ? document : undefined;
            },

            captureCurrentScene() {
                // Make inherited controls explicit so the editor can change a binding or
                // export the graph without losing its grade, positions or pinned seeds.
                return {
                    ...document,
                    nodes: document.nodes.map(node => ({
                        ...node, seed: scene.seeds[node.id],
                        parameters: { ...(node.id.startsWith('exchange-')
                            ? instances.find(entry => entry.instanceId === node.id)?.drawn ?? scene.parameters[node.id]
                            : scene.parameters[node.id]) },
                        bindings: [...(scene.bindings.find(b => b.instanceId === node.id)?.bindings ?? [])],
                    })),
                };
            },

            sceneProblems() {
                return sceneProblems;
            },

            liveParameters() {
                return Object.fromEntries(
                    instances.map((entry) => [entry.instanceId, { ...(entry.drawn ?? entry.parameters) }]),
                );
            },

            setNodeParameter(nodeId, parameter, value) {
                const entry = instances.find((candidate) => candidate.instanceId === nodeId);
                if (!entry || !Number.isFinite(value)) {
                    return false;
                }

                // Written to the live instance, the scene record and the document at once, so what is
                // rendering, what a rebuild would restore, and what an export would contain do not
                // drift apart.
                entry.parameters = { ...entry.parameters, [parameter]: value };
                scene = {
                    ...scene,
                    parameters: {
                        ...scene.parameters,
                        [nodeId]: { ...scene.parameters[nodeId], [parameter]: value },
                    },
                };

                document = setParameter(document, nodeId, parameter, value);
                return true;
            },

            setNodeBindings(nodeId, bindings) {
                const entry = instances.find((candidate) => candidate.instanceId === nodeId);
                if (!entry) {
                    return false;
                }

                const next = [...bindings];
                entry.bindings = next;
                scene = {
                    ...scene,
                    bindings: scene.bindings.map((candidate) => (
                        candidate.instanceId === nodeId
                            ? { ...candidate, bindings: next }
                            : candidate
                    )),
                };

                document = {
                    ...document,
                    nodes: document.nodes.map(node => node.id === nodeId ? { ...node, bindings: next } : node),
                };
                return true;
            },

            newScene(compositionId, transition) {
                return !held && play(compositionId, transition);
            },

            migration() {
                return migration && travelling(migration) ? migrationReadout(migration) : undefined;
            },

            minimumSeconds() {
                return selection.composition.minimumSeconds;
            },

            axes: () => selection.composition.axes,

            variation() {
                return variation;
            },

            vary(axis, value, passage) {
                const piece = selection.composition;
                if (held || !piece.axes?.[axis]?.includes(value)) return false;
                const choices = { ...variation, [axis]: value };
                if (!rescore(passage, choices)) return false;
                variation = choices;
                return true;
            },

            playAnswer(choices = variation, seconds = 5) {
                // Same entropy, same node identities. Integrators, particles, terrain
                // and history continue from the frame the accent landed on.
                if (!rescore('answer', choices, seconds)) return false;
                variation = choices;
                return true;
            },

            layerCount() {
                return layers.length;
            },

            materialBranchCount() {
                return scene.nodes.filter(({ definition }) =>
                    definition.category !== 'postprocess'
                    && definition.outputs.some((port) => port.type === 'color-texture')).length;
            },

            activeModulatorCount() {
                return scene.bindings.reduce(
                    (total, entry) => total + entry.bindings.length,
                    0,
                );
            },

            loopGains() {
                // An authored constant or narrower range replaces the plugin's default
                // binding. Report the ceiling of the feedback loop actually in play.
                const nodes = instances.map(({ node, bindings }) => ({
                    ...node, definition: { ...node.definition, defaultBindings: bindings && [...bindings] },
                }));
                return graphCycles(nodes, scene.wired.edges, scene.parameters)
                    .map((cycle) => cycle.gain);
            },

            setAssets(ids) {
                assetIds = ids;
            },

            uploadAsset(assetId, kind, image) {
                const resource = assetResourceId(assetId);
                device.uploadAssetTexture(resource, image);

                // The same uploaded artwork may also feed a mask port in an edited graph.
                if (kind === 'album-art') {
                    device.uploadAssetTexture(assetResourceId(`${assetId}#stencil`), image);
                }
            },

            availableAssets() {
                return assetIds;
            },

            activePluginIds() {
                return scene.nodes.map(node => node.definition.id);
            },

            activeInstanceIds() {
                return scene.graph.order.map((node) => node.instanceId);
            },

            resourceIds() {
                return scene.graph.resources.map((resource) => resource.id);
            },

            edgeSummary() {
                return [
                    ...scene.wired.edges.map((edge) =>
                        `${edge.from.instanceId}.${edge.from.port} -> ${edge.to.instanceId}.${edge.to.port}`
                        + (edge.feedback ? ' (feedback)' : '')),
                    ...scene.wired.assetBindings.map((binding) =>
                        `${binding.resource} -> ${binding.instanceId}.${binding.port} (asset)`),
                ];
            },

            gpuCapabilities() {
                return {
                    floatRenderTargets: device.capabilities.floatRenderTargets,
                    maxTextureSize: device.capabilities.maxTextureSize,
                    maxPixelRatio: device.capabilities.maxPixelRatio,
                    contextLost: device.isLost(),
                };
            },

            renderSize() {
                return { width: canvas.width, height: canvas.height };
            },

            estimatedTextureBytes() {
                // Half-float RGBA is eight bytes per pixel, summed over the targets the plan actually
                // allocates. This charged every resource the full canvas, which overstates every
                // field, mask and depth texture — `RESOURCE_SIZING` puts those at half resolution or
                // smaller, so the figure ran high by roughly the share of a scene that is not colour.
                // Asking the planner rather than re-deriving the sizing keeps one implementation of
                // it; a ping-ponged resource contributes both its slots because the planner emits
                // both. Reported at full quality, which is what a memory ceiling should be.
                return planTargets(scene.graph, canvas.width, canvas.height, 1, 0, 1,
                    undefined, layers.map(layer => layer.color))
                    .targets.reduce((total, target) => total + target.width * target.height * 8, 0);
            },

            themeId() {
                return held ? scene.themeId ?? 'custom' : selection.composition.id;
            },

            resize() {
                sizeCanvas();
            },

            dispose() {
                // Retiring instances are the renderer's, not the runtime's, so `runtime.dispose()`
                // never reached them. Closing the modal mid-drain skipped `destroy()` on every plugin
                // still finishing its retirement, and anything they owned outside the GL device
                // outlived the visualizer.
                for (const entry of retiring) {
                    entry.active.instance.destroy();
                }
                retiring.length = 0;

                runtime.dispose();
                device.dispose();
            },
        },
    };
}

/**
 * Builds the active instance list for a graph, reusing any previous instance whose id and plugin are
 * unchanged.
 *
 * Reuse is what makes incremental mutation meaningful: swapping one plugin must not reset the particle
 * state, feedback accumulation, or smoothed parameters of every other plugin in the scene.
 */
function instantiate(
    device: Device,
    graph: CompiledGraph,
    bindings: readonly DistributedBinding[],
    previous: readonly ActiveInstance[] = [],
    overrides: Record<string, Record<string, number>> = {},
    sceneEntropy = '',
    /** Identities the document has pinned. Anything absent is derived from the scene entropy. */
    seeds: Readonly<Record<string, number>> = {},
    previousParameters: Record<string, Record<string, number>> = {},
): { instances: ActiveInstance[]; retired: ActiveInstance[] } {
    const reusable = new Map(previous.map((entry) => [entry.instanceId, entry]));
    const kept = new Set<string>();

    const instances = graph.order.map((node) => {
        const definition = node.definition;
        const existing = reusable.get(node.instanceId);

        if (
            existing
            && existing.seed === seeds[node.instanceId]
            && existing.node.definition.id === definition.id
            && Object.entries(node.outputs).every(([port, resource]) => existing.node.outputs[port] === resource)
            && Object.keys(existing.node.outputs).length === Object.keys(node.outputs).length
        ) {
            kept.add(node.instanceId);
            // An unrelated edit preserves smoothing. A changed knob (including an
            // imported document with the same entropy) must reach the live instance.
            const parameters = { ...existing.parameters };
            for (const [name, value] of Object.entries(overrides[node.instanceId] ?? {})) {
                if (previousParameters[node.instanceId]?.[name] !== value) parameters[name] = value;
            }
            return {
                ...existing,
                parameters,
                node,
                bindings: bindingsFor(bindings, node.instanceId, definition),
            };
        }

        return createInstance(
            device,
            node,
            definition,
            bindings,
            overrides[node.instanceId],
            seeds[node.instanceId] ?? instanceSeed(sceneEntropy, node.instanceId),
        );
    });

    return {
        instances,
        retired: previous.filter((entry) => !kept.has(entry.instanceId)),
    };
}

function createInstance(
    device: Device,
    node: CompiledGraph['order'][number],
    definition: CompiledGraph['order'][number]['definition'],
    bindings: readonly DistributedBinding[],
    overrides: Record<string, number> = {},
    seed = 0,
): ActiveInstance {
    {
        const instance = definition.create({
            instanceId: node.instanceId,
            seed,
            outputs: node.outputs,
            registerShader: (source) => device.registerShader(source),
        });

        void instance.initialize();
        instance.activate({
            clock: { trackId: null, playbackTime: 0, duration: 0, state: 'idle', generation: 0 },
            parameters: definition.parameters ?? {},
        });

        return {
            instanceId: node.instanceId,
            seed,
            instance,
            node,
            parameters: { ...(definition.parameters ?? {}), ...overrides },
            // Keep each instance's authored musical role, even when a plugin is used twice.
            bindings: bindingsFor(bindings, node.instanceId, definition),
        };
    }
}

/**
 * The bindings for one instance, falling back to what its plugin ships.
 *
 * Matched by instance, so two instances of one definition hold the two distinct assignments
 * distribution made for them. Matched by definition, both read the first entry and moved together.
 */
function bindingsFor(
    distributed: readonly DistributedBinding[],
    instanceId: string,
    definition: VisualPluginDefinition,
): readonly ParameterBinding[] | undefined {
    return distributed.find((entry) => entry.instanceId === instanceId)?.bindings
        ?? definition.defaultBindings;
}
