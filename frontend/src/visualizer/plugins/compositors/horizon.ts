import { character, defineShaderPlugin } from '../define';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSky;
uniform sampler2D uRelief;
uniform vec2 uResolution;
uniform float uMist;
uniform float uGilding;
uniform float uPhase;
void main() {
    vec3 sky=texture(uSky,vUv).rgb;
    vec3 relief=texture(uRelief,vUv).rgb;
    float z=relief.r;
    if(z<.001) {
        fragColor=vec4(sky,1.);
        return;
    }
    float distanceToCrest=relief.g;
    float peak=relief.b;
    float pixel=1./uResolution.y;
    float line=exp(-distanceToCrest/(.39*pixel+.00068));
    float glint=exp(-distanceToCrest*128.);
    float x=(vUv.x-.5)*uResolution.x/uResolution.y;
    // Sunlit flanks pick up the hue of the actual sky. The dark slopes occlude it.
    float sun=exp(-abs(x)*4.);
    float fog=exp(-z*4.8)*uMist;
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float vein=sin(36.*x+18.*z+uPhase+1.6*sin(13.*x+z*4.));
    float scatter=.6+.4*vein;
    vec3 cold=vec3(.027,.28,.31);
    vec3 gold=vec3(1.,.39,.094);
    vec3 base=vec3(.003,.009,.027)+sky*fog;
    base+=cold*exp(-distanceToCrest*72.)*(.12+.31*scatter+.19*peak)*(.41+z);
    base+=cold*line*(.55+peak)*(.32+scatter);
    base+=gold*(.25*glint+line*.85)*sun*(.4+peak)*uGilding;
    fragColor=vec4(base*(.89+grain*.22),1.);
}`;

/** Shade a depth contour map against any sky. The sky is also the light in the haze. */
export function createHorizon() {
    return defineShaderPlugin({
        id: 'Horizon', category: 'compositor', capabilities: ['landscape'],
        inputs: [
            { name: 'sky', type: 'color-texture', required: true },
            { name: 'relief', type: 'depth-texture', required: true },
        ],
        outputs: [{ name: 'color', type: 'color-texture' }],
        fragment: FRAGMENT, activationWeight: 0,
        character: character({ geometricOrder: 0.64, motionEnergy: 0.25 }),
        parameters: { mist: 0.54, gilding: 0.75 },
        bindings: [
            { parameter: 'mist', feature: 'lowMid', outputRange: [0.28, 0.8], attack: 0.63, release: 1.04, curve: 'linear' },
            { parameter: 'gilding', feature: 'treble', outputRange: [0.43, 1.65], attack: 0.11, release: 0.36, curve: 'linear' },
        ],
    });
}
