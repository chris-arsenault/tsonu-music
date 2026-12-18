import { value } from '../score';
import { character, defineShaderPlugin } from '../define';

// Coordinates are in units of the shorter edge. Both decks can project the same sky
// and orbit during a handoff, even though they have different seeds and ages.
const HEADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uHue;
const float TAU=6.2831853;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec3 foil(float a){
    vec3 c=.53+.47*cos(TAU*(uHue+a+vec3(.0,.68,.34)));
    return c*c+.032;
}
float line(float d,float width){return exp(-abs(d)*width);}
`;

// Edge-on luminous sheets. Increasing curl folds a horizon into an auroral tunnel.
// Separate the crests by depth so they move past one another as the viewpoint travels.
const FIELD = `
uniform sampler2D uField;
vec2 current(){
    return texelFetch(uField,ivec2(vUv*vec2(textureSize(uField,0))),0).xy;
}`;

const SKY = HEADER + FIELD + `
uniform float uTide;
uniform float uCurl;
uniform float uRoll;
uniform float uTravel;
uniform float uGlow;
void main(){
    vec2 p=turn(uRoll)*(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    p+=.036*current();
    float r=length(p), a=atan(p.y,p.x);
    float t=uTravel;
    vec3 sky=vec3(.004,.006,.017)+foil(.06)*.055*exp(-2.*r);
    for(int i=0;i<7;i++){
        float z=float(i)*.145;
        float arc=r-.135-.46*z+.043*cos(a*5.+t-z*5.)+.028*sin(3.*a-t+z*6.);
        float ridge=p.y-.35*z+.15+.124*sin(4.*p.x+t+z*4.)
                   +.051*cos(11.*p.x-t*2.+z*7.)+.018*sin(32.*p.x+z*7.+t);
        float d=ridge*(1.-uCurl)+arc*uCurl;
        d+=.042*uTide*sin(17.*p.x-7.*p.y+t*2.+z*4.);
        float curtain=pow(.5+.5*cos(153.*p.x+7.*sin(p.y*5.+t)+z*4.),6.);
        vec3 ink=foil(.11*z+.095*sin(t+p.x*3.))+.32*foil(.52+z*.09);
        sky+=ink*(.19*line(d,19.)+(.21+curtain*.73)*line(d,46.)+.85*line(d,392.));
        sky+=vec3(1.,.79,.46)*line(d+.012,480.)*(.1+.5*curtain);
    }
    vec2 tile=p*79.+vec2(sin(t),cos(t));
    float s=fract(sin(dot(floor(tile),vec2(41.13,95.32)))*1723.75);
    float star=step(.965,s)*line(length(fract(tile)-.5),13.);
    fragColor=vec4(sky*(.84+uGlow*.5)+star*vec3(.81,.97,1.4),1.);
}`;

// A second, independently placed object. Nested engraved loops unfold into an
// iridescent rosette. The centre is open so the first subject can pass through.
const SATELLITE = HEADER + FIELD + `
uniform float uBearing;
uniform float uBank;
uniform float uLace;
uniform float uOrbit;
uniform float uRadius;
uniform float uAttack;
void main(){
    vec2 p=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    p-=.021*current();
    p-=vec2(cos(uOrbit),.48*sin(2.*uOrbit))*uBearing;
    p=turn(uOrbit)*p/max(.025,uRadius*(1.+.16*uAttack));
    p.y*=uBank;
    float r=length(p), a=atan(p.y,p.x);
    float lobe=.23*cos(5.*a+uOrbit)+.092*cos(9.*a-uOrbit);
    float tube=r-.88-uLace*lobe;
    float twist=sin(a*3.+uOrbit*2.);
    vec3 light=vec3(0.);
    for(int i=-3;i<=3;i++){
        float k=float(i);
        float d=tube-k*.056*(1.1+.75*twist);
        float glint=pow(.5+.5*cos(6.*a-k*.41+uOrbit),9.);
        vec3 gold=vec3(1.8,1.1,.43)*glint;
        vec3 metal=foil(.12*twist+k*.032+.19)+gold;
        light+=metal*(.31*line(d,47.)+line(d,174.));
        light+=vec3(1.,.91,.72)*glint*.42*line(d,13.);
    }
    float etch=pow(.5+.5*cos(a*120.),8.)*line(tube+.32,46.);
    fragColor=vec4(light*(.9+.86*uAttack)+etch*foil(.5),1.);
}`;

const LENS = HEADER + `
uniform sampler2D uSource;
uniform sampler2D uSky;
uniform sampler2D uSatellite;
uniform sampler2D uMaterial;
uniform float uContour;
uniform float uZoom;
uniform float uPan;
uniform float uLift;
uniform float uRoll;
uniform float uIris;
uniform float uFilm;
uniform float uLight;
uniform float uTransit;
uniform float uBearing;
uniform float uBend;
uniform float uPulse;
vec3 readPlate(sampler2D plate,vec2 q){
    ivec2 size=textureSize(plate,0);
    return texelFetch(plate,clamp(ivec2(q*vec2(size)),ivec2(0),size-1),0).rgb;
}
void main(){
    vec2 aspect=uResolution/min(uResolution.x,uResolution.y);
    vec2 p=(vUv-.5)*aspect;
    vec2 q=turn(uRoll)*(p-vec2(uPan,uLift));
    float r=length(q);
    q*=1.+uBend*r*r;
    vec2 uv=.5+q/(aspect*uZoom);
    // Mirror the frame at long camera excursions, retaining fine line work.
    vec3 body=readPlate(uSource,1.-abs(mod(uv,2.)-1.));
    vec3 sky=readPlate(uSky,vUv);
    vec3 orbit=readPlate(uSatellite,vUv);
    float l=dot(body,vec3(.2126,.7152,.0722));
    // The second image refracts through bright strokes. Its contours emerge
    // inside the drawing before taking over the aperture during a texture cue.
    vec3 pigment=readPlate(uMaterial,vUv);
    float relief=clamp(dot(pigment,vec3(.48,.32,.2)),0.,1.);
    vec3 enamel=foil(.23*sin(6.*r-uBearing)+.38*l+.11*q.y+.37*relief);
    body+=pigment*(.6*min(l,1.)+.06)*uFilm;
    body*=max(vec3(.17),1.+uFilm*(enamel*1.98-.72));
    float rim=length(p/aspect)*1.42;
    // Keep the drawing's high lights visible while opening its negative space.
    float reveal=clamp((uIris-.29+rim*.55-.55*min(l,1.))*2.,0.,1.);
    float cut=dot(p,vec2(cos(uBearing),sin(uBearing)))+.13*sin(9.*q.y+uBearing);
    float edge=(.25+.5*length(aspect))*(1.-2.*uTransit);
    if(uContour>2.5){
        cut=1.35*(relief-.31)+.11*sin(19.*p.x+uBearing);
    }else if(uContour>1.5){
        float row=floor(vUv.y*29.);
        cut=p.x+.17*sin(row*17.+uBearing);
    }else if(uContour>.5){
        cut=.42-1.24*length(p/aspect)+.064*cos(8.*atan(p.y,p.x)-uBearing);
    }
    float curtain=clamp((cut-edge)*4.+.5,0.,1.);
    float aperture=reveal+(1.-reveal)*curtain;
    vec3 colour=body*(1.-aperture)+sky*aperture;
    colour+=orbit*uLight*(.48+.52*aperture+.31*uPulse);
    colour+=line(cut-edge,56.)*vec3(1.,.76,.48)*uTransit;
    fragColor=vec4(colour,1.);
}`;

export function stageDefinitions() {
    const field = { name: 'field', type: 'vector-field', required: true } as const;
    const outputs = [{ name: 'color', type: 'color-texture' }] as const;
    return [
        defineShaderPlugin({
            id: 'Meridian', category: 'source', capabilities: ['landscape'],
            inputs: [field], outputs: [...outputs], fragment: SKY, activationWeight: 0,
            character: character({ geometricOrder: 0.42, motionEnergy: 0.27 }),
            bindings: [
                value('hue', 'unfold', 0.48, 0.79), value('tide', 'leftPulse', -1, 1),
                value('curl', 'confluence', 0, 1), value('roll', 'unfold', -0.25, 0.25),
                { ...value('travel', 'mid', 0.15, 0.63), mode: 'rate' }, value('glow', 'swell', 0, 1),
            ],
            parameters: { hue: 0.55, tide: 0.5, curl: 0, roll: 0, travel: 0, glow: 0 },
        }),
        defineShaderPlugin({
            id: 'Guilloche', category: 'source', capabilities: ['celestial'],
            inputs: [field], outputs: [...outputs], fragment: SATELLITE, activationWeight: 0,
            character: character({ geometricOrder: 0.92, motionEnergy: 0.52 }),
            bindings: [
                value('hue', 'unfold', 0, 0.3), value('bearing', 'unfold', 0.04, 0.39),
                value('bank', 'leftPulse', 1, 2), value('lace', 'confluence', 0, 1),
                { ...value('orbit', 'swell', 0.28, 0.85), mode: 'rate' },
                value('radius', 'unfold', 0.1, 0.38), value('attack', 'trebleExcite', 0, 1, 0.015, 0.14),
            ],
            parameters: { hue: 0.1, bearing: 0.4, bank: 1, lace: 0, orbit: 0, radius: 0.16, attack: 0 },
        }),
        defineShaderPlugin({
            id: 'StageLens', category: 'compositor', capabilities: ['perspective'],
            inputs: ['source', 'sky', 'satellite', 'material'].map(name => ({ name, type: 'color-texture', required: true })),
            outputs: [...outputs], fragment: LENS, activationWeight: 0,
            character: character({ geometricOrder: 0.6, motionEnergy: 0.35 }),
            bindings: [
                value('hue', 'unfold', 0, 0.27), value('zoom', 'swell', 1.04, 1.34),
                value('pan', 'unfold', -0.1, 0.1), value('lift', 'confluence', -0.05, 0.05),
                value('roll', 'unfold', -0.28, 0.28), value('iris', 'unfold', -0.18, 0.38),
                value('film', 'swell', 0.1, 0.5), value('light', 'confluence', 0, 0.82),
                value('transit', 'unfold', 0, 0.48), value('bearing', 'unfold', 0, 3.14),
                value('contour', 'accent', 0, 3),
                value('bend', 'confluence', -0.16, 0.19), value('pulse', 'bass', 0, 1, 0.04, 0.21),
            ],
            parameters: {
                hue: 0, zoom: 1, pan: 0, lift: 0, roll: 0, iris: 0, film: 0, light: 0,
                transit: 0, contour: 0, bearing: 0, bend: 0, pulse: 0,
            },
        }),
    ];
}
