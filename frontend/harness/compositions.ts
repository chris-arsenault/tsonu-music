import { COMPOSITIONS } from '../src/visualizer/plugins/compositions';
import { createRenderer } from '../src/visualizer/host/renderer';
import { profileFor } from '../src/visualizer/core/performance';
import { createDiagnosticsControls } from '../src/visualizer/core/diagnostics';
import { resourceIdFor } from '../src/visualizer/core/graph';
import { featuresAt } from './measure';

/** Fraction of pixels changing by at least 10% of the channel range in one frame. */
function changedArea(before: Uint8Array, after: Uint8Array): number {
    let changed = 0;
    for (let i = 0; i < before.length; i += 4) {
        if (Math.abs(before[i] - after[i]) > 25
            || Math.abs(before[i + 1] - after[i + 1]) > 25
            || Math.abs(before[i + 2] - after[i + 2]) > 25) changed++;
    }
    return changed / (before.length / 4);
}

/** Exercise scheduled playback including the asset, quality and editor boundaries.
 * The PNGs are for visual review. Pixel equality is only a check on pause. */
export async function inspectCompositions(width: number, height: number, prefix: string) {
    const reports = [];
    for (const { id, axes } of COMPOSITIONS) {
        const canvas = document.createElement('canvas');
        canvas.style.cssText = `position:fixed;inset:0;width:${width}px;height:${height}px`;
        document.body.appendChild(canvas);
        const created = createRenderer(canvas, {
            profile: profileFor(0), compositionId: id, entropy: `${prefix}-${id}`,
        });
        if (!created.ok) throw new Error(`${id}: ${created.failure} ${created.detail ?? ''}`);
        const renderer = created.renderer;
        const gl = canvas.getContext('webgl2')!;
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        let time = 0;
        function draw(delta: number, level = 0, inspectResource?: string, signal = featuresAt(time + delta)) {
            time += delta;
            const stats = renderer.renderFrame({
                clock: {
                    trackId: 'test', playbackTime: time, duration: 60,
                    state: delta ? 'playing' : 'paused', generation: 1,
                },
                features: signal, deltaSeconds: delta, profile: profileFor(level),
                controls: { ...createDiagnosticsControls(), inspectResource },
                clearTransients: false,
            });
            const errors = renderer.problems();
            if (gl.getError() !== gl.NO_ERROR || errors.length) {
                throw new Error(`${id} WebGL failure ${errors.join(', ')}`);
            }
            return stats;
        }

        function read() {
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            const first = pixels[0];
            if (!pixels.some((channel, i) => i % 4 === 0 && Math.abs(channel - first) > 16)) {
                throw new Error(`${id} produced a flat frame`);
            }
            return pixels.slice();
        }

        try {
            const [axis, options] = Object.entries(axes ?? {})[0] ?? [];
            if (axis) {
                const initial = renderer.variation();
                const value = options.find(option => option !== initial[axis])!;
                if (!renderer.vary(axis, value, 'opening')
                    || renderer.variation()[axis] !== value
                    || renderer.vary(axis, 'invalid', 'opening')
                    || Object.keys(initial).some(key => key !== axis && initial[key] !== renderer.variation()[key])) {
                    throw new Error(`${id} did not isolate a change to ${axis}`);
                }
            }
            const choices = renderer.variation();
            const score = renderer.captureCurrentScene();
            for (const { resource } of score.assetBindings) {
                const asset = resource.slice('asset:'.length);
                const mask = asset.slice('mask:'.length);
                const image = new Image();
                image.src = new URL(`../public/masks/${mask}.png`, import.meta.url).href;
                await image.decode();
                renderer.uploadAsset(asset, 'mask', image);
            }
            for (let n = 0; draw(0).pendingShaders; n++) {
                if (n >= 500) throw new Error(`${id} shaders never linked`);
                await new Promise(resolve => setTimeout(resolve, 20));
            }
            for (let n = 0; n < 24; n++) draw(0.1);
            const reference = read();
            const full = canvas.toDataURL();
            for (let n = 0; n < 4; n++) draw(0);
            if (read().some((value, index) => value !== reference[index])) {
                throw new Error(`${id} changed while paused`);
            }
            // Same levels, spectrum and time step on either side. Only the
            // audible onset changes. Compare with the scene's own ongoing motion.
            const interval = 1 / 32;
            const steady = featuresAt(time);
            const hit = {
                feature: 'onset', strength: 0.85, metadata: { lowExcitation: 1 },
                playbackTime: time + interval * 3, audioTime: time + interval * 3,
            };
            const attack = { ...steady, events: { ...steady.events, onset: [hit] } };
            draw(interval, 0, undefined, steady);
            const previous = read();
            draw(interval, 0, undefined, steady);
            const quiet = read();
            draw(interval, 0, undefined, attack);
            const motion = { between: changedArea(previous, quiet), attack: changedArea(quiet, read()) };
            if (motion.attack <= motion.between) {
                throw new Error(`${id} lost the attack against its own motion: ${JSON.stringify(motion)}`);
            }

            const floor = draw(0.1, 8);
            read();
            const low = canvas.toDataURL();
            if (renderer.authoredScene() || renderer.captureCurrentScene().entropy !== score.entropy) {
                throw new Error(`${id} changed ownership or identity at low quality`);
            }
            const before = renderer.liveParameters();
            if (!renderer.playAnswer() || renderer.captureCurrentScene().entropy !== score.entropy
                || renderer.variation() !== choices) {
                throw new Error(`${id} did not preserve the performance into the second passage`);
            }
            const after = renderer.liveParameters();
            for (const node of score.nodes) {
                for (const binding of node.bindings ?? []) {
                    if (binding.mode === 'rate' && after[node.id][binding.parameter] !== before[node.id][binding.parameter]) {
                        throw new Error(`${id} reset the integrated value of ${node.id}.${binding.parameter}`);
                    }
                }
            }
            for (let n = 0; n < 24; n++) draw(0.1);
            read();
            const answer = canvas.toDataURL();
            const captured = renderer.captureCurrentScene();
            if (renderer.setAuthoredScene(captured).length || renderer.newScene() || renderer.playAnswer()
                || (axis && renderer.vary(axis, options[0], 'answer'))) {
                throw new Error(`${id} did not hold the captured score`);
            }
            // Check the material before it enters feedback. Trails legitimately survive
            // muting a source, so looking at the final canvas would miss stale textures.
            const source = captured.edges.find(edge => edge.to.node === 'memory' && edge.to.port === 'source')!.from;
            const target = renderer.resourceIds().find(key => key.endsWith('/' + resourceIdFor(source.node, source.port)));
            if (!target) throw new Error(`${id} has no inspectable material`);
            if (id === 'sideband') {
                const blocks = renderer.resourceIds().find(key => key.endsWith('/' + resourceIdFor('packets', 'blocks')));
                if (!blocks) throw new Error('Missing block decisions');
                let lost = 0;
                for (let n = 0; n < 6; n++) {
                    draw(0.2, 0, blocks);
                    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                    const decisions = pixels.slice();
                    // Inspect the two ends of the half-resolution field at the same
                    // instant. Ignore interpolated boundaries in the inspection view.
                    draw(0, 0, target);
                    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                    for (let k = 0; k < pixels.length; k += 4) {
                        if (decisions[k + 2] < 254) continue;
                        lost++;
                        if (pixels[k] || pixels[k + 1] || pixels[k + 2]) {
                            throw new Error('New material leaked into a predicted block');
                        }
                    }
                }
                if (!lost) throw new Error('No predicted blocks in Sideband');
            }
            draw(0.1, 0, target);
            read();
            const muted = { ...captured, nodes: captured.nodes.map(node =>
                node.id === source.node ? { ...node, muted: true } : node) };
            if (renderer.setAuthoredScene(muted).length) throw new Error(`${id} rejected mute`);
            draw(0.1, 0, target);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            if (pixels.some((value, i) => i % 4 !== 3 && value > 0)) {
                throw new Error(`${id} retained material from the muted branch`);
            }
            if (renderer.setAuthoredScene(captured).length) throw new Error(`${id} rejected unmute`);
            draw(0.1, 0, target);
            read();
            draw(0.1);
            read();
            if (!renderer.clearAuthoredScene() || renderer.themeId() === id) {
                throw new Error(`${id} did not advance on release`);
            }
            reports.push({ id, motion, entropy: score.entropy, suppressedAtFloor: floor.suppressedPlugins, full, low, answer });
        } finally {
            renderer.dispose();
            canvas.remove();
        }
    }
    return reports;
}
