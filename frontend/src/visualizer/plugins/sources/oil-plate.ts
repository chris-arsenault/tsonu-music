import { character, defineShaderPlugin } from '../define';

// An inverse-square field makes drops share a meniscus as they approach.
// Red carries the oil density, green the rings in the glass, blue the trapped air.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uPhase;
uniform float uTurn;
uniform float uViscosity;
uniform float uScale;
uniform float uSwell;
uniform float uPull;
uniform sampler2D uField;
uniform float uHasField;
void main(){
    vec2 p=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    if(uHasField>.5) p+=texelFetch(uField,ivec2(vUv*vec2(textureSize(uField,0))),0).xy*uPull;
    float t=uTurn+uPhase;
    p*=uScale;
    p+=.057*vec2(sin(6.*p.y+.81*t),sin(7.*p.x-.49*t));
    p+=.021*vec2(sin(14.*p.y+5.*p.x-t),cos(8.*p.y-12.*p.x+.83*t));
    float density=0.;
    float air=0.;
    for(int i=0;i<13;i++) {
        float j=float(i);
        float a=t*(.28+.065*j)+j*2.399963;
        float radius=.117+.36*fract(.37*j+uPhase*.3)+.127*sin(t*.53+j);
        vec2 centre=radius*vec2(1.47*cos(a),sin(a));
        float size=.046+.035*(1.+sin(j*7.4+t*.57))+.018*uSwell;
        vec2 d=p-centre;
        density+=size*size/(dot(d,d)+.001);
        d+=vec2(cos(a*7.),sin(a*7.))*size*.68;
        air+=.035*size*size/(dot(d,d)+.0001);
    }
    float amount=1.-exp(-uViscosity*density);
    float rings=.5+.5*sin(22.*amount+1.5*sin(t+p.y*9.)+uPhase);
    fragColor=vec4(amount,rings,1.-exp(-air),1.);
}`;

export function createOilPlate() {
    return defineShaderPlugin({
        id: 'OilPlate', category: 'source', capabilities: ['procedural'],
        inputs: [{ name: 'field', type: 'vector-field', required: false }],
        presenceFlags: ['field'], outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.27, motionEnergy: 0.31 }),
        parameters: { turn: 0, viscosity: 0.87, scale: 1, swell: 0.5, pull: 0.065 },
        bindings: [
            { parameter: 'turn', feature: 'mid', mode: 'rate', outputRange: [0.11, 0.46], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'viscosity', feature: 'unfold', outputRange: [0.42, 0.87], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'scale', feature: 'unfold', outputRange: [0.88, 1.13], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'swell', feature: 'leftPulse', outputRange: [0, 1], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'pull', feature: 'bass', outputRange: [0.024, 0.093], attack: 0.22, release: 0.53, curve: 'linear' },
        ],
    });
}
