import { character, defineShaderPlugin } from '../define';

const MARBLE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform sampler2D uField;
uniform float uPhase;
uniform float uFlow;
uniform float uFold;
uniform float uLeaf;
uniform float uReducedMotion;

void main() {
    vec2 p=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    float t=uPhase+uFlow*(1.-uReducedMotion);
    vec2 field=texture(uField,vUv).rg*(1.-uReducedMotion);
    vec2 q=2.3*p+.16*field+vec2(t*.14,-t*.13);
    float marble=0.;
    // Area-preserving shears, each at a smaller scale. Long veins wrap around
    // one another without collapsing the whole sheet onto the nearest attractor.
    float amount=uFold;
    float scale=1.84;
    for(int i=0;i<6;i++) {
        q.x+=amount*cos(q.y*scale+t*.73);
        q.y+=amount*sin(q.x*scale-t*.61);
        marble+=amount*cos(q.x*scale+sin(q.y*scale)+t*.43);
        q=mat2(.8,.6,-.6,.8)*q;
        amount*=.43;
        scale*=1.92;
    }
    float band=1.9*q.y+marble*2.+t*.38;
    float vein=abs(sin(band));
    float layer=sin(band*11.+.34*cos(9.*q.x));
    float fray=sin(band*58.-1.37*sin(q.x*12.));
    vec3 jade=vec3(.036,.34,.19);
    vec3 lapis=vec3(.024,.17,.19);
    vec3 bone=vec3(.74,.88,.56);
    vec3 gold=vec3(.92,.49,.097);
    float edge=exp(-abs(vein-.79)*76.);
    float strata=exp(-abs(layer-.7)*18.);
    float crest=exp(-abs(sin(3.*band+.35*marble))*29.);
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float body=pow(vein,4.);
    vec3 ink=vec3(.003,.013,.018);
    ink+=lapis*(.26+.17*layer+.13*fray)*(.5+.5*sin(band));
    ink+=jade*body*(.54+.38*sin(q.x*4.)+.21*layer+.12*fray);
    ink+=bone*(.19*strata+.35*crest)*body*(.57+.43*fray);
    ink+=gold*(edge*.56+exp(-vein*41.)*.62)*uLeaf*(.33+.92*grain);
    ink*=.37+.73*clamp(length(p)*1.5,0.,1.);
    fragColor=vec4(max(vec3(0.),ink)*(.91+.18*grain),1.);
}`;

const INLAY = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uMask;
uniform sampler2D uField;
uniform vec2 uResolution;
uniform float uTime;
uniform float uPhase;
uniform float uBreak;
uniform float uShine;
uniform float uRise;
uniform float uReducedMotion;

float stencil(vec2 p) {
    ivec2 size=textureSize(uMask,0);
    if(any(greaterThanEqual(abs(p),vec2(.5)))) return 0.;
    return texelFetch(uMask,ivec2((p+.5)*vec2(size)),0).r;
}
void main() {
    vec2 p=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    vec2 field=texture(uField,vUv).rg*(1.-uReducedMotion);
    float t=uTime*(1.-.9*uReducedMotion)+uPhase;
    float seam=.5+.5*sin(5.*p.x+6.*p.y-1.8*t+sin(7.*p.y+uPhase));
    float flow=.32+.68*sin(t*.52);
    vec2 q=p*(1.09+.047*sin(t*.63));
    q+=field*(.008+.046*uBreak*seam+.018*flow);
    q.x+=.013*seam*sin(12.*p.y+uPhase+t);
    float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    vec2 e=vec2(.0027,.0036);
    float body=stencil(q);
    float edge=abs(stencil(q-e)-body)+abs(stencil(q+e)-body);
    float scatter=stencil(q+.015*field);
    float flash=exp(-abs(q.y+.41-fract(uRise))*17.);
    vec3 brass=vec3(.96,.49,.11);
    vec3 gold=vec3(1.,.88,.49);
    float bright=.14+.83*pow(seam,4.)+flash*2.3;
    vec3 color=brass*(body*bright+scatter*.22)+gold*(edge*.64+flash*body);
    color*=uShine*(.55+.84*grain);
    fragColor=vec4(color,1.);
}`;

export function createMarbling() {
    return defineShaderPlugin({
        id: 'Marbling', category: 'source', capabilities: ['ink'],
        inputs: [{ name: 'field', type: 'vector-field', required: false }],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: MARBLE,
        character: character({ geometricOrder: 0.17, motionEnergy: 0.65, dominance: 'primary' }),
        parameters: { flow: 0, fold: 0.51, leaf: 0.62 },
        bindings: [
            { parameter: 'flow', feature: 'bass', mode: 'rate', outputRange: [0.034, 0.42], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'fold', feature: 'mid', outputRange: [0.4, 0.63], attack: 0.87, release: 1.2, curve: 'linear' },
            { parameter: 'leaf', feature: 'trebleExcite', outputRange: [0.21, 1.15], attack: 0.04, release: 0.32, curve: 'linear' },
        ],
    });
}

export function createInlay() {
    return defineShaderPlugin({
        id: 'Inlay', category: 'source', capabilities: ['mask'],
        inputs: [
            { name: 'mask', type: 'mask-texture', required: true, fromAsset: true },
            { name: 'field', type: 'vector-field', required: false },
        ],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: INLAY,
        character: character({ geometricOrder: 0.61, motionEnergy: 0.5 }),
        parameters: { break: 0.27, shine: 0.6, rise: 0 },
        bindings: [
            { parameter: 'break', feature: 'bass', outputRange: [0.11, 0.8], attack: 0.16, release: 0.59, curve: 'linear' },
            { parameter: 'shine', feature: 'transient', outputRange: [0.49, 1.36], attack: 0.08, release: 0.42, curve: 'linear' },
            { parameter: 'rise', feature: 'mid', mode: 'rate', outputRange: [0.08, 0.51], attack: 0, release: 0, curve: 'linear' },
        ],
    });
}
