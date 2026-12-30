import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import { meshData, tileScenery, type Art } from './art.ts'
import { lighting, type Lighting } from './light.ts'
import { lampSpan } from './night.ts'

// Model the ploughed berm as part of the road. A separate material lets
// small TVs omit all the asphalt, rain and port shaders on this circuit.
export function frostRoad(track: Track, art: Art, light: Lighting, tv: boolean) {
  const width = track.info.width
  const segments = Math.ceil(track.length / (tv ? 3.2 : 1.65))
  const offsets = [0, width - 2.1, width + 1.28, width + 1.71, width + 2.46, width + 3.56, width + 6.1]
  if (!tv) offsets.splice(1, 0, 1.2)
  offsets.unshift(
    ...offsets
      .slice(1)
      .reverse()
      .map((x) => -x),
  )
  const pos: number[] = [],
    uv: number[] = [],
    climate: number[] = [],
    indices: number[] = []
  for (let i = 0; i <= segments; i++) {
    const s = (i * track.length) / segments
    const { line, lake, ice } = track.snow!(s)
    for (let j = 0; j < offsets.length; j++) {
      const x = offsets[j]
      const f = track.sample(s, x)
      const side = Math.sign(x)
      const edge = Math.abs(x) - width
      const phase = (s * Math.PI * 2) / track.length
      const ridge =
        (1.02 +
          0.16 * Math.sin(phase * 119 + side) +
          0.082 * Math.cos(phase * 286 - side) +
          0.046 * Math.sin(phase * 551)) *
        (1 - 0.76 * lake)
      const rise =
        edge > 5
          ? -0.75
          : edge > 3
            ? 0.64 * ridge
            : edge > 2
              ? ridge
              : edge > 1.5
                ? 0.51 * ridge
                : edge > 1
                  ? 0.03
                  : 0
      const p = pos.length / 3
      pos.push(f.x, f.y + rise, f.z)
      uv.push(x, s)
      climate.push(line, lake, ice)
      if (i && j) {
        const a = p - offsets.length - 1
        indices.push(a, a + 1, p, a, p, p - 1)
      }
    }
  }
  const geometry = meshData(pos, uv, indices)
  geometry.setAttribute('surface', new THREE.Float32BufferAttribute(climate, 3))
  const material = new THREE.ShaderMaterial({
    defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
    uniforms: {
      ...light,
      iceMap: { value: art.road },
      halfWidth: { value: width },
      lap: { value: track.length },
      lampSpan: { value: lampSpan(track) },
    },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 surface;
      varying vec3 world,n,zone;
      varying vec2 road;
      void main(){
        world=position;
        n=normal;
        zone=surface;
        road=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      lighting +
      /* glsl */ `
      varying vec3 world,n,zone;
      varying vec2 road;
      uniform float halfWidth,lap,lampSpan,speed;
      uniform sampler2D iceMap,reflection;
      uniform mat4 reflectionMatrix;
      uniform int reflecting,shadowCount;
      uniform vec4 silhouettes[6],motion[6];
      void main(){
        vec3 toEye=cameraPosition-world;
        float dist=length(toEye);
        vec3 dir=-toEye/dist;
        vec3 normal=normalize(n);
        if(normal.y<0.) normal=-normal;
        float x=road.x,s=road.y,bank=abs(x)-halfWidth;
        float d=x-zone.x;
        float aa=min(.4,.65*fwidth(x));
        // Different frequencies for ice crystals, streaks of crushed
        // snow and wider ridges pushed out of the wheel paths.
        vec2 tc=road*vec2(.175,.159);
        vec2 dx=dFdx(tc),dy=dFdy(tc);
        dy.y+=sign(dy.y)*min(.028,speed*.00043);
        float grain=textureGrad(iceMap,tc,dx,dy).g-.735;
        float churn=texture2D(iceMap,vec2(d*.51,s*.027)).r-.645;
        float furrows=texture2D(iceMap,vec2(d*1.12,s*.004)).g-.735;
        float noise=grain*.68+churn*.43+furrows*.34;
        float offset=abs(d+.17*churn+.044*sin(s*.16))-.87;
        float groove=1.-smoothstep(.18-aa,.51+aa,abs(offset+.23*noise));
        float trackbed=1.-smoothstep(1.,2.48,abs(d)+churn*1.6);
        float powder=smoothstep(-2.61,-.25,bank+noise*4.);
        float ice=clamp(zone.z+zone.z*(1.-zone.z)*noise*4.,0.,1.);
        float polish=max(.46*trackbed+.32*groove,ice);
        vec3 base=mix(vec3(.53,.62,.77),vec3(.76,.84,.97),powder);
        base-=vec3(.116,.116,.122)*trackbed+vec3(.21,.208,.194)*groove;
        base+=noise*(.78+.61*polish);
        // Another set of faint staggered scuffs in the passing lanes.
        float worn=abs(abs(abs(d+.22*sin(s*.038))-3.88)-.87);
        base-=.063*(1.-smoothstep(.03,.31,worn+churn))*(1.-powder);
        base=mix(base,vec3(.115,.28,.425)+grain*1.41,ice*(1.-.52*powder));
        float lightLevel=sunlight(world+normal*.1);
        base*=vec3(.72,.80,.93)+lightLevel*vec3(.22,.18,.15);
        base*=.77+.23*normal.y;
        // Emphasize the edge of the plough cut without painting a curb.
        base*=1.-.32*exp(-abs(bank-1.34)*1.66);
        float finish=mod(s+lap*.5,lap)-lap*.5;
        if(abs(finish)<.57 && bank<0.){
          float cell=mod(floor(x*2.)+floor(finish*1.76),2.);
          base=mix(base,vec3(.08+.86*cell),.92);
        }
        vec3 ref=reflect(dir,normalize(normal+vec3(churn*.16,0.,grain*.28)));
        vec3 image=sky(ref);
        #ifndef TV_CIRCUIT
        if(reflecting==1){
          vec4 proj=reflectionMatrix*vec4(world,1.);
          vec2 st=proj.xy/max(.01,proj.w)*.5+.5+vec2(churn*.053,noise*.25);
          vec2 edge=min(st,1.-st);
          float fade=smoothstep(.0,.046,min(edge.x,edge.y))*(1.-smoothstep(21.,76.,dist));
          image=mix(image,texture2D(reflection,st).rgb,fade);
        }
        #endif
        float fresnel=pow(clamp(1.+dot(normal,dir),0.,1.),2.);
        vec3 color=mix(base,image,(.08+.19*polish+.43*ice)*(.35+.65*fresnel)*(1.-.93*powder));
        float glint=clamp(.8+noise*3.,.16,1.);
        if(zone.y<.99){
          float station=floor(s/lampSpan);
          float side=mod(station,2.)*2.-1.;
          float lateral=(s<160.||s>lap-120.?abs(x):x*side)-(halfWidth-.65);
          float along=(fract(s/lampSpan)-.5)*lampSpan;
          float pool=exp(-.015*(lateral*lateral+along*along));
          color+=vec3(.42,.17,.018)*pool*glint*(1.-zone.y);
        }
        if(dist<90.){
          for(int i=0;i<6;i++){
            if(i>=shadowCount)break;
            vec4 car=silhouettes[i];
            vec2 rel=world.xz-car.xy;
            if(dot(rel,rel)>1380.)continue;
            float side=abs(dot(rel,car.zw));
            float rear=dot(rel,vec2(-car.w,car.z));
            vec2 body=max(vec2(0.),vec2(side-.72,abs(rear)-1.71));
            color*=1.-.72*(1.-smoothstep(.02,.61,length(body)));
            // Overlapping low beams light up the snow and the berm ahead.
            float a=-rear-2.;
            if(a>0.){
              float beam=1.-smoothstep(.54+.14*a,1.41+.24*a,abs(side-.61));
              color+=vec3(.202,.213,.23)*beam*(1.-groove*.34)*smoothstep(.0,2.,a)*(1.-smoothstep(7.,34.,a))*(.85+.15*glint);
            }else if(rear>1.9){
              vec2 tail=vec2(side-.62+noise*.25,rear-2.85)/vec2(.16+.006*dist,1.8+polish);
              color+=vec3(1.,.073,.027)*glint*(.39+.5*motion[i].z)/(1.+dot(tail,tail));
            }
          }
        }
        vec3 excess=max(color-.86,vec3(0.));
        color+=.14*(1.-exp(-7.*excess))-excess;
        gl_FragColor=vec4(atmosphere(color,dir,dist),1.);
      }`,
  })
  const road = new THREE.Mesh(geometry, material)
  const tiles = tileScenery(road, 136)
  for (const tile of tiles.children) tile.renderOrder = -1
  return tiles
}
