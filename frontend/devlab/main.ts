/**
 * Drives the visualizer kernel against a local file, with no player around it.
 *
 * The real surface reaches the kernel through the playback engine, an HLS switch, a React modal, and
 * an availability gate. None of those are what you are looking at when you are judging whether the
 * picture moves, and all of them are in the way of changing a constant and reloading.
 */

import { createConductor } from '../src/visualizer/core/conductor';
import { startKernel, type KernelHandle, type KernelReadout } from '../src/visualizer/host/kernel-loop';
import { createDiagnosticsControls, type DiagnosticsControls } from '../src/visualizer/core/diagnostics';
import { collectFaults } from '../src/visualizer/core/fallback';
import { KERNEL_STAGES } from '../src/visualizer/host/runtime';
import GraphEditorDock from '../src/visualizer/ui/editor/GraphEditorDock';
import { COMPOSITIONS } from '../src/visualizer/plugins/compositions';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

const TRACKS = Object.entries(
    import.meta.glob('./audio/*.ogg', { eager: true, query: '?url', import: 'default' }),
).map(([path, url]) => ({
    id: path.replace(/^\.\/audio\//, '').replace(/\.ogg$/, ''),
    url: url as string,
})).sort((a, b) => a.id.localeCompare(b.id));

const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const player = document.querySelector<HTMLAudioElement>('#player')!;
const trackSelect = document.querySelector<HTMLSelectElement>('#track')!;
const compositeList = document.querySelector<HTMLDListElement>('#composite')!;
const meterList = document.querySelector<HTMLDivElement>('#meters')!;
const pluginList = document.querySelector<HTMLUListElement>('#plugins')!;
const problemList = document.querySelector<HTMLUListElement>('#problems')!;
const editorContainer = document.querySelector<HTMLDivElement>('#editor-root')!;
const editorToggle = document.querySelector<HTMLButtonElement>('#editor-toggle')!;
const freezeButton = document.querySelector<HTMLButtonElement>('#freeze')!;
const editorRoot = createRoot(editorContainer);

/**
 * Artwork for the image-dream family, which otherwise never activates here.
 *
 * A mask PNG stands in for a cover: the album-art plugins want a colour texture and do not care where
 * it came from. Same origin, so no CORS dance.
 */
const ARTWORK_SRC = '/masks/elvish-star.png';

const inspectSelect = document.querySelector<HTMLSelectElement>('#inspect')!;
const composition = document.querySelector<HTMLSelectElement>('#composition')!;
const newScene = document.querySelector<HTMLButtonElement>('#new-scene')!;
const answer = document.querySelector<HTMLButtonElement>('#answer')!;
const variation = document.querySelector<HTMLElement>('#variation')!;
composition.add(new Option('Shuffle', ''));
composition.add(new Option('Editing graph', 'custom'));
composition.options[1].disabled = true;
for (const piece of COMPOSITIONS) composition.add(new Option(piece.title, piece.id));
composition.addEventListener('change', () => handle?.newScene(composition.value || undefined));
answer.addEventListener('click', () => handle?.playAnswer());

let handle: KernelHandle | undefined;
let artwork = false;
let reducedMotion = false;
let controls: DiagnosticsControls = createDiagnosticsControls();
let latestReadout: KernelReadout | undefined;
let editorOpen = false;
let studioEditorOpen = true;
let performing = true;
let studioControls = controls;
let lastEditorRender = 0;

const EDITOR_READOUT_INTERVAL_MS = 50;

for (const track of TRACKS) {
    const option = document.createElement('option');
    option.value = track.id;
    option.textContent = track.id;
    trackSelect.append(option);
}

// A fresh Lab opens as a listening surface. Local music is optional.
if (TRACKS.some(track => track.id === 'parallax')) trackSelect.value = 'parallax';
composition.value = 'orrery';
const performanceButton = document.querySelector<HTMLButtonElement>('#performance')!;
const studioButton = document.querySelector<HTMLButtonElement>('#studio')!;

function switchMode(next: boolean) {
    if (performing === next || handle?.authoredScene()) return;
    if (next) {
        studioEditorOpen = editorOpen;
        studioControls = controls;
    }
    performing = next;
    document.body.dataset.mode = next ? 'performance' : 'studio';
    performanceButton.setAttribute('aria-pressed', String(next));
    studioButton.setAttribute('aria-pressed', String(!next));
    setEditorOpen(false);
    applyControls(next ? createDiagnosticsControls() : studioControls);
    handle?.setConductor(next ? createConductor() : undefined);
    if (!next) setEditorOpen(studioEditorOpen);
}
performanceButton.onclick = () => switchMode(true);
studioButton.onclick = () => switchMode(false);

const now = document.querySelector('#now')!;
const passage = document.querySelector('#passage')!;
const cue = document.querySelector('#cue')!;
const waiting = document.querySelector('#waiting')!;
const warning = document.querySelector('#live-warning')!;

function meters(id: string, labels: string[]) {
    const group = document.querySelector(id)!;
    return labels.map(label => {
        const meter = document.createElement('div');
        meter.className = 'meter';
        const name = document.createElement('span');
        name.textContent = label;
        const bar = document.createElement('i');
        meter.append(name, bar);
        group.append(meter);
        return (value: number) => bar.style.setProperty('--v', Math.min(100, value * 100) + '%');
    });
}
const [harmony, texture, rhythm] = meters('#shift', ['Harmony', 'Texture', 'Rhythm']);
const [shape, depth, dye, camera, focus, tide, light] = meters('#cycles', [
    'Shape', 'Depth', 'Color', 'Orbit', 'Focus', 'Tide', 'Light',
]);

function showPerformance({ direction, scene, renderFailure, render, contextState, flatlined }: KernelReadout) {
    warning.textContent = renderFailure ?? render?.problems[0]
        ?? (flatlined || contextState === 'failed' ? 'Audio analysis unavailable' : '');
    if (!direction || !scene) return;
    const { cycles, shift, last, pending } = direction;
    const title = COMPOSITIONS.find(item => item.id === scene.themeId)?.title ?? scene.themeId;
    const route = scene.migration;
    const subject = COMPOSITIONS.find(item => item.id === route?.subject)?.title;
    now.textContent = subject && subject !== title ? subject + ' → ' + title : title;
    passage.textContent = route
        ? Math.round(100 * route.progress) + '% · ' + (route.active.join(' · ') || 'settling')
        : scene.passage === 'answer' ? 'Second passage' : 'Opening';
    const description = last
        ? [Math.floor(last.time / 60), String(Math.floor(last.time % 60)).padStart(2, '0')].join(':')
            + ' · ' + last.reason + ' · ' + (last.kind === 'answer' ? 'Second passage' : 'Moving toward ' + title)
        : 'Listening for a sustained change';
    if (cue.textContent !== description) cue.textContent = description;
    waiting.textContent = reducedMotion ? 'Reduced motion' : pending ? pending + ' · waiting for an accent' : '';
    harmony(shift.harmony);
    texture(shift.texture);
    rhythm(shift.rhythm);
    shape(0.5 + 0.5 * Math.sin(2 * Math.PI * cycles.shape));
    depth(0.5 + 0.5 * Math.sin(2 * Math.PI * cycles.depth));
    dye(0.5 + 0.5 * Math.sin(2 * Math.PI * cycles.dye));
    camera(0.5 + 0.5 * Math.sin(2 * Math.PI * cycles.orbit));
    focus(0.5 - 0.5 * Math.cos(2 * Math.PI * cycles.focus));
    tide(0.5 - 0.5 * Math.cos(2 * Math.PI * cycles.tide));
    light(0.5 - 0.5 * Math.cos(2 * Math.PI * cycles.light));
}

/**
 * Starts the kernel. Must be called from inside a user gesture.
 *
 * `acquireTap` constructs the AudioContext, and a context constructed without a gesture starts
 * suspended. Because `createMediaElementSource` reroutes the element through that context, a
 * suspended one does not merely mean silence — the element never advances, so the playback clock
 * never leaves `paused`, the loop passes zero delta, and every feature sits at zero while the
 * renderer carries on. That reads as "the visualizer works and the music does nothing".
 */
function restart(): void {
    const held = handle?.authoredScene();
    handle?.stop();
    controls = { ...controls, authoring: !!held };

    const track = TRACKS.find((entry) => entry.id === trackSelect.value) ?? TRACKS[0];
    if (!track) {
        problemList.innerHTML = '<li class="warn">No audio in devlab/audio.</li>';
        warning.textContent = 'No audio in devlab/audio.';
        return;
    }

    if (!player.src.endsWith(track.url)) {
        player.src = track.url;
    }

    handle = startKernel({
        element: player,
        canvas,
        initialComposition: composition.value || undefined,
        trackId: track.id,
        trackDurationSeconds: player.duration || 0,
        prefersReducedMotion: reducedMotion,
        artworkSrc: artwork ? ARTWORK_SRC : undefined,
        // Every frame. The meters are the instrument here, so they must not add stutter of their own.
        readoutHz: 60,
        onReadout: render,
    });

    if (held) handle.setAuthoredScene(held);
    handle.setControls(controls);
    if (performing) handle.setConductor(createConductor());
}

function applyControls(next: DiagnosticsControls): void {
    controls = next;
    handle?.setControls(controls);
    freezeButton.setAttribute('aria-pressed', String(controls.freezeMutations));
    inspectSelect.value = controls.inspectResource ?? '';

    if (latestReadout) {
        renderEditor(latestReadout, true);
    }
}

function setEditorOpen(open: boolean): void {
    editorOpen = open;
    editorContainer.hidden = !open;
    editorToggle.setAttribute('aria-pressed', String(open));

    if (open && latestReadout) {
        renderEditor(latestReadout, true);
    }
}

function renderEditor(readout: KernelReadout, force = false): void {
    if (!editorOpen) {
        return;
    }

    const now = performance.now();
    if (!force && now - lastEditorRender < EDITOR_READOUT_INTERVAL_MS) {
        return;
    }
    lastEditorRender = now;

    const faults = collectFaults({
        webgl2Available: readout.renderFailure !== 'no-webgl2',
        floatRenderTargets: readout.gpu?.floatRenderTargets
            ?? readout.renderFailure !== 'no-float-render-targets',
        contextLost: readout.gpu?.contextLost ?? false,
        shaderErrorCount: readout.render?.problems.length ?? 0,
        analysisFlatlined: readout.flatlined,
        audioContextState: readout.contextState,
        graphValid: readout.renderFailure !== 'invalid-scene',
        canvasWidth: canvas.clientWidth || 1,
        canvasHeight: canvas.clientHeight || 1,
        performanceSuspended: readout.performance?.profile.suspended ?? false,
        prefersReducedMotion: reducedMotion,
    });

    editorRoot.render(createElement(GraphEditorDock, {
        readout,
        faults,
        controls,
        onControls: applyControls,
        handle,
        onClose: () => setEditorOpen(false),
    }));
}

function sizeCanvas(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
}

const METERS = [
    'rms', 'bass', 'mid', 'treble',
    'bassExcite', 'midExcite', 'trebleExcite',
    'spectralCentroid', 'beatPhase',
] as const;

let visibleAxes: string | undefined;
function showVariation(scene: KernelReadout['scene']): void {
    const piece = scene?.variation && COMPOSITIONS.find(item => item.id === scene.themeId);
    variation.hidden = !piece?.axes;
    if (!piece?.axes || !scene?.variation) return;
    if (visibleAxes !== piece.id) {
        visibleAxes = piece.id;
        const controls = Object.entries(piece.axes).map(([axis, values]) => {
            const label = document.createElement('label');
            const select = document.createElement('select');
            select.name = axis;
            for (const value of values) select.add(new Option(value.replace(/-/g, ' '), value));
            select.addEventListener('change', () => handle?.vary(axis, select.value));
            label.append(axis, select);
            return label;
        });
        variation.querySelector('div')!.replaceChildren(...controls);
    }
    for (const input of variation.querySelectorAll('select')) {
        if (input.value !== scene.variation[input.name]) input.value = scene.variation[input.name];
    }
}

function render(readout: KernelReadout): void {
    // Parked on `window` so a headless probe can read the graph without the panel having to render it.
    (window as unknown as Record<string, unknown>).__readout = readout;
    latestReadout = readout;

    if (performing) {
        showPerformance(readout);
        return;
    }
    const scene = readout.scene;
    const held = !!scene?.authored;
    performanceButton.disabled = held;
    performanceButton.title = held ? 'Release the captured scene in the editor first' : '';
    composition.disabled = newScene.disabled = held || !scene;
    answer.disabled = scene?.passage !== 'opening';
    if (scene) composition.value = held ? 'custom' : scene.themeId;
    showVariation(scene);
    const rows: [string, string][] = [
        ['fps', (1000 / Math.max(readout.frameTimeMs, 1)).toFixed(0)],
        ['state', readout.clock.state + (readout.frozen ? ' (frozen)' : '')],
        ['audio', readout.contextState + (readout.flatlined ? ' flat' : '')],
        ['analysis', readout.analysisPath],
        ['passage', scene?.passage === 'answer' ? 'second' : scene?.passage ?? '—'],
        ['loop gain', scene?.loopGains.length
            ? scene.loopGains.map((gain) => gain.toFixed(3)).join(' · ')
            : '—'],
        ['layers', String(scene?.layerCount ?? 0)],
        ['branches', String(scene?.materialBranchCount ?? 0)],
        ['passes', String(readout.render?.passesExecuted ?? 0)],
        ['quality', String(readout.performance?.level ?? 0)],
        ['mutation', scene?.lastMutation ?? '—'],
    ];

    compositeList.innerHTML = rows
        .map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`)
        .join('');

    const continuous = readout.bus.continuous as unknown as Record<string, number>;
    meterList.innerHTML = METERS
        .map((name) => {
            const value = Math.round((continuous[name] ?? 0) * 100);
            return `<div class="meter"><span>${name}</span><i style="--v:${value}%"></i></div>`;
        })
        .join('');

    pluginList.innerHTML = (scene?.pluginIds ?? [])
        .map((id) => `<li>${id}</li>`)
        .join('') || '<li>—</li>';

    // Populated from the live graph so any intermediate can be put on screen on its own. A stage that
    // is empty and a stage that is never composited look identical in the finished frame.
    // The kernel's own stages come first, because the composition between the layers and the canvas
    // is where brightness and detail actually go missing and it had no view of its own.
    const resources = [...KERNEL_STAGES, ...(scene?.resourceIds ?? [])];
    if (resources.join('|') !== inspectSelect.dataset.of) {
        inspectSelect.dataset.of = resources.join('|');
        inspectSelect.innerHTML = ['<option value="">composed output</option>']
            .concat(resources.map((id) => `<option value="${id}">${id}</option>`))
            .join('');
    }
    inspectSelect.value = controls.inspectResource ?? '';

    const problems = [
        ...(readout.render?.problems ?? []),
        ...(readout.renderFailure ? [`renderer: ${readout.renderFailure}`] : []),
    ];
    problemList.innerHTML = problems.length > 0
        ? problems.map((entry) => `<li class="warn">${entry}</li>`).join('')
        : '<li>none</li>';

    renderEditor(readout);
}

newScene.addEventListener('click', () => handle?.newScene());

inspectSelect.addEventListener('change', () => {
    applyControls({ ...controls, inspectResource: inspectSelect.value || undefined });
});

freezeButton.addEventListener('click', (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const next = button.getAttribute('aria-pressed') !== 'true';
    applyControls({ ...controls, freezeMutations: next });
});

editorToggle.addEventListener('click', () => {
    setEditorOpen(!editorOpen);
});

for (const [id, apply] of [
    ['artwork', (on: boolean) => { artwork = on; }],
    ['reduced', (on: boolean) => { reducedMotion = on; }],
] as const) {
    const button = document.querySelector<HTMLButtonElement>(`#${id}`)!;
    button.addEventListener('click', () => {
        const next = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', String(next));
        apply(next);
        if (id === 'artwork') handle?.setArtwork(artwork ? ARTWORK_SRC : undefined);
        else restart();
    });
}

trackSelect.addEventListener('change', () => {
    const track = TRACKS.find(entry => entry.id === trackSelect.value);
    if (!track || !handle) return;
    handle.setTrack(track.id, 0);
    player.src = track.url;
    void player.play();
});

player.addEventListener('durationchange', () => {
    handle?.setTrack(trackSelect.value, player.duration || 0);
});

window.addEventListener('resize', sizeCanvas);

// `AudioWorklet` is a secure-context API, so over plain HTTP on anything but localhost the kernel
// falls back to main-thread analysis. Stated plainly, because the symptom otherwise looks like the
// music doing nothing rather than like a reduced-precision path.
if (!window.isSecureContext) {
    const notice = document.createElement('li');
    notice.className = 'warn';
    notice.textContent = 'insecure origin: analysis on the main thread, reduced timing precision';
    problemList.append(notice);
}

const startButton = document.querySelector<HTMLButtonElement>('#start')!;
startButton.addEventListener('click', () => {
    startButton.remove();
    // Both inside the gesture: the context is constructed and the element started while the page
    // holds user activation.
    restart();
    void player.play();
});

sizeCanvas();
