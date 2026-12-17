import { character, defineShaderPlugin } from '../define';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform sampler2D uField;
uniform float uHasField;
uniform float uPhase;
uniform float uTime;
uniform float uBloom;
uniform float uCut;
uniform float uTurn;
uniform float uRadius;
uniform float uReducedMotion;

const float TAU=6.2831853;
float facet(vec2 p) {
    return abs(sin(127.*p.y+6.*sin(p.x*33.))*sin(p.x*161.+p.y*38.));
}
float jewel(vec2 p, float r) {
    float d=abs(length(p)-r);
    return exp(-d*290.)+.16*exp(-d*48.);
}
void main() {
    vec2 p=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    vec3 field=texture(uField,vUv).rgb*uHasField*(1.-uReducedMotion);
    p+=field.xy*.009;
    p*=5.35/max(.2,uRadius);
    float r=length(p);
    float t=uPhase+uTurn*(1.-uReducedMotion);
    float sectors=7.+floor(4.*fract(uPhase*8.71));
    float angle=atan(p.y,p.x)+t;
    float spoke=mod(angle+3.14159/sectors,TAU/sectors)-3.14159/sectors;
    vec2 petal=r*vec2(cos(spoke),abs(sin(spoke)));
    float lens=length((petal-vec2(.54,-.17))*vec2(.74,1.))-uCut;
    float vein=abs(petal.y-.05*sin(petal.x*12.+t));
    vec3 brass=vec3(1.,.68,.28);
    vec3 turquoise=vec3(.032,.71,.62);
    vec3 violet=vec3(.24,.058,.42);
    vec3 garnet=vec3(.84,.063,.19);
    vec3 glass=violet*(.38+.48*cos(2.*angle+3.*r));
    if (lens<0.) glass=turquoise*(.65+.29*sin(15.*petal.x+4.*t));
    if (length(petal-vec2(.81,0.))<.107) glass=garnet;
    if (r<.29) glass=vec3(.082,.35,.86);
    if (r>.9) glass=violet*.17;
    float rim=min(abs(lens),min(vein,abs(r-.3)));
    float leading=step(.011,rim);
    glass*=leading*(.45+.7*facet(petal)+.3*sin(6.*angle+t+22.*r));
    float detail=jewel(petal-vec2(.81,0.),.107)+jewel(p,.295)+jewel(p,.912)+jewel(p,.967);
    detail+=exp(-250.*abs(rim-.012))*.76;
    float cut=cos(sectors*angle);
    detail+=exp(-200.*abs(r-.25-.048*cut));
    float flare=exp(-r*9.)+exp(-abs(r-.93)*26.)*.11;
    vec3 color=glass*(.75+uBloom)+brass*(detail*.76+flare*2.1);
    color*=1.+field.b*.68;
    if (r>1.) {
        float lattice=abs(sin(19.*p.x)*cos(19.*p.y));
        color=vec3(.017,.011,.049)+violet*exp(-lattice*23.)*.24;
    }
    vec2 ray=p/max(r,.01);
    color+=vec3(.08,.22,.28)*exp(-r*1.9)*(.61+.4*cos(43.*ray.y+15.*ray.x+uTime*.42));
    fragColor=vec4(max(vec3(0.),color),1.);
}`;

/** Leaded glass, with the motion of a field visible in its refraction. */
export function createRoseWindow() {
    return defineShaderPlugin({
        id: 'RoseWindow', category: 'source', capabilities: ['radial'],
        inputs: [{ name: 'field', type: 'vector-field', required: false }],
        presenceFlags: ['field'],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.91, motionEnergy: 0.36 }),
        parameters: { turn: 0, bloom: 0.57, cut: 0.285, radius: 1 },
        bindings: [
            { parameter: 'turn', mode: 'rate', feature: 'mid', outputRange: [0.036, 0.38], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'bloom', feature: 'trebleExcite', outputRange: [0.3, 1.17], attack: 0.08, release: 0.46, curve: 'linear' },
            { parameter: 'cut', feature: 'bass', outputRange: [0.22, 0.34], attack: 0.26, release: 0.45, curve: 'linear' },
            { parameter: 'radius', feature: 'lowMid', outputRange: [0.92, 1.08], attack: 1.67, release: 2.2, curve: 'sqrt' },
        ],
    });
}
