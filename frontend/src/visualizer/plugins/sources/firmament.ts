import { character, defineShaderPlugin } from '../define';
import { SWATCHES } from './pigments';

// The visible section of the panorama. The horizon must survive being wrapped around very small
// forms, so a thin white strip sits directly against the deepest part of the sky.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uResolution;
uniform float uTime;
uniform float uPhase;
uniform sampler2D uField;
uniform float uHasField;
uniform float uDusk;
uniform float uWind;
uniform float uBeacon;
${SWATCHES}
float rand(vec2 p) {
    vec3 r=fract(p.xyx*vec3(.1231,.0973,.1937));
    r+=dot(r,r.yzx+17.71);
    return fract((r.x+r.z)*r.y);
}
void main(){
    vec2 uv=(vUv-.5)*uResolution/min(uResolution.x,uResolution.y);
    float a=(.5+.212*uv.x)*6.2831853;
    float y=.71*uv.y+.128;
    if (uHasField>.5) y+=texelFetch(uField,ivec2(vUv*vec2(textureSize(uField,0))),0).y*.031;
    float t=uPhase+uTime*.08;
    vec3 night=ink(0.), haze=ink(1.), pole=ink(2.);
    vec3 flame=ink(3.), sun=ink(4.), white=ink(5.);
    float ridge=.014*sin(a*9.+t)+.01*sin(a*14.+2.*t)+.004*cos(31.*a+t)
        +.002*cos(a*79.)+.0012*sin(184.*a+3.*t);
    float h=y-ridge*uWind;
    float star=pow(max(0.,cos(a-2.19-.18*sin(t))),12.);
    vec3 dusk=flame*flame*uDusk+sun*sun*star;
    float cloud=.4+.29*sin(7.*a+14.*y+3.*sin(4.*a+26.*y+t)+t);
    vec3 sky=night*.4+haze*haze*(.04+cloud*exp(-abs(y-.17)*9.));
    sky+=pole*pole*(.04+.31*cloud)*exp(-12.*abs(y-.135));
    sky+=dusk*exp(-21.*abs(y-.03));
    sky+=white*.54*exp(-abs(y-.49)*21.);
    float disc=length(vec2((a-2.37)*.533,y-.068));
    sky+=sun*.28*exp(-18.*disc);
    float cover=clamp((.061-disc)*uResolution.y*.53+.5,0.,1.);
    vec3 solar=sun*(.42+3.7*y)+white*.28;
    sky+=(solar-sky)*cover;
    vec2 grid=uv*77.;
    vec2 id=floor(grid),q=fract(grid)-.5;
    float s=rand(id);
    float flare=step(.95,s)*exp(-dot(q,q)*51.)*(.6+.36*cos(s*170.+t*5.));
    sky+=white*flare*(1.-cover);
    vec2 dust=uv*237.;
    float frost=rand(floor(dust));
    sky+=pole*step(.984,frost)*exp(-29.*dot(fract(dust)-.5,fract(dust)-.5))*.52;
    if(h<0.) {
        float line=.5+.5*sin(3.1/(.061-y*.86)+a*2.+t);
        sky=night*.24+pole*pole*.11*exp(-abs(y)*9.)+haze*.15*line*exp(-abs(y)*18.);
        sky+=flame*.55*exp(-abs(y+.27+.013*sin(a*6.+t))*12.);
        float seq=rand(vec2(0.,floor(y*514.-t*1.5)));
        float glitter=exp(-abs(a-2.37+seq*.067-.033)*(11.+5.*line));
        sky+=sun*sun*glitter*(seq*.82+.33*line)*exp(-abs(y)*4.);
        sky+=pole*.08*exp(-100.*abs(y+.11))*rand(floor(grid*vec2(.5,4.)));
        sky+=sun*star*.11*line*exp(-abs(y)*5.);
    }
    sky+=exp(-abs(h)*169.)*(white*.91+uBeacon*sun);
    fragColor=vec4(sky,1.);
}`;

export function createFirmament() {
    return defineShaderPlugin({
        id: 'Firmament', category: 'source', capabilities: ['celestial'],
        inputs: [
            { name: 'palette', type: 'palette', required: true },
            { name: 'field', type: 'vector-field', required: false },
        ],
        presenceFlags: ['field'],
        outputs: [{ name: 'color', type: 'color-texture' }],
        activationWeight: 0, fragment: FRAGMENT,
        character: character({ geometricOrder: 0.56, motionEnergy: 0.12 }),
        parameters: { dusk: 0.61, wind: 0.7, beacon: 0.21 },
        bindings: [
            { parameter: 'dusk', feature: 'unfold', outputRange: [0.33, 0.73], attack: 0, release: 0, curve: 'linear' },
            { parameter: 'wind', feature: 'lowMid', outputRange: [0.27, 1.6], attack: 0.7, release: 1, curve: 'linear' },
            { parameter: 'beacon', feature: 'transient', outputRange: [0.09, 0.91], attack: 0.04, release: 0.42, curve: 'linear' },
        ],
    });
}
