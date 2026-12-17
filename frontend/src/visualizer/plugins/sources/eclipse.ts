import { character, defineShaderPlugin } from '../define';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uTime;
uniform float uPhase;
uniform float uAura;
uniform float uRadius;
uniform float uArc;
uniform float uHasField;
uniform sampler2D uField;

float noise(vec2 p) {
    vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
void main() {
    vec2 uv=vUv;
    if(uHasField>.5) uv+=.026*texture(uField,vUv).rg;
    vec2 p=(uv-vec2(.5,.675))*uResolution/min(uResolution.x,uResolution.y);
    float t=uTime*.094+uPhase;
    float grain=noise(gl_FragCoord.xy);
    float r=length(p);
    float a=atan(p.y,p.x);
    float horizon=exp(-4.2*abs(uv.y-.49));
    vec3 cold=vec3(.009,.024,.064);
    vec3 rust=vec3(.81,.204,.063);
    vec3 apricot=vec3(1.,.53,.18);
    vec3 sky=cold+vec3(.19,.061,.061)*horizon;
    sky+=rust*exp(-4.9*r)*(.3+uAura)+apricot*.31*exp(-13.*abs(uv.y-.49));
    // Several orbital scales. A thin precessing ring passes over the other arcs.
    float rim=abs(r-uRadius);
    float corona=exp(-rim*33.)*(.38+.16*cos(63.*a+t)+.04*sin(193.*a-2.*t));
    float orbit=abs(r-uRadius*1.51);
    float ticks=step(.96,cos(a*128.+t));
    float brass=exp(-orbit*530.)*(.17+.23*sin(a*4.+t))
        +exp(-abs(r-uRadius*1.57)*130.)*ticks*.47
        +exp(-abs(r-uRadius*2.05)*620.)*.22
        +exp(-abs(r-uRadius*2.1)*840.)*.13;
    float satellite=length(p-uRadius*2.05*vec2(cos(t),sin(t)));
    brass+=exp(-satellite*198.)+step(satellite,.005)*.35;
    sky+=apricot*(brass+corona*uAura);
    vec2 grid=p*190.;
    vec2 id=floor(grid);
    float glint=noise(id);
    float stars=step(.987,glint)*exp(-16.*dot(fract(grid)-.5,fract(grid)-.5));
    sky+=vec3(.36,.46,.61)*stars*(.55+.42*cos(t*4.+glint*810.));
    if(r<uRadius) {
        vec2 occult=p-uRadius*vec2(.26*cos(t),.42+.26*sin(t));
        float disc=step(uRadius*uArc,length(occult));
        sky=vec3(.039,.015,.052)+vec3(.2,.049,.045)*pow(r/uRadius,4.)
            +disc*(apricot+vec3(.24,.24,.21)*horizon);
    }
    sky+=vec3(1.,.83,.45)*exp(-rim*620.)*.84;
    fragColor=vec4(sky*(.94+.12*grain),1.);
}`;

export function createEclipse() {
    return defineShaderPlugin({
        id: 'Eclipse', category: 'source', capabilities: ['celestial'],
        inputs: [{ name: 'field', type: 'vector-field', required: false }],
        presenceFlags: ['field'],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.85, motionEnergy: 0.14 }),
        parameters: { radius: 0.139, aura: 0.53, arc: 0.91 },
        bindings: [
            { parameter: 'radius', feature: 'bass', outputRange: [0.128, 0.149], attack: 0.38, release: 0.74, curve: 'linear' },
            { parameter: 'aura', feature: 'trebleExcite', outputRange: [0.31, 0.88], attack: 0.12, release: 0.58, curve: 'linear' },
            { parameter: 'arc', feature: 'mid', outputRange: [1.08, 0.66], attack: 1.2, release: 1.75, curve: 'linear' },
        ],
    });
}
