import { DERIVED_STATE, SPATIAL_FEEDBACK } from '../../core/grammar';
import { character, defineShaderPlugin } from '../define';

// Both gates sample the same block decision. Each block either refreshes from
// this picture or follows its quantised motion vector into the previous one.
const BLOCKS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uTime;
uniform float uPhase;
uniform float uReducedMotion;
uniform float uRows;
uniform float uAspect;
uniform float uLoss;
uniform float uBreak;
uniform float uPush;
uniform sampler2D uField;
float hash(vec2 v) {
    vec3 p=fract(v.xyx*vec3(.103,.097,.117));
    p+=dot(p,p.yzx+17.91);
    return fract((p.x+p.z)*p.y);
}
void main(){
    vec2 block=max(vec2(1.),floor(vec2(uAspect,1.)*uResolution.y/max(4.,uRows)));
    vec2 cell=floor(gl_FragCoord.xy/block);
    vec2 mid=min(uResolution-.5,(cell+.5)*block)/uResolution;
    ivec2 centre=ivec2(mid*vec2(textureSize(uField,0)));
    vec2 flow=texelFetch(uField,centre,0).xy;
    float noise=hash(cell+uPhase);
    float strip=hash(vec2(cell.y,uPhase));
    float y=(cell.y+.5)*block.y/uResolution.y;
    float wave=.5+.5*cos(y*14.-uTime*1.12+uPhase);
    float cycle=.5+.5*cos(uTime*(1.7+noise)+strip*37.+floor(cell.x*.34));
    float threshold=.51*noise+.27*cycle+.22*strip;
    float value=uLoss+.31*(wave-.5)+uBreak*(.22+.34*strip);
    // A repair band crosses every row. Even a dense drum roll must
    // eventually give every block back to the live picture.
    float sweep=cos(uTime*.95-y*3.9+uPhase);
    float drop=step(threshold,min(.77,value))*step(sweep,.81)*(1.-uReducedMotion)*step(.19,uTime);
    vec2 velocity=uPush*flow*(.53+strip)+vec2((strip-.5)*uBreak*.77,0.);
    vec2 quantized=round(velocity*54.)/54.;
    fragColor=vec4(quantized,drop,strip);
}`;

const SIGNAL = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform sampler2D uSource;
uniform sampler2D uPackets;
uniform float uSplit;
uniform float uReducedMotion;
void main(){
    ivec2 xy=ivec2(gl_FragCoord.xy);
    vec4 packet=texelFetch(uPackets,ivec2(vUv*vec2(textureSize(uPackets,0))),0);
    vec3 source=texelFetch(uSource,xy,0).rgb;
    float offset=max(0.,uSplit)*(1.-uReducedMotion)*uResolution.x*packet.a;
    ivec2 shift=ivec2(round(offset),0);
    source.r=texelFetch(uSource,min(xy+shift,ivec2(uResolution)-1),0).r;
    source.b=texelFetch(uSource,max(xy-shift,ivec2(0)),0).b;
    float scan=.92+.08*cos(gl_FragCoord.y*2.0943951);
    fragColor=vec4((1.-packet.b)*source*scan,1.);
}`;

const CARRY = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSource;
uniform sampler2D uPackets;
uniform float uDelta;
void main(){
    ivec2 xy=ivec2(gl_FragCoord.xy);
    vec4 previous=texelFetch(uSource,xy,0);
    float lost=texelFetch(uPackets,ivec2(vUv*vec2(textureSize(uPackets,0))),0).b;
    fragColor=uDelta>0. ? previous*lost : previous;
}`;

export function createPacketField() {
    return defineShaderPlugin({
        id: 'PacketField', category: 'field', capabilities: ['vector-field'],
        inputs: [{ name: 'field', type: 'vector-field', required: true }],
        outputs: [{ name: 'blocks', type: 'vector-field' }],
        activationWeight: 0, fragment: BLOCKS,
        character: character({ geometricOrder: 0.8, motionEnergy: 0.58 }),
        parameters: { rows: 33, aspect: 1, loss: 0.3, break: 0, push: 0.23 },
        bindings: [
            { parameter: 'rows', feature: 'unfold', outputRange: [18, 43], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'aspect', feature: 'confluence', outputRange: [1, 3.1], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'loss', feature: 'unfold', outputRange: [0.17, 0.58], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'break', feature: 'onset', mode: 'impulse', outputRange: [0, 1], attack: 0.03, release: 0.42, curve: 'linear' },
            { parameter: 'push', feature: 'bass', outputRange: [0.08, 0.34], attack: 0.15, release: 0.26, curve: 'linear' },
        ],
    });
}

const inputs = [
    { name: 'source', type: 'color-texture', required: true },
    { name: 'packets', type: 'vector-field', required: true },
] as const;

export function createTransmission() {
    return defineShaderPlugin({
        id: 'Transmission', category: 'transformer', capabilities: ['procedural'],
        inputs: [...inputs], outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: SIGNAL,
        character: character({ geometricOrder: 0.74, motionEnergy: 0.49 }),
        parameters: { split: 0.002 },
        bindings: [
            { parameter: 'split', feature: 'trebleExcite', outputRange: [0.001, 0.013], attack: 0.04, release: 0.32, curve: 'linear' },
        ],
    });
}

export function createPacketCarry() {
    return defineShaderPlugin({
        id: 'PacketCarry', category: 'transformer', capabilities: [DERIVED_STATE, SPATIAL_FEEDBACK],
        inputs: [...inputs], outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: CARRY,
        character: character({ geometricOrder: 0.74, motionEnergy: 0.49 }),
    });
}
