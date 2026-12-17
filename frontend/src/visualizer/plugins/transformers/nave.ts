import { character, defineShaderPlugin } from '../define';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform sampler2D uSource;
uniform sampler2D uField;
uniform float uPhase;
uniform float uTime;
uniform float uTravel;
uniform float uLantern;
uniform float uRipple;
uniform float uAperture;
uniform float uReducedMotion;

float stroke(float d, float k) { return exp(-k*abs(d)); }
float grain(vec2 p) { return fract(52.982*fract(dot(p,vec2(.06711056,.00583715)))); }
void main() {
    float scale=min(uResolution.x,uResolution.y);
    vec2 p=(vUv-.5)*uResolution/scale;
    float t=uTime*(1.-.91*uReducedMotion);
    float slide=uTravel*(1.-uReducedMotion)+uPhase;
    float depth=-p.y-.153;
    float water=step(.0,depth);
    float wake=grain(vec2(0.,gl_FragCoord.y));
    if(depth>0.) {
        float wave=sin(1.67/(.04+depth)+p.x*11.+t*2.3)+.63*cos(p.x*16.-263.*depth+t*3.1);
        p.y=-p.y-.306+(.021+depth*.064)*uRipple*(wave+wake-.5);
        p.x+=(.016+.043*depth)*uRipple*(wake-.5);
    }
    float aperture=max(.2,uAperture);
    vec2 sampleAt=p*scale/uResolution+.5;
    ivec2 dim=textureSize(uSource,0);
    vec3 light=texelFetch(uSource,clamp(ivec2(sampleAt*vec2(dim)),ivec2(0),dim-1),0).rgb;
    float field=texture(uField,vUv).b;
    // Intersection with a family of coaxial pointed arches. Solving the two circles
    // in projected space gives the depth of the visible bay without ray marching.
    float x=abs(p.x);
    float y=max(.0,p.y);
    float arch=.39*x+sqrt(1.93*x*x+1.78*y*y);
    float opening=arch/1.78;
    float level=log(max(.00001,opening)/.205)/.474+slide;
    float bay=floor(level);
    float s=.205*exp(.474*(bay-slide));
    float d=opening/s-1.;
    float h=p.y/s;
    float ribs=stroke(d,200.)+.68*stroke(d-.029,281.)+.44*stroke(d-.063,314.);
    ribs+=.66*stroke(d-.41,230.)+.35*stroke(d-.418,470.);
    vec3 copper=vec3(1.,.46,.145);
    vec3 aqua=vec3(.06,.84,.72);
    float side=sign(p.x);
    float throb=.49+.36*cos(bay*2.61-t*1.42+uPhase+side*.7)+.22*field;
    float glow=stroke(d-.03,23.)*.62+stroke(d-.41,31.)*.18;
    float shaft=stroke(d-.27,19.);
    float flutes=pow(.5+.5*cos(162.*d),6.);
    float lead=stroke(d-.28,28.)*pow(.5+.5*cos(35.*h),10.);
    float inlay=stroke(abs(h+.26)-.054,192.)+stroke(h+.37,145.);
    float seam=abs(h-.51+.18*sin(12.*d));
    float crown=stroke(seam,220.)+stroke(seam-.027,110.);
    vec3 stone=vec3(.012,.011,.038)+vec3(.031,.03,.064)*flutes;
    stone+=vec3(.035,.011,.084)*cos(h*10.-d*2.);
    stone+=copper*(ribs*.42+glow*.31+.29*inlay+.21*crown)*(.42+throb);
    stone+=aqua*(shaft*(.1+.35*flutes)+lead*.74)*(.28+throb);
    // Suspended sconces in the recesses. The light moves from bay to bay.
    vec2 local=vec2((d-.14)*1.32,h-.026);
    float lantern=abs(local.x)+.51*abs(local.y);
    float chain=step(0.,local.y)*stroke(local.x,570.);
    stone+=copper*(stroke(lantern,.1e2)*.67+stroke(lantern-.049,213.)+chain*.32)*uLantern;
    stone+=vec3(1.,.86,.53)*stroke(lantern,46.)*uLantern*3.;
    // The innermost bay emerges out of the coloured light of its opening.
    float fog=clamp((opening/aperture-.169)*12.,0.,1.);
    vec3 color=light*(1.-fog)+stone*fog;
    color+=vec3(.034,.068,.092)*exp(-length(p)*3.)*(.45+throb*.6);
    if (water>.5) {
        color*=vec3(.39,.58,.71)*(.71+.38*wake);
        color+=aqua*(.13+.47*field)*stroke(depth,.33e2)*(.48+.52*wake);
    }
    color*=1.-.54*dot(vUv-.5,vUv-.5);
    fragColor=vec4(max(vec3(0.),color),1.);
}`;

/** Project an image into the far end of an arcade and reflect the whole scene in water. */
export function createNave() {
    return defineShaderPlugin({
        id: 'Nave', category: 'transformer', capabilities: ['perspective'],
        inputs: [
            { name: 'source', type: 'color-texture', required: true },
            { name: 'field', type: 'vector-field', required: true },
        ],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT, gpuCost: 2,
        character: character({ geometricOrder: 0.89, motionEnergy: 0.46, dominance: 'primary' }),
        parameters: { travel: 0, lantern: 1.17, ripple: 0.57, aperture: 1 },
        bindings: [
            { parameter: 'travel', feature: 'bass', mode: 'rate', outputRange: [0.08, 0.65], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'lantern', feature: 'transient', outputRange: [0.57, 1.89], attack: 0.04, release: 0.33, curve: 'linear' },
            { parameter: 'ripple', feature: 'treble', outputRange: [0.18, 0.89], attack: 0.1, release: 0.39, curve: 'linear' },
            { parameter: 'aperture', feature: 'lowMid', outputRange: [0.99, 1.13], attack: 1.42, release: 2.2, curve: 'sqrt' },
        ],
    });
}
