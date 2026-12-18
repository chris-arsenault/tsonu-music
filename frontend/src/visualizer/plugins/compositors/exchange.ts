import { character, defineShaderPlugin } from '../define';
import { value } from '../score';

const HEADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uDeparting;
uniform sampler2D uArriving;
uniform float uAmount;
vec4 plate(sampler2D source,vec2 uv) {
    ivec2 size=textureSize(source,0);
    return texelFetch(source,clamp(ivec2(uv*vec2(size)),ivec2(0),size-1),0);
}
`;

// Interpolate velocities before they reach the instruments. A pixel only
// samples one location in each donor. No resampling of the history buffer.
const FIELD = HEADER + `
void main(){
    vec4 a=plate(uDeparting,vUv), b=plate(uArriving,vUv);
    vec2 velocity=a.xy+(b.xy-a.xy)*uAmount;
    fragColor=vec4(velocity,length(velocity),1.);
}`;

// Exchange at a moving boundary inside the subject, before the camera, film
// and image memory. Flow bends both drawings towards the seam. The amount
// reaches the exact unwarped donor at either end, even for HDR inputs.
const IMAGE = HEADER + `
uniform sampler2D uField;
uniform float uContour;
uniform vec2 uResolution;
void main(){
    vec2 p=vUv-.5;
    vec2 flow=clamp(plate(uField,vUv).xy,vec2(-1.),vec2(1.));
    float t=uAmount;
    float pull=4.*t*(1.-t);
    vec2 warp=.056*pull*flow;
    vec3 a=plate(uDeparting,vUv-warp*t).rgb;
    vec3 b=plate(uArriving,vUv+warp*(1.-t)).rgb;
    float r=length(p), angle=atan(p.y,p.x);
    float path=.5+.56*p.x+.19*sin(6.*p.y+4.*r)+.075*flow.y;
    if(uContour>2.5){
        float ink=dot(b-a,vec3(.24,.62,.14));
        path=.5-.24*clamp(ink,-1.,1.)+.23*sin(11.*p.x+7.*p.y+flow.x);
    }else if(uContour>1.5){
        float row=floor(vUv.y*max(12.,uResolution.y/18.));
        path=.5+.62*p.x+.14*sin(81.*row)+.055*flow.x;
    }else if(uContour>.5){
        path=r*1.29+.09*cos(7.*angle+6.*r)+.06*flow.y;
    }
    float distance=t-clamp(path,.14,.86);
    float phase=clamp(.5+distance*4.,0.,1.);
    float coverage=phase*phase*(3.-2.*phase);
    vec3 image=a+(b-a)*coverage;
    vec3 glint=vec3(1.,.66,.24)*exp(-152.*abs(distance))*pull;
    fragColor=vec4(image+.17*glint,1.);
}`;

export function exchangeDefinitions() {
    const image = 'color-texture';
    const field = 'vector-field';
    return [
        defineShaderPlugin({
            id: 'FieldExchange', category: 'field', fragment: FIELD, activationWeight: 0,
            inputs: [{ name: 'departing', type: field, required: true }, { name: 'arriving', type: field, required: true }],
            outputs: [{ name: 'flow', type: field }], capabilities: ['vector-field'],
            parameters: { amount: 0 }, bindings: [value('amount', 'lowMid', 0, 1, 0.4)],
            character: character({ motionEnergy: 0.54 }),
        }),
        defineShaderPlugin({
            id: 'ImageExchange', category: 'compositor', fragment: IMAGE, activationWeight: 0,
            inputs: [
                { name: 'departing', type: image, required: true }, { name: 'arriving', type: image, required: true },
                { name: 'field', type: field, required: true },
            ],
            outputs: [{ name: 'color', type: image }], capabilities: ['compositor'],
            parameters: { amount: 0, contour: 0 },
            bindings: [value('amount', 'mid', 0, 1, 0.74), value('contour', 'accent', 0, 3)],
            character: character({ motionEnergy: 0.43 }),
        }),
    ];
}
