import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import { meshData, type Art } from './art.ts'
import { lighting, worldVertex, type Lighting } from './light.ts'

export function roadSurface(track: Track, art: Art, light: Lighting) {
  const surface = new THREE.ShaderMaterial({
    uniforms: {
      ...light,
      asphalt: { value: art.road },
      halfWidth: { value: track.info.width },
      lapLength: { value: track.length },
    },
    vertexShader: worldVertex,
    fragmentShader:
      lighting +
      /* glsl */ `
    varying vec3 world,N;
    varying vec2 tex;
    uniform float halfWidth,speed,lapLength;
    uniform sampler2D asphalt;
    uniform vec4 silhouettes[6];
    uniform int shadowCount;
    // Project a low body and a narrower roof directly onto the banked road.
    // Work in longitudinal and transverse units of the car's local footprint.
    float movingShadow(vec3 n){
      vec2 sun=sunDir.xz/max(.14,dot(sunDir,n));
      float shade=0.;
      for(int i=0;i<6;i++){
        if(i>=shadowCount)break;
        vec4 car=silhouettes[i];
        vec2 d=world.xz-car.xy;
        if(dot(d,d)>124.)continue;
        mat2 basis=mat2(car.z,-car.w,car.w,car.z);
        vec2 p=(basis*d)*vec2(1.,.48);
        vec2 v=(basis*sun)*vec2(1.,.48);
        float t=-dot(p,v)/max(.0001,dot(v,v));
        vec2 body=abs(p+clamp(t,.10,.83)*v)-vec2(.61,.71);
        vec2 roof=abs(p+clamp(t,.79,1.28)*v)-vec2(.29,.17);
        float edge=min(length(max(body,vec2(0.))),length(max(roof,vec2(0.))));
        shade=max(shade,1.-smoothstep(.27,.51,edge));
      }
      return shade;
    }
    float stripe(float a,float width,float aa){
      return 1.-smoothstep(width-aa,width+aa,abs(a));
    }
    float repeatLine(float x,float spacing,float width) {
      return stripe((fract(x/spacing+.5)-.5)*spacing,width,min(.18,.5*fwidth(x)+.003));
    }
    void main(){
      vec3 look=world-cameraPosition;
      float distanceToEye=length(look);
      vec3 dir=look/distanceToEye;
      float x=tex.x,s=tex.y;
      float edge=abs(x)-halfWidth;
      float across=min(.085,.56*fwidth(x)+.002);
      float blur=clamp(speed/65.,0.,1.)*.043;
      vec2 tc=vec2(x*.263+s*.037+.296,s*.24-x*.049);
      vec2 dx=dFdx(tc), dy=dFdy(tc);
      dy.y+=sign(dy.y)*blur;
      float gravel=textureGrad(asphalt,tc,dx,dy).g;
      float patches=texture2D(asphalt,vec2(x*.18+s*.006,s*.023)).g;
      float groove=texture2D(asphalt,vec2(x*.49+.334,s*.004)).g;
      float grit=(gravel-.305)*.76+(patches-.31)*.33+(groove-.31)*.55;
      // Rubber on the racing line, finer pairs of old skid marks, tar and seams.
      float line=x-1.85*sin(.034*s)-.9*sin(.014*s);
      float tirePaths=stripe(abs(line)-.93,.59,.52);
      float braking=stripe(abs(x+3.4*sin(s*.018))-.91,.103,.078)*smoothstep(.5,.85,sin(s*.088));
      float seam=stripe(x+3.7-.011*sin(s*1.8),.018,across)*.62+stripe(x-3.36,.015,across)*.4;
      float rubber=.043*tirePaths+.082*braking+.045*seam;
      vec3 paint=vec3(.285,.292,.31)+grit-rubber;
      float weathering=clamp(.83+grit*1.5,.2,1.);
      float edgeLine=stripe(edge+.25,.10,across);
      float center=repeatLine(s,10.,1.76)*stripe(x,.067,across);
      if(sceneId==1){
        paint=mix(paint,vec3(1.,.72,.13),stripe(abs(x)-.128,.061,across)*weathering);
        center=0.;
      }
      float finishS=mod(s+lapLength*.5,lapLength)-lapLength*.5;
      // Six diagonal grid boxes and a two-row chequered finish line.
      float grid=0.;
      if(finishS<0. && finishS> -47.){
        float row=clamp(floor((-finishS-2.5)/7.),0.,5.);
        float bx=x-(mod(row,2.)==0.?2.35:-2.35);
        float by=finishS+6.+row*7.;
        grid=max(stripe(by-2.56,.07,min(.32,fwidth(s)))*stripe(bx,1.37,across),
          stripe(abs(bx)-1.30,.07,across)*stripe(by-2.02,.57,.08));
      }
      float flags=mod(floor(x*2.)+floor(finishS*2.),2.);
      float checks=stripe(finishS,.49,min(.51,fwidth(s)));
      paint=mix(paint,vec3(.07),checks);
      float marking=max(edgeLine,max(grid,max(checks*flags,center*.69)));
      paint=mix(paint,vec3(.98,.971,.922),marking*weathering);
      float curb=smoothstep(-across,across,edge);
      float kerbLight=.75+.25*smoothstep(.05,.25,fract(s*.5));
      vec3 kerb=mix(vec3(.88,.89,.9),vec3(.86,.12,.09),step(.5,fract(s*.25)));
      kerb*=kerbLight+.045*cos(s*21.)+grit;
      kerb*=1.-.34*stripe(edge,.04,.05);
      paint=mix(paint,kerb,curb);
      vec3 shoulder=sceneId==1?vec3(.58,.419,.314):vec3(.358,.343,.343);
      paint=mix(paint,shoulder+grit*1.45,smoothstep(.77,.82,edge));
      if(sceneId==1)paint=mix(paint,shoulder,.45*smoothstep(-.69,.91,edge+grit*3.));
      vec3 n=normalize(N);
      if(n.y<0.) n=-n;
      float shade=distanceToEye<103.?movingShadow(n):0.;
      float lit=sunlight(world+n*.09)*(1.-shade);
      vec3 ref=reflect(dir,n);
      float spec=pow(max(dot(ref,sunDir),0.),11.);
      vec3 ambient=sceneId==0?vec3(.77,.80,.91):vec3(.75,.83,.93);
      vec3 tint=mix(ambient,sceneId==0?vec3(1.16,.95,.86):vec3(1.14,1.11,1.04),lit);
      float grazing=pow(1.-max(0.,-dot(n,dir)),4.);
      vec3 c=paint*tint*(1.-.15*shade);
      c+=sunColor*spec*lit*(.16+grit*.8+grazing*.45)*(1.-curb*.75);
      c+=hazeColor*grazing*(.062+.044*lit);
      c*=1.-.28*smoothstep(.88,2.,edge);
      gl_FragColor=vec4(atmosphere(c,dir,distanceToEye),1.);
    }`,
    side: THREE.DoubleSide,
  })
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const width = track.info.width
  const segments = Math.floor(track.length / 1.85)
  const offsets = [
    -width - 2.17,
    -width - 0.82,
    -width - 0.69,
    -width - 0.06,
    -width,
    0,
    width,
    width + 0.06,
    width + 0.69,
    width + 0.82,
    width + 2.17,
  ]
  for (let i = 0; i <= segments; i++) {
    const s = (i / segments) * track.length
    for (let j = 0; j < offsets.length; j++) {
      const x = offsets[j]
      const f = track.sample(s, x)
      const kerb = Math.abs(x) - width
      const rise = kerb > 0.02 && kerb < 0.76 ? 0.052 : 0
      const k = pos.length / 3
      pos.push(f.x, f.y + rise, f.z)
      uv.push(x, s)
      if (i && j) {
        const a = k - offsets.length - 1
        indices.push(a, a + 1, k, a, k, k - 1)
      }
    }
  }
  return new THREE.Mesh(meshData(pos, uv, indices), surface)
}
