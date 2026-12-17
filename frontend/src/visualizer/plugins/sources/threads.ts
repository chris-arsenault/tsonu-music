import type { VisualPluginDefinition } from '../../core/plugin';
import type { GeometryPass } from '../../core/passes';
import { character } from '../define';
import { RIBBON_STRIDE, type Ribbon } from './ribbon-path';

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 aCentre;
layout(location=1) in vec3 aSide;
layout(location=2) in vec3 aNormal;
layout(location=3) in vec3 aSignal;
uniform float uPhase, uBend, uCharge, uCount, uLayer;
uniform float uBrightness;
uniform float uAir;
uniform float uFlare;
uniform vec2 uResolution;
uniform sampler2D uField;
uniform bool uHasField;
out vec3 vLight;

mat2 turn(float a) {
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c);
}
float hash(float i) {
    vec3 p=fract(vec3(i)*vec3(.1031,.11369,.13787));
    p+=dot(p,p.yzx+19.19);
    return fract((p.x+p.y)*p.z);
}
float sq(float x) { return x*x; }
void main() {
    float u=aSignal.x, heat=aSignal.y, spray=aSignal.z;
    float n=float(gl_InstanceID);
    float key=float(gl_VertexID)+n*613.;
    bool halo=uLayer>2.5;
    if (halo && gl_VertexID%8!=0) {
        gl_Position=vec4(2.,2.,0.,1.);
        gl_PointSize=1.;
        vLight=vec3(0.);
        return;
    }
    bool dust=uLayer>1.5 && !halo;
    float q=dust ? hash(key+7.) : (halo ? (n+.5)*.25 : n/(uCount-1.));
    float v=2.*q-1.;
    float band=sin(13.*q+1.5*sin(2.*u+uBend)+u*3.);
    float scatter=dust ? (hash(key)-.5)*(1.4+spray*12.) : 0.;
    float bow=v*(1.3+.75*sin(2.*u+uPhase))+.25*band+.04*sin(11.*u+7.*q+uBend);
    vec3 p=aCentre+(v+scatter)*(cos(bow)*aSide+sin(bow)*aNormal);
    p.z+=uAir*sin(4.*u+uPhase)*v+.008*sin(u*21.+hash(n+13.)*9.+uBend);
    p.yz=turn(.43+.72*sin(uBend*.83-.5))*p.yz;
    p.xz=turn(.48*cos(uPhase*.48))*p.xz;
    p.xy=turn(-.24+.47*sin(uBend*.39-1.)+.24*(uPhase-uBend))*p.xy;
    float size=min(uResolution.x,uResolution.y);
    vec2 pos=p.xy*vec2(1.+.31*uCharge,-1.+.2*uCharge)*(.63/max(.6,1.1-.235*p.z))*size/uResolution;
    if (uHasField) {
        ivec2 dims=textureSize(uField,0);
        ivec2 cell=clamp(ivec2((pos*.5+.5)*vec2(dims)),ivec2(0),dims-1);
        pos+=.12*texelFetch(uField,cell,0).rg;
    }
    if (dust) pos+=vec2(hash(key+321.),hash(key+456.))*.024-.012;
    gl_Position=vec4(pos,0.,1.);
    float flow=.5+.5*cos(2.*u-1.7*uPhase+.42*sin(3.*u+uBend));
    float line=pow(hash(n+61.),9.)*2.7+.055+.16*sq(band);
    float light=(.22+.76*sq(.5+.5*sin(3.*u-2.*uPhase+4.*q))+.5*flow+heat*4.)
        *uBrightness*(.22+1.35*sq(clamp(.55+.44*p.z,0.,1.)));
    float ember=clamp(q*1.7-.64+.67*uCharge+.2*cos(u+uPhase*.55),0.,1.);
    ember=sq(ember)*(3.-2.*ember);
    vec3 color=vec3(.12,.53,1.16)*(1.-ember)+vec3(1.26,.19,.072)*ember;
    color+=vec3(.25,.83,.26)*max(0.,(q-.8)*4.+.36*heat);
    color+=vec3(.62,.55,.12)*max(0.,(.16-q)*5.+.05*flow);
    if (dust) {
        line=pow(hash(key+917.),12.)*uFlare*(.3+.7*sq(sin(7.*u-3.*uPhase)));
    }
    float scale=size/480.;
    gl_PointSize=dust ? max(2.,scale*3.) : max(3.,scale*8.);
    float weight=uLayer<.5 ? .128*scale : (dust ? .32 : .012);
    vLight=color*line*light*weight*96./uCount;
    // Low-density light scattered by the same moving fibres. Each sample is an
    // emitter. No framebuffer convolution and no extra reading of temporal state.
    if (halo) {
        gl_PointSize=size*.19;
        vLight=(color+vec3(.12,.028,.22))*light*.0224;
    }
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vLight;
uniform float uLayer;
out vec4 fragColor;
void main() {
    float falloff=1.;
    if(uLayer>.5) {
        vec2 d=gl_PointCoord-.5;
        falloff=exp(-19.*dot(d,d));
    }
    fragColor=vec4(vLight*falloff,1.);
}`;

export function createThreadRenderer(): VisualPluginDefinition {
    return {
        id: 'ThreadRenderer', version: 1, category: 'source',
        inputs: [
            { name: 'path', type: 'geometry', required: true },
            { name: 'field', type: 'vector-field', required: false },
        ],
        outputs: [{ name: 'color', type: 'color-texture', required: false }],
        capabilities: ['curve'],
        character: character({ geometricOrder: 0.7, motionEnergy: 0.55, dominance: 'primary' }),
        cost: { cpu: 1, gpu: 2, memory: 1, renderPasses: 4, qualityScalable: true, dominant: false },
        activationRules: { activationWeight: 0 },
        parameters: { brightness: 0.78, air: 0.1, flare: 1 },
        defaultBindings: [
            { parameter: 'brightness', feature: 'rms', outputRange: [0.5, 1.14], attack: 0.25, release: 0.5, curve: 'linear' },
            { parameter: 'air', feature: 'treble', outputRange: [0.08, 0.32], attack: 0.18, release: 0.33, curve: 'linear' },
            { parameter: 'flare', feature: 'trebleExcite', outputRange: [0.6, 4], attack: 0.02, release: 0.13, curve: 'linear' },
        ],
        deactivationPolicy: 'fade',
        create(context) {
            const geometry = 'threads/' + context.instanceId;
            const shader = 'ThreadRenderer';
            const attributes = ['aCentre', 'aSide', 'aNormal', 'aSignal'].map(name => ({ name, components: 3 }));
            let path: Ribbon | undefined;
            let count = 96;
            return {
                initialize() { context.registerShader({ id: shader, vertex: VERTEX, fragment: FRAGMENT }); },
                activate() {}, deactivate() {}, destroy() {},
                update(frame) {
                    path = frame.readValue?.<Ribbon>(frame.inputs.path);
                    count = Math.max(20, Math.round(96 * (frame.particleScale ?? 1)));
                    if (path) frame.uploadGeometry({ id: geometry, attributes, data: path.samples });
                },
                render({ inputs, outputs }) {
                    const field = inputs.field;
                    function draw(layer: number, instanceCount: number): GeometryPass {
                        return {
                            kind: 'geometry', shader, geometry, primitive: layer ? 'points' : 'line-strip',
                            vertexCount: path ? path.samples.length / RIBBON_STRIDE : 0, instanceCount,
                            output: outputs.color, blend: 'add', clear: layer === 0,
                            inputs: field ? { uField: field } : {},
                            uniforms: {
                                uLayer: layer, uHasField: !!field, uCount: count,
                                uPhase: path?.phase ?? 0, uBend: path?.bend ?? 0, uCharge: path?.charge ?? 0,
                            },
                        };
                    }
                    return [draw(0, count), draw(1, count), draw(2, Math.ceil(count * 0.3)), draw(3, 4)];
                },
            };
        },
    };
}
