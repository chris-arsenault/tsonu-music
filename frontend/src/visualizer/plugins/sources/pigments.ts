import { character, defineShaderPlugin } from '../define';

// The first three swatches hold a neighbouring hue family together. The next two
// flank its complement. A nearly neutral, warm white gives chrome a specular peak.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform float uHue;
uniform float uSpread;
uniform float uChroma;

// Inverse Oklab transform from Björn Ottosson. Shrink chroma along a radius
// of constant lightness when sRGB cannot display the requested pigment.
vec3 linearRGB(float L, vec2 ab) {
    vec3 lms = L + vec3(
        dot(ab, vec2(.3963377774, .2158037573)),
        dot(ab, vec2(-.1055613458, -.0638541728)),
        dot(ab, vec2(-.0894841775, -1.291485548)));
    lms *= lms*lms;
    return vec3(
        dot(lms, vec3(4.0767416621, -3.3077115913, .2309699292)),
        dot(lms, vec3(-1.2684380046, 2.6097574011, -.3413193965)),
        dot(lms, vec3(-.0041960863, -.7034186147, 1.707614701)));
}
bool inGamut(vec3 v) {
    return all(greaterThanEqual(v, vec3(0.))) && all(lessThanEqual(v, vec3(1.)));
}
vec3 pigment(float L, float c, float hue) {
    vec2 ab=vec2(cos(hue),sin(hue))*c;
    vec3 rgb=linearRGB(L,ab);
    if(!inGamut(rgb)) {
        float lo=0.,hi=1.;
        for(int i=0;i<6;i++) {
            float mid=lo+(hi-lo)*.5;
            if(inGamut(linearRGB(L,ab*mid))) lo=mid;
            else hi=mid;
        }
        rgb=linearRGB(L,ab*lo);
    }
    // The scene compositor works in display-referred values.
    rgb=max(rgb,vec3(0.));
    return vec3(rgb.r<.0031308 ? 12.92*rgb.r : 1.055*pow(rgb.r,1./2.4)-.055,
                rgb.g<.0031308 ? 12.92*rgb.g : 1.055*pow(rgb.g,1./2.4)-.055,
                rgb.b<.0031308 ? 12.92*rgb.b : 1.055*pow(rgb.b,1./2.4)-.055);
}
void main(){
    float h=radians(uHue);
    float d=radians(uSpread);
    float c=clamp(uChroma,0.,.37);
    float i=floor(vUv.x*6.);
    vec3 ink;
    if(i<1.) ink=pigment(.138,c*.23,h);
    else if(i<2.) ink=pigment(.41,c*.86,h+.52*d);
    else if(i<3.) ink=pigment(.77,c,h-d);
    else if(i<4.) ink=pigment(.61,c*1.17,h+3.141593+d);
    else if(i<5.) ink=pigment(.84,c,h+3.141593-d);
    else ink=pigment(.977,.019,h+3.141593);
    fragColor=vec4(ink,1.);
}`;

export const SWATCHES = `
uniform sampler2D uPalette;
vec3 ink(float index) {
    int w=textureSize(uPalette,0).x;
    return texelFetch(uPalette,ivec2(int((index+.5)*float(w)/6.),0),0).rgb;
}
`;

export function createPigments() {
    return defineShaderPlugin({
        id: 'Pigments', category: 'source', capabilities: ['palette', 'procedural'],
        inputs: [], outputs: [{ name: 'palette', type: 'palette' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ visualDensity: 0, motionEnergy: 0, dominance: 'supporting' }),
        parameters: { hue: 262, chroma: 0.23, spread: 39 },
        bindings: [
            { parameter: 'hue', feature: 'unfold', outputRange: [248, 281], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'spread', feature: 'mid', outputRange: [31, 48], attack: 1, release: 1, curve: 'linear' },
            { parameter: 'chroma', feature: 'lowMid', outputRange: [0.14, 0.24], attack: 1, release: 1, curve: 'linear' },
        ],
    });
}
