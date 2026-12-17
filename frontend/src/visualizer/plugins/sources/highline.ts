import { character, defineShaderPlugin } from '../define';
import { SWATCHES } from './pigments';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uPhase;
uniform float uTravel;
uniform float uTide;
uniform float uHeight;
uniform float uSignal;
uniform float uSun;
uniform float uDensity;
uniform float uHasField;
uniform sampler2D uField;
${SWATCHES}
float hash(vec2 v) {
    vec3 p=fract(v.xyx*vec3(.103,.097,.117));
    p+=dot(p,p.yzx+17.91);
    return fract((p.x+p.z)*p.y);
}
void main() {
    float side=min(uResolution.x,uResolution.y);
    vec2 p=(vUv-.5)*uResolution/side;
    vec2 field=vec2(0.);
    if(uHasField>.5) field=texelFetch(uField,ivec2(vUv*vec2(textureSize(uField,0))),0).xy;
    vec3 night=ink(0.);
    vec3 deep=ink(1.);
    vec3 cyan=ink(2.);
    vec3 hot=ink(3.);
    vec3 sun=ink(4.);
    vec3 white=ink(5.);
    float slide=uTravel+.29*uPhase;
    float y=p.y+.167;
    float grain=hash(gl_FragCoord.xy);
    float row=hash(vec2(floor(y*350.),.15));
    bool water=y<0.;
    if(water) {
        p.x+=field.x*uTide+.12*(row-.5);
        y=-y*(.75+.25*row)+.04*field.y;
    }
    vec2 q=vec2(p.x-uSun,y-.33);
    float radius=length(q);
    float r=.239;
    vec3 sky=night+deep*deep*(.24+.8*exp(-3.*abs(y-.36)));
    sky+=hot*hot*(.7*exp(-6.*abs(y-.205))+.47*exp(-6.*radius));
    sky+=sun*.41*exp(-8.*abs(y-.13));
    float band=fract(y*49.);
    if(radius<r && band>.63-1.56*y) sky=sun+hot*(.5-y)+white*y*.62;
    if(abs(radius-r-.021)<.0016) sky=cyan;
    vec2 stars=p*vec2(133.,122.);
    float dotLight=hash(floor(stars));
    if(dotLight>.993&&radius>r) sky+=white*exp(-69.*dot(fract(stars)-.5,fract(stars)-.5));
    // Overlapping silhouettes scroll at four depths. Windows are keyed to
    // addresses in the building so the lights travel with the walls.
    for(int i=0;i<4;i++) {
        float layer=float(i);
        float s=.76+layer*.37;
        float x=(p.x+slide*s*s)*uDensity/s;
        float block=floor(x);
        float key=hash(vec2(block,layer+uPhase));
        float local=fract(x)-.5;
        float width=.21+.28*key;
        float h=(.086+.45*key*key)*(.85-.128*layer)*uHeight;
        float crown=h+.033*key;
        if(abs(local)<.04 && y>h && y<crown+.069*key) sky=night;
        if(abs(local)<.032 && abs(y-crown-.07*key)<.004) sky=hot*(1.+uSignal);
        if(abs(local)<width*.63 && y<crown) sky=night+deep*.23;
        if(abs(local)>width || y>h) continue;
        vec2 grid=vec2(local*11.,y*107./s);
        vec2 cell=floor(grid);
        float lit=hash(cell+vec2(block,11.*layer));
        vec3 wall=night*(.59+.43*key)+deep*(.27-.076*layer);
        if(local<-.78*width) wall+=deep*.13;
        if(y>h-.003 && key>.38) wall+=hot*.72;
        if(abs(local-.78*width)<.027 && key>.6) wall+=cyan*(.48+.33*uSignal);
        if(lit>.61 && fract(grid.x)>.31 && fract(grid.y)>.54) {
            wall+=(lit>.84 ? sun : cyan)*(.17+.36*key+.37*uSignal);
        }
        // Light boxes and louvres on the faces of the near towers.
        if(layer>1.5 && key>.49 && local<-.092 && local>-.35 && y<h-.032 && y>h-.137){
            float sign=hash(floor(vec2(local*20.,y*160.))+block);
            wall=key>.74 ? hot : cyan;
            if(sign<.5 && abs(local+.22)<.084) wall*=.13;
        }
        sky=wall;
    }
    sky+=sun*exp(-abs(y-.008)*167.)*.86;
    if(water) sky*=cyan*(.5+.41*row)+.14;
    // Power lines, a crossarm and a moving train in the near plane.
    float rail=fract(.67*p.x+slide*1.84)-.5;
    float line=p.y-.351-.34*rail*rail;
    float cable=min(abs(line),min(abs(line+.049),abs(line+.014)));
    if(cable<.0022) sky=night*.31;
    if(abs(rail)>.488&&p.y<.48) sky=night;
    if(abs(rail)>.43&&abs(p.y-.446)<.006) sky=night;
    if(abs(rail)>.432&&abs(p.y-.425)<.008&&fract(rail*47.)<.5) sky=night;
    if(abs(p.y+.313)<.021){
        float car=fract(p.x*3.2-slide*16.);
        sky=night;
        if(car<.94 && p.y>-.316 && p.y<-.303) sky=fract(car*14.)>.31 ? sun : hot*.27;
        if(car<.92 && p.y<-.326) sky=hot*.61;
    }
    if(abs(p.y+.341)<.003) sky=night;
    if(p.y<-.34&&fract(rail*6.)<.07) sky=night;
    sky*=.96+.08*grain;
    fragColor=vec4(sky,1.);
}`;

export function createHighline() {
    return defineShaderPlugin({
        id: 'Highline', category: 'source', capabilities: ['procedural'],
        inputs: [
            { name: 'palette', type: 'palette', required: true },
            { name: 'field', type: 'vector-field', required: false },
        ],
        presenceFlags: ['field'], outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.81, motionEnergy: 0.49, dominance: 'primary' }),
        parameters: { travel: 0, tide: 0.08, height: 1, signal: 0.3, sun: 0.24, density: 15 },
        bindings: [
            { parameter: 'travel', feature: 'lowMid', mode: 'rate', outputRange: [0.014, 0.048], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'tide', feature: 'bass', outputRange: [0.05, 0.22], attack: 0.19, release: 0.44, curve: 'linear' },
            { parameter: 'height', feature: 'unfold', outputRange: [0.71, 1.03], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'signal', feature: 'trebleExcite', outputRange: [0.12, 1.3], attack: 0.06, release: 0.27, curve: 'linear' },
            { parameter: 'sun', feature: 'unfold', outputRange: [0.26, -0.26], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'density', feature: 'lowMid', outputRange: [14, 21], attack: 2.6, release: 3.2, curve: 'linear' },
        ],
    });
}
