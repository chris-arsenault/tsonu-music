import { character, defineShaderPlugin } from '../define';
import { SWATCHES } from '../sources/pigments';

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uPhase;
uniform float uTurn;
uniform float uPetals;
uniform float uRadius;
uniform float uSpread;
uniform float uEdge;
uniform float uRegister;
uniform float uPaper;
uniform float uAperture;
uniform sampler2D uOil;
uniform sampler2D uWater;
${SWATCHES}
float rand(vec2 p) {
    vec3 z=fract(p.xyx*vec3(.103,.109,.121));
    z+=dot(z,z.yzx+23.12);
    return fract((z.y+z.z)*z.x);
}
float dots(vec2 p, float v) {
    vec2 d=fract(mat2(.8,.6,-.6,.8)*p)-.5;
    return step(dot(d,d),.149*v);
}
void main(){
    float size=min(uResolution.x,uResolution.y);
    vec2 p=(vUv-.5)*uResolution/size;
    ivec2 xy=ivec2(gl_FragCoord.xy);
    vec3 oil=texelFetch(uOil,xy,0).rgb;
    vec3 water=texelFetch(uWater,xy,0).rgb;
    vec3 key=ink(0.);
    vec3 shadow=ink(1.);
    vec3 cool=ink(2.);
    vec3 hot=ink(3.);
    vec3 gold=ink(4.);
    vec3 paper=ink(5.);
    float t=uPhase+uTurn;
    float grain=rand(floor(gl_FragCoord.xy));
    float detail=min(126.,size*.174);
    // An unprinted margin around each pool lets the inner contour breathe.
    float a=oil.r+.19*(water.r-.5);
    float b=water.r+.15*(oil.r-.5);
    float rim=abs(a-.62);
    vec3 pigment=key+shadow*(.13+oil.g*.25);
    if(b>.39) pigment=shadow*(.6+.41*water.g);
    if(b>.55) pigment=cool*(.55+.45*water.g);
    if(b>.7) pigment=hot*(.48+.49*oil.g);
    if(a>.52) pigment=hot*(.74+.34*oil.g);
    if(a>.65) pigment=gold*(.61+.51*water.g);
    if(a>.75) pigment=shadow+hot*.31*water.g;
    if(a>.88) pigment=cool*(.47+.45*oil.g);
    if(a>.96) pigment=gold;
    if(rim<.021||abs(b-.55)<.013) pigment=key;
    if(rim<.007) pigment=paper;
    if(oil.b>.34) pigment=key;
    if(abs(oil.b-.36)<.039) pigment=paper;
    if(oil.b>.55) pigment=cool;
    if(water.b>.31&&a<.55) pigment=gold;
    // Dots in the second colour are offset from the key plate on attacks.
    float cross=dots(p*detail+.27*uRegister,water.r);
    pigment*=1.-uPaper*cross*.42;
    pigment+=hot*cross*(.21+.21*uRegister);

    // Cut a flower out of both exposures. Successive scalloped outlines twist
    // into one another as in the lobes of a spirograph.
    vec2 centre=p+.032*vec2(sin(.9*t),cos(1.2*t));
    float r=length(centre)/uRadius;
    float theta=atan(centre.y,centre.x);
    float angle=theta+t+.32*sin(r*3.+t)+.14*sin(theta*3.+t);
    // Keep both angular frequencies integral so no seam crosses the paper.
    float count=floor(uPetals);
    float phase=fract(uPetals)*1.570796327;
    vec2 harmonics=vec2(cos(phase),sin(phase));
    vec2 frequencies=vec2(count,count+1.);
    float fold=clamp(dot(harmonics,cos(angle*frequencies)),-1.,1.);
    float lobe=.5+.5*fold;
    float petal=pow(lobe,.42);
    float edge=.68+uSpread*petal+.078*(a-b)+.025*sin(3.*theta-t);
    float dist=r-edge;
    float line=abs(dist);
    float thread=abs(fract((edge-r)*13.+.31*sin(theta*3.+t))-.5);
    float second=r-.44-.067*dot(harmonics,cos((angle-.31)*frequencies))-.037*(a-b);
    float centreLine=abs(r-.24);
    if(dist<.084){
        pigment=key;
        if(dist<.052) pigment=hot;
        if(dist<.025) pigment=gold;
        if(dist<.005) pigment=key;
        if(dist<-.023) {
            pigment=hot*(.84+.3*b);
            if(lobe>.6) pigment=gold*(.8+.3*a);
            if(lobe>.87) pigment=hot;
            if(lobe>.978&&dist<-.13) pigment=paper;
            if(thread<.084) pigment*=.48;
            if(dist>-.11) pigment=cool;
            if(abs(dist+.127)<.012) pigment=key;
            if(abs(dist+.063)<.014) pigment=shadow;
            if(a>.64) pigment=shadow+cool*(.19+.42*oil.g);
            if(abs(a-.64)<.007) pigment=paper;
            if(second<.09) pigment=shadow;
            if(second<.068) pigment=gold;
            if(second<.039) pigment=key;
            if(second<.012) pigment=cool*(.6+.36*water.g);
            if(second<-.045) pigment=hot;
            if(second<-.069) pigment=key;
        }
        if(r<.26) pigment=gold;
        if(r<.215) pigment=hot;
        if(r<.164) pigment=shadow;
        if(r<.142) pigment=key+cool*.13*oil.g;
        if(r<.084+.023*cos(11.*theta+6.*t)) pigment=paper;
        if(r<.047) pigment=key;
        float beads=step(.81,dot(harmonics,cos(3.*frequencies*theta+t*5.)));
        if(centreLine<.014&&beads>.5) pigment=key;
        // The flower opens an eye. Taper the lids to a point at either end,
        // retaining the flower underneath until the lids have parted.
        vec2 gaze=centre/uRadius;
        gaze.y+=.047*sin(t)*gaze.x;
        float lid=abs(gaze.y)-uAperture*(1.-pow(abs(gaze.x)/.566,1.76));
        float drawn=clamp(uAperture*12.,0.,1.);
        if(uAperture>.001 && abs(gaze.x)<.59 && lid<.039*drawn){
            pigment=key;
            if(lid<.028*drawn) pigment=gold;
            if(lid<.019*drawn) pigment=key;
            if(lid<0.) {
                pigment=paper*(.73+.23*oil.g);
                vec2 iris=gaze-vec2(.093*sin(1.36*t),.037*cos(t));
                float pupil=length(iris);
                float ray=atan(iris.y,iris.x);
                float strand=sin(61.*ray+sin(57.*pupil)+3.*t)+cos(24.*ray-13.*pupil);
                if(pupil<.219) pigment=key;
                if(pupil<.203) pigment=hot;
                if(pupil<.183) pigment=cool*(.71+.23*strand);
                if(pupil<.135+.008*strand) pigment=gold;
                if(pupil<.113) pigment=shadow;
                if(pupil<.099) pigment=key;
                if(length(iris-vec2(-.043,.054))<.037||length(iris-vec2(.032,.061))<.015) pigment=paper;
            }
        }
        if(line<.008+uEdge*.006) pigment=paper;
    }
    pigment*=.9+.19*grain;
    float corner=dot(p,p);
    float lamp=exp(-.93*corner);
    fragColor=vec4(pigment*(.39+.71*lamp)+.02*paper*grain,1.);
}`;

export function createOverprint() {
    return defineShaderPlugin({
        id: 'Overprint', category: 'compositor', capabilities: ['procedural'],
        inputs: [
            { name: 'oil', type: 'color-texture', required: true },
            { name: 'water', type: 'color-texture', required: true },
            { name: 'palette', type: 'palette', required: true },
        ],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.67, motionEnergy: 0.39, dominance: 'primary' }),
        parameters: { turn: 0, petals: 7, radius: 0.37, spread: 0.35, edge: 0.1, register: 0, paper: 0.86, aperture: 0 },
        bindings: [
            { parameter: 'turn', feature: 'mid', mode: 'rate', outputRange: [0.03, 0.27], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'petals', feature: 'bass', outputRange: [5, 11], attack: 1, release: 1, curve: 'linear' },
            { parameter: 'radius', feature: 'unfold', outputRange: [0.27, 0.42], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'spread', feature: 'bass', outputRange: [0.22, 0.44], attack: 0.15, release: 0.32, curve: 'linear' },
            { parameter: 'edge', feature: 'trebleExcite', outputRange: [0, 1], attack: 0.04, release: 0.4, curve: 'linear' },
            { parameter: 'register', feature: 'transient', outputRange: [0, 1], attack: 0.03, release: 0.3, curve: 'linear' },
            { parameter: 'aperture', feature: 'unfold', outputRange: [0, 0.29], attack: 0.5, release: 0.5, curve: 'linear' },
            { parameter: 'paper', feature: 'confluence', outputRange: [0.39, 1], attack: 0, release: 0, curve: 'linear' },
        ],
    });
}
