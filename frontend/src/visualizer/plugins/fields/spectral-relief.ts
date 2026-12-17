import type { VisualPluginDefinition } from '../../core/plugin';
import { character } from '../define';
import type { OnsetTrain } from './onset-train';

const COLUMNS = 241;
const ROWS = 48;
const BINS = 32;
const STRIDE = 5;
const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPosition;
layout(location=1) in vec3 aRelief;
uniform float uHeight;
out vec3 vRelief;
void main() {
    gl_Position=vec4(aPosition.x, aPosition.y+uHeight*aRelief.z, 0., 1.);
    vRelief=aRelief;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vRelief;
out vec4 fragColor;
void main() { fragColor=vec4(vRelief,1.); }`;

/** A short spectrogram seen edge on. A row is written at the horizon and travels through
 * the landscape. Back-to-front strips give exact occlusion without a depth buffer. */
export function createSpectralRelief(): VisualPluginDefinition {
    return {
        id: 'SpectralRelief', version: 1, category: 'field',
        inputs: [{ name: 'pulses', type: 'event-stream', required: false }],
        outputs: [{ name: 'depth', type: 'depth-texture', required: false }],
        capabilities: ['terrain'],
        character: character({ geometricOrder: 0.64, motionEnergy: 0.45 }),
        cost: { cpu: 1, gpu: 1, memory: 1, renderPasses: 1, qualityScalable: true, dominant: false },
        activationRules: { activationWeight: 0 },
        parameters: { speed: 4, height: 0.15 },
        defaultBindings: [
            { parameter: 'speed', feature: 'mid', outputRange: [3, 9], attack: 0.4, release: 1, curve: 'linear' },
            { parameter: 'height', feature: 'bass', outputRange: [0.12, 0.34], attack: 0.16, release: 0.61, curve: 'linear' },
        ],
        deactivationPolicy: 'fade',
        create(context) {
            const geometry = 'relief/' + context.instanceId;
            const shader = 'SpectralRelief';
            const attributes = [{ name: 'aPosition', components: 2 }, { name: 'aRelief', components: 3 }];
            const vertices = new Float32Array((2 * COLUMNS + 2) * ROWS * STRIDE);
            const spectrum = new Float32Array(ROWS * BINS);
            const strike = new Float32Array(ROWS);
            let head = 0;
            let scroll = 0;
            let time = context.seed * 13;
            let count = 0;
            return {
                initialize() { context.registerShader({ id: shader, vertex: VERTEX, fragment: FRAGMENT }); },
                activate() {}, deactivate() {}, destroy() {},
                update(frame) {
                    const dt = frame.deltaSeconds;
                    const calm = frame.reducedMotion;
                    if (frame.clearTransients) {
                        spectrum.fill(0);
                        strike.fill(0);
                    }
                    const train = frame.readValue?.<OnsetTrain>(frame.inputs.pulses);
                    time += dt * (calm ? 0.06 : 0.32 + 0.27 * (train?.charge ?? 0));
                    scroll += dt * (calm ? 1 : frame.parameters.speed);
                    // Preserve the peak between row crossings. A cymbal narrower than a
                    // sample interval should still leave a bright seam in the rock.
                    if (dt > 0) {
                        for (let k = 0; k < BINS; k++) {
                            const index = head * BINS + k;
                            const level = frame.features.spectrum[k] ?? 0;
                            spectrum[index] = Math.max(spectrum[index], Math.sqrt(level));
                        }
                        const last = train?.attacks[train.attacks.length - 1];
                        if (last && last.age < 0.18) strike[head] = Math.max(strike[head], last.strength);
                    }
                    while (scroll >= 1) {
                        scroll--;
                        head = (head + 1) % ROWS;
                        spectrum.fill(0, head * BINS, (head + 1) * BINS);
                        strike[head] = 0;
                    }

                    const columns = Math.round((COLUMNS - 1) * (frame.particleScale ?? 1) * 0.65) + 85;
                    const rowStride = (2 * columns + 2) * STRIDE;
                    const margin = 2 / frame.renderHeight;
                    const aspect = frame.renderWidth / frame.renderHeight;
                    let out = 0;
                    for (let row = 0; row < ROWS; row++) {
                        const z = (row + scroll) / ROWS;
                        const index = (head - row + ROWS) % ROWS;
                        const phase = time + z * 6;
                        const depth = 0.08 + 0.87 * z;
                        // Repeated end vertices join strips with degenerate triangles.
                        const first = out;
                        out += STRIDE;
                        for (let col = 0; col < columns; col++) {
                            const x = 2 * col / (columns - 1) - 1;
                            const u = x * aspect / (0.85 + z * 0.77);
                            const f = (0.48 + 0.41 * Math.sin(u * 2.8 + 0.2 * phase)) * (BINS - 1);
                            const bin = Math.floor(f);
                            const k = index * BINS + bin;
                            const level = spectrum[k] + (spectrum[k + 1] - spectrum[k]) * (f - bin);
                            const ridge = 0.082 * Math.sin(4.1 * u + phase)
                                + 0.063 * Math.cos(7.4 * u - time + 1.6 * phase)
                                + 0.021 * Math.sin(17 * u + 1.9 * phase)
                                + 0.011 * Math.sin(36 * u - phase)
                                + 0.005 * Math.sin(69 * u + phase);
                            const height = -0.09 - 1.45 * z ** 1.5 + ridge * (0.76 + z)
                                + 0.083 * Math.abs(u) + 0.046 * Math.sin(14 * z - time);
                            const peak = (calm ? 0.16 : 0.58) * level + 0.31 * strike[index];
                            // The next ridge covers everything below its crest. Trim the
                            // previous strip here, leaving a pixel of overlap for rounding.
                            // Both strips share the x grid, so interpolation also covers
                            // crossings between columns. Only the last row fills to the floor.
                            if (row > 0) {
                                const top = out - rowStride;
                                const bottom = top + STRIDE;
                                const drop = vertices[top + 1] - height
                                    + frame.parameters.height * (vertices[top + 4] - peak);
                                const span = Math.max(0, drop) + margin;
                                vertices[bottom + 1] = vertices[top + 1] - span;
                                vertices[bottom + 3] = span * 0.5;
                                if (col === columns - 1) {
                                    vertices.copyWithin(bottom + STRIDE, bottom, bottom + STRIDE);
                                }
                            }
                            for (let side = 0; side <= 1; side++) {
                                vertices[out++] = x;
                                vertices[out++] = height - side * 3;
                                vertices[out++] = depth;
                                vertices[out++] = side * 1.5;
                                vertices[out++] = peak;
                            }
                        }
                        vertices.copyWithin(first, first + STRIDE, first + 2 * STRIDE);
                        vertices.copyWithin(out, out - STRIDE, out);
                        out += STRIDE;
                    }
                    count = out / STRIDE;
                    frame.uploadGeometry({ id: geometry, attributes, data: vertices.subarray(0, out) });
                },
                render({ outputs }) {
                    return [{
                        kind: 'geometry', geometry, shader, primitive: 'triangle-strip', vertexCount: count,
                        output: outputs.depth, clear: true,
                    }];
                },
            };
        },
    };
}
