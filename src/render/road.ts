import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import { meshData, tileScenery, type Art } from './art.ts'
import { frostRoad } from './frostRoad.ts'
import { lighting, worldVertex, type Lighting } from './light.ts'

export function roadSurface(track: Track, art: Art, light: Lighting, tv = false) {
  if (track.snow) return frostRoad(track, art, light, tv)
  const surface = new THREE.ShaderMaterial({
    // A TV builds a fresh world per circuit. A constant lets the compiler
    // remove the rain, puddle and lamp code entirely from a sunny race.
    defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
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
    uniform vec4 motion[6];
    uniform vec3 lamps[8];
    uniform vec4 lampGrid;
    uniform int reflecting;
    uniform mat4 reflectionMatrix;
    uniform sampler2D reflection;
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
    // Rough surfaces stretch specular highlights in the direction of
    // the eye. Work in metres so the streaks stay under the light on
    // corners and contract naturally as the camera comes closer.
    float streak(vec3 lamp, vec3 n, float jitter){
      vec3 eye=cameraPosition-world;
      vec3 src=lamp-world;
      float h=max(.12,dot(n,eye));
      float t=h/(h+max(.22,dot(n,src)));
      vec2 offset=mix(eye.xz,src.xz,t);
      vec2 axis=normalize(lamp.xz-cameraPosition.xz);
      float side=dot(offset,vec2(-axis.y,axis.x))+jitter;
      float along=dot(offset,axis);
      float l=length(eye);
      float w=.095+.015*l;
      float a=1.08+.119*l;
      float spec=1./(1.+side*side/(w*w)+along*along/(a*a));
      return spec*sqrt(spec);
    }
    vec3 evening(vec3 base, vec3 n, vec3 dir, float dist, float grit, float shade, float curb, float marking){
      bool wet=sceneId==3;
      // Pools, coarse aggregate and expanding rings have different scales.
      vec2 p=world.xz;
      float film=texture2D(asphalt,p*.078).g;
      float puddle=smoothstep(.25,.39,film+.4*grit);
      vec2 noise=texture2D(asphalt,p*.68).rg-vec2(.31);
      noise.y+=texture2D(asphalt,p*.4+vec2(.6,.7)).g-.31;
      float rings=0.;
      if(simpleTV==0 && wet && dist<24.){
        vec2 cell=p*1.15;
        float seed=fract(sin(dot(floor(cell),vec2(44.1,73.9)))*4729.);
        float age=fract(clock*1.8+seed);
        vec2 rel=fract(cell)-vec2(.31+.36*seed,.36+.29*fract(seed*7.));
        float radius=length(rel);
        rings=cos((radius-age*.27)*121.)*(1.-smoothstep(.0,.073,abs(radius-age*.27)))*(1.-age);
        noise+=rel*rings*1.8;
      }
      vec2 distort=(noise+vec2(grit,grit*.53))*(1.-.63*puddle);
      vec3 ref=reflect(dir,normalize(n+vec3(distort.x*.41,0.,distort.y*.32)));
      vec3 env=sky(ref);
      if(wet)env=mix(vec3(.085,.116,.14),env,smoothstep(.025,.31,ref.y));
      if(reflecting==1){
        vec4 proj=reflectionMatrix*vec4(world,1.);
        vec2 uv=proj.xy/max(.001,proj.w)*.5+.5;
        uv+=distort*vec2(.045,.26);
        vec2 margin=min(uv,1.-uv);
        float weight=smoothstep(.0,.05,min(margin.x,margin.y))*(1.-smoothstep(22.,72.,dist));
        env=mix(env,texture2D(reflection,uv).rgb,weight);
      }
      float grazing=pow(clamp(1.+dot(n,dir),0.,1.),2.);
      vec3 c=base*(wet?vec3(.32,.385,.45):vec3(.55,.49,.71));
      float mirror=wet ? (.29+.41*grazing+.27*puddle) : .11+.15*grazing;
      c=mix(c,env,mirror*(1.-.64*curb)*(1.-.46*marking));
      c+=base*marking*(wet?.28:.21);
      c+=grit*(wet?.36:.56);
      c*=1.-.51*shade;
      float rough=clamp(.63+grit*4.+noise.y*1.6,.08,1.);
      float jitter=distort.x*1.53;
      if(wet){
        // The broken reflection spans more of a puddle than the rough lane.
        float across=dot(ref.xz,flash.yx)+jitter*.18;
        float facing=dot(ref.xz,vec2(flash.x,-flash.y));
        c+=stormLight*flash.z*rough*(.075+.19*puddle)*smoothstep(.52,.86,facing)
           *(1.-smoothstep(.015,.19,abs(across)));
        c+=rings*.059*(.2+puddle);
        if(dist<62.){
          float pool=0.;
          if(simpleTV==1){
            // Both lamp rows share the same height and spacing. Find the
            // nearest highlight in road coordinates, including at lap wrap.
            float t=lampGrid.z, spacing=lampGrid.w;
            float ahead=mod(tex.y-lampGrid.x+lapLength*.5,lapLength)-lapLength*.5;
            float along=(mod(ahead/t+lampGrid.x,spacing)-.5*spacing)*t;
            float side=abs(tex.x-(1.-t)*lampGrid.y+jitter)-t*(halfWidth-.65);
            vec2 q=vec2(side,along)/vec2(.12+.017*dist,.82+.084*dist);
            pool=1./(1.+dot(q,q));
            pool*=sqrt(pool)*(1.-smoothstep(24.,38.,dist));
          }else{
            for(int j=0;j<8;j++)pool+=streak(lamps[j],n,jitter);
          }
          c+=vec3(.93,.48,.103)*pool*rough*(1.-smoothstep(41.,62.,dist));
        }
      }else{
        float zone=pow(max(.0,abs(tex.x)/halfWidth),3.);
        vec3 neon=tex.x>0.?vec3(1.,.01,.51):vec3(.01,.65,1.);
        c+=neon*min(zone,1.)*(.14+.084*rough+.091*sin(tex.y*.33));
        float driftPath=2.4*sin(tex.y*.038)+1.2*sin(tex.y*.017);
        for(int j=0;j<3;j++){
          float offset=tex.x-driftPath+float(j-1)*2.2*sin(.023*tex.y+float(j));
          c*=1.-.35*stripe(abs(offset)-.87,.164,.083);
        }
      }
      if(dist<52.){
        for(int j=0;j<6;j++){
          if(j>=shadowCount)break;
          vec4 car=silhouettes[j];
          vec2 d=world.xz-car.xy;
          if(dot(d,d)>430.)continue;
          vec2 rear=vec2(-car.w,car.z);
          float behind=dot(d,rear)-2.23;
          float lateral=dot(d,car.zw);
          if(behind>-.25&&behind<10.){
            vec3 data=motion[j].xyz;
            float brake;
            if(simpleTV==1){
              vec2 q=vec2(abs(lateral+jitter)-.57,behind-.9)/vec2(.14+.009*dist,1.5+.04*dist);
              brake=1./(1.+dot(q,q));
            }else{
              vec2 center=car.xy+rear*2.23;
              vec2 a=center+car.zw*.63, b=center-car.zw*.63;
              float h=data.x+.76-2.23*motion[j].w;
              brake=streak(vec3(a.x,h,a.y),n,jitter)+streak(vec3(b.x,h,b.y),n,jitter);
            }
            c+=vec3(1.,.018,.006)*brake*(.54+.58*data.z)*rough*(wet?1.:.42)*(1.-smoothstep(4.,10.,behind));
          }
          if(behind< -4.5){
            float ahead=-behind-4.5;
            float beam=1.-smoothstep(.54,2.4+.148*ahead,abs(lateral));
            c+=vec3(.82,.92,1.)*beam*.22*smoothstep(.0,3.,ahead)*(1.-smoothstep(6.,16.,ahead));
          }
        }
      }
      return c;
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
      // Night and rain still have the contact shadow under each car.
      float shade=(simpleTV==0 || sceneId<3) && distanceToEye<103.?movingShadow(n):0.;
      float lit=sunlight(world+n*.09)*(1.-shade);
      vec3 ref=reflect(dir,n);
      float spec=pow(max(dot(ref,sunDir),0.),11.);
      vec3 ambient=sceneId==0?vec3(.77,.80,.91):vec3(.75,.83,.93);
      vec3 tint=mix(ambient,sceneId==0?vec3(1.16,.95,.86):vec3(1.14,1.11,1.04),lit);
      float grazing=pow(1.-max(0.,-dot(n,dir)),4.);
      vec3 c=paint*tint*(1.-.15*shade);
      c+=sunColor*spec*lit*(.16+grit*.8+grazing*.45)*(1.-curb*.75);
      c+=hazeColor*grazing*(.062+.044*lit);
      if(sceneId>=3)c=evening(paint,n,dir,distanceToEye,grit,shade,curb,marking);
      c*=1.-.28*smoothstep(.88,2.,edge);
      gl_FragColor=vec4(atmosphere(c,dir,distanceToEye),1.);
    }`,
    side: THREE.DoubleSide,
  })
  const pos: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const width = track.info.width
  const segments = Math.floor(track.length / (tv ? 3 : 1.85))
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
  const road = new THREE.Mesh(meshData(pos, uv, indices), surface)
  if (!tv) return road
  // Keep the far side of the course out of each seat's vertex workload.
  const tiles = tileScenery(road, 210)
  for (const tile of tiles.children) tile.renderOrder = -1
  return tiles
}
