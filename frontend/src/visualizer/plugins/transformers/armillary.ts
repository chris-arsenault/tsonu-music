import { SWATCHES } from '../sources/pigments';
import { character, defineShaderPlugin } from '../define';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform sampler2D uSky;
uniform sampler2D uReflection;
uniform float uHasReflection;
uniform float uSplit;
uniform float uOpal;
uniform sampler2D uField;
uniform float uPhase;
uniform float uTurn;
uniform float uLobes;
uniform float uTilt;
uniform float uFlute;
uniform float uScale;
uniform float uPearl;
uniform float uLeft;
uniform float uRight;
uniform float uReducedMotion;

${SWATCHES}
const float TAU=6.2831853;
mat2 turn(float a) {
    vec2 r=vec2(cos(a),sin(a));
    return mat2(r.x,r.y,-r.y,r.x);
}
vec3 world(vec2 uv){
    ivec2 size=textureSize(uSky,0);
    return texelFetch(uSky,clamp(ivec2(uv*vec2(size)),ivec2(0),size-1),0).rgb;
}
vec3 shine(vec3 dir) {
    float a=atan(dir.x,-dir.z)+.5*TAU;
    float y=.5*dir.y;
    // Reflections behind the viewer come from long luminous panels.
    if(cos(a)>.24) {
        float panel=sin(3.*a+.7*sin(uPhase)+.31*sin(8.*y));
        vec3 c=ink(0.)*.24+ink(2.)*ink(2.)*.54*panel*panel;
        if(panel>.78) c+=ink(5.)*(.3+3.5*(1.-panel));
        if(panel<-.61) c+=ink(3.)*ink(3.)*(.63+sin(15.*y+3.*a)*.43);
        if(panel<-.96) c+=ink(4.)*.85;
        c+=ink(5.)*exp(-42.*abs(y+.22-.13*sin(a*6.+uPhase)));
        return c;
    }
    return world(.5+vec2((a/TAU-.5)/.212,(y-.128)/.71)*min(uResolution.x,uResolution.y)/uResolution);
}
vec2 product(vec2 p,vec2 q) {
    return vec2(p.x*q.x-p.y*q.y,p.x*q.y+p.y*q.x);
}
float shape(vec3 p){
    float r=length(p.xy);
    vec2 v=p.xy/max(.0001,r);
    vec2 z=product(v,v);
    // Rotate between adjacent circular harmonics. Each term closes exactly
    // around the ring, even while another lobe grows out of its neighbour.
    vec2 three=product(z,v);
    vec2 four=product(z,z);
    float phase=abs(uLobes-4.)*1.570796327;
    vec2 b=cos(phase)*four+sin(phase)*(uLobes<4. ? three : product(three,z));
    vec2 wall=vec2(r-.618-uFlute*b.x,p.z-.141*b.y);
    float rib=.019*(b.x*b.x-b.y*b.y);
    float swell=.022*(uLeft+uRight-1.+v.x*(uRight-uLeft));
    float d=length(wall)-.196-rib-.027*v.y-swell;
    // A solid torus splits into orbiting, interlaced wires around the pearl.
    vec2 braid=vec2(b.y,b.x)*.113*uSplit;
    float wires=min(length(wall-braid),length(wall+braid))-.076-swell*.63;
    d+=(wires-d)*uSplit;
    float moon=length(p)-uPearl;
    return min(d,moon);
}
vec3 normal(vec3 p){
    vec2 e=vec2(.0014,0.);
    return normalize(vec3(shape(p+e.xyy)-shape(p-e.xyy),
        shape(p+e.yxy)-shape(p-e.yxy),shape(p+e.yyx)-shape(p-e.yyx)));
}
float spark(vec2 p) {
    p=turn(.31)*p;
    float r=length(p);
    return exp(-44.*r)+exp(-15.*r-510.*min(abs(p.x),abs(p.y)));
}
vec3 chrome(vec3 n, vec3 light, float relief){
    vec3 view=vec3(0.,0.,1.);
    vec3 ray=reflect(-view,n);
    float edge=pow(1.-max(0.,n.z),3.);
    float dotLight=max(0.,dot(ray,light));
    vec3 enamel=shine(ray)*(1.17+.48*edge);
    if(uHasReflection>.5){
        vec2 st=.5+.485*ray.xy;
        vec3 landscape=texelFetch(uReflection,ivec2(st*vec2(textureSize(uReflection,0))),0).rgb;
        enamel+=landscape*(.17+.89*uOpal);
    }
    vec3 film=.54+.46*cos(vec3(.0,2.09,4.18)+10.*n.z+2.*uTurn);
    enamel*=1.+uOpal*(1.76*film-.7);
    enamel+=vec3(.19,.32,.73)*edge;
    enamel+=vec3(.98,.85,.66)*(.37*pow(dotLight,13.)+2.*pow(dotLight,218.));
    return enamel*relief;
}
void main(){
    vec2 uv=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    vec2 impulse=texelFetch(uField,ivec2(vUv*vec2(textureSize(uField,0))),0).xy;
    float t=uPhase+uTurn*(1.-uReducedMotion);
    vec3 lamp=normalize(vec3(-.72,.58,.76));
    vec3 sky=world(vUv)*.81;
    sky*=exp(-.61*dot(uv,uv));
    vec2 p=uv/uScale+impulse*.043;
    float r=length(p);
    float a=atan(p.y,p.x);
    // A sparse outer dial turns much more slowly than the object.
    float outer=abs(r-1.131);
    float hour=cos(12.*a-.24*t);
    float mark=step(.981,hour)*exp(-65.*outer);
    sky+=vec3(.7,.59,.43)*(exp(-outer*443.)*.26+mark*.91);
    float axis=.28+.2*sin(t*.51);
    mat2 spin=turn(t), bank=turn(axis), tilt=turn(uTilt);
    vec2 ring=bank*p;
    float lengthA=length(vec2(ring.x,ring.y*2.86));
    float lines=exp(-abs(lengthA-1.34)*235.)+.47*exp(-abs(lengthA-1.38)*143.);
    float ticks=step(.81,cos(120.*a-.24*t))*exp(-abs(r-1.064)*86.);
    vec3 etch=vec3(.48,.64,.83)*(exp(-abs(r-1.013)*245.)*.75+ticks);
    vec3 gold=vec3(.96,.77,.49);
    sky+=etch+gold*lines*.53;
    vec3 base=vec3(ring,0.);
    base.yz=tilt*base.yz;
    base.xy=spin*base.xy;
    vec3 direction=vec3(0.,0.,1.);
    direction.yz=tilt*direction.yz;
    direction.xy=spin*direction.xy;
    float depth=-1.;
    if(r<1.02){
        float z=sqrt(1.041-r*r);
        vec3 hit=base;
        for(int i=0;i<34;i++){
            hit=base+direction*z;
            float d=shape(hit);
            if(d<.0023) {
                vec3 n=normal(hit);
                n.xy=transpose(spin)*n.xy;
                n.yz=transpose(tilt)*n.yz;
                n.xy=transpose(bank)*n.xy;
                float cavity=.51+.49*clamp(5.*(r-.18),0.,1.);
                if(length(hit)<uPearl+.026) cavity=.96;
                sky=chrome(n,lamp,cavity);
                depth=z;
                break;
            }
            z-=d*.68;
            if(z<-.99) break;
        }
    }
    // Two tiny separate worlds traverse the same ellipse. Their radii beat
    // against one another. The far semicircle disappears behind the sculpture.
    for(int i=0;i<2;i++){
        float side=i==0 ? 1. : -1.;
        float pulse=i==0 ? uLeft : uRight;
        float angle=t*.69+1.1;
        vec2 pos=vec2(1.34*cos(angle),.4685*sin(angle))*side;
        vec2 diff=ring-pos;
        float rad=.052+.053*pulse;
        if(-1.255*sin(angle)*side>depth || r>.99) {
            if(length(diff)<rad){
                vec2 xy=transpose(bank)*diff/rad;
                sky=chrome(vec3(xy,sqrt(max(0.,1.-dot(xy,xy)))),lamp,1.);
            }
            sky+=gold*spark(diff-rad*vec2(-.3,.56))*(.3+.8*pulse);
        }
    }
    sky+=gold*spark(p-1.012*vec2(cos(.71*t),sin(.71*t)))*.76;
    fragColor=vec4(max(vec3(0.),sky),1.);
}`;

/** Orthographic rays through a fluted torus and its central pearl. */
export function createArmillary() {
    return defineShaderPlugin({
        id: 'Armillary', category: 'transformer', capabilities: ['celestial'],
        inputs: [
            { name: 'palette', type: 'palette', required: true },
            { name: 'sky', type: 'color-texture', required: true },
            { name: 'reflection', type: 'color-texture', required: false },
            { name: 'field', type: 'vector-field', required: true },
        ],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT, gpuCost: 2,
        character: character({ geometricOrder: 0.78, motionEnergy: 0.45, dominance: 'primary' }),
        presenceFlags: ['reflection'],
        parameters: { split: 0, opal: 0, lobes: 3, tilt: 0.48, flute: 0.10, turn: 0, scale: 0.4, pearl: 0.21, left: 0.5, right: 0.5 },
        bindings: [
            { parameter: 'split', feature: 'unfold', outputRange: [0, 1], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'opal', feature: 'confluence', outputRange: [0, 1], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'lobes', feature: 'mid', outputRange: [3, 5], attack: 3, release: 4, curve: 'linear' },
            { parameter: 'tilt', feature: 'unfold', outputRange: [0.25, 0.94], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'flute', feature: 'bass', outputRange: [0.045, 0.14], attack: 0.26, release: 0.5, curve: 'linear' },
            { parameter: 'turn', feature: 'mid', mode: 'rate', outputRange: [0.17, 0.46], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'scale', feature: 'unfold', outputRange: [0.37, 0.46], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'pearl', feature: 'confluence', outputRange: [0.14, 0.28], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'left', feature: 'leftPulse', outputRange: [0, 1], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'right', feature: 'rightPulse', outputRange: [0, 1], attack: 0, release: 0, curve: 'linear' },
        ],
    });
}
