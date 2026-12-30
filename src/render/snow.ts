import * as THREE from 'three'
import { hz, type Car } from '../game/drive.ts'
import { snowGust, snowSpray } from '../game/frost.ts'
import { random } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import type { Lighting } from './light.ts'
import { outlet } from './nitrous.ts'

// Per view, including resolution changes during a cast. A four-way TV
// split shares one geometry buffer and spends less on each driver's wake.
export function snowBudget(pixels: number, low: boolean, tv: boolean, split: boolean) {
  if (!tv) {
    const fraction = Math.min(1, pixels / 1200000)
    return { flakes: Math.round(1100 + fraction * (low ? 2400 : 6200)), puffs: low ? 24 : 46 }
  }
  const fraction = Math.min(1, pixels / 2073600)
  return {
    flakes: Math.min(split ? 940 : low ? 1560 : 3100, Math.round(420 + 2680 * fraction)),
    puffs: Math.min(split ? 12 : low ? 16 : 24, Math.round(8 + 16 * fraction)),
  }
}

export function snowfall(track: Track, light: Lighting, low: boolean, tv: boolean) {
  const group = new THREE.Group()
  const rng = random(738)
  const velocity = new THREE.Vector3()
  const uniforms = {
    ...light,
    velocity: { value: velocity },
    gust: { value: 0 },
    wakeCount: { value: 0 },
    ground: { value: 0 },
    intensity: { value: new Float32Array(6) },
  }
  function batch(count: number, vertexShader: string, fragmentShader: string) {
    const g = new THREE.InstancedBufferGeometry()
    const plane = new THREE.PlaneGeometry(1, 1)
    g.setAttribute('position', plane.getAttribute('position'))
    g.setAttribute('uv', plane.getAttribute('uv'))
    g.setIndex(plane.index)
    g.setAttribute(
      'seed',
      new THREE.InstancedBufferAttribute(Float32Array.from({ length: 4 * count }, rng), 4),
    )
    const mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms,
        vertexShader,
        fragmentShader,
      }),
    )
    mesh.frustumCulled = false
    mesh.renderOrder = 5
    group.add(mesh)
    return g
  }
  const cap = snowBudget(Infinity, low, tv, false)
  // Flakes occupy a world-space box that wraps around the eye. Wind and
  // gravity move the flakes, the car's motion sets their exposure length.
  const flakes = batch(
    cap.flakes,
    /* glsl */ `
    attribute vec4 seed;
    uniform float clock,gust,ground;
    uniform vec3 velocity;
    varying vec2 st;
    varying float alpha;
    void main(){
      vec3 box=vec3(32.,13.,32.);
      float phase=clock*(.65+seed.w)+seed.z*47.;
      vec3 wind=vec3(1.38+seed.x, -1.18-1.5*seed.w, -.75);
      vec3 drift=vec3(.65*sin(phase)+1.5*sin(clock*.71),.16*sin(phase*2.),.4*cos(phase));
      vec3 p=mod(seed.xyz*box+clock*wind+drift-cameraPosition+box*.5,box)-.5*box;
      float y=p.y+cameraPosition.y-ground;
      vec3 eye=mat3(viewMatrix)*p;
      if(eye.z>-.45 || y<-.18 || dot(p,p)>240.){
        gl_Position=vec4(2.,0.,0.,1.);return;
      }
      float range=-eye.z;
      float powder=gust*(1.-smoothstep(.01,1.8,y));
      vec3 trail=mat3(viewMatrix)*(wind+vec3(.5*cos(phase)+powder*8.,.0,0.)-velocity)*.0024;
      vec2 speed=trail.xy+eye.xy*trail.z/range;
      vec2 dir=normalize(speed+vec2(.000001));
      float size=(.008+seed.w*.019)+range*.0021;
      eye.xy+=position.x*vec2(dir.y,-dir.x)*size+position.y*dir*(size+min(.18,length(speed)));
      st=uv*2.-1.;
      alpha=(.42+.52*seed.x+powder*.31)*smoothstep(.0,.36,y)*smoothstep(.45,1.75,range)*
        (1.-smoothstep(9.,15.4,length(p)));
      gl_Position=projectionMatrix*vec4(eye,1.);
    }`,
    /* glsl */ `
    varying vec2 st;
    varying float alpha;
    void main(){gl_FragColor=vec4(.94,.968,1.,alpha*(1.-smoothstep(.1,1.,dot(st,st))));}
  `,
  )
  // At walking pace the plume leaves the two exhaust tips. At speed it
  // turns into granular snow kicked up by the rear tires of each car.
  const powder = batch(
    cap.puffs * 6,
    /* glsl */ `
    attribute vec4 seed;
    uniform vec4 silhouettes[6],motion[6];
    uniform int wakeCount;
    uniform float clock,intensity[6];
    varying vec2 st;
    varying vec3 tint;
    varying float alpha;
    void main(){
      int index=gl_InstanceID/wakeCount;
      vec4 c=silhouettes[index], data=motion[index];
      float fast=smoothstep(2.,12.,data.y);
      float age=fract(seed.x+clock*(.78+seed.y*.54+fast));
      float power=smoothstep(2.,38.,data.y);
      float side=(gl_InstanceID%2)==0?1.:-1.;
      float back=mix(${outlet.z}+age*(.65+seed.z*.7),1.55+age*(1.32+data.y*.114),fast);
      float lateral=mix(${outlet.x}+.14*age*seed.w,.89+age*(.05+seed.z*1.28),fast);
      vec2 xz=c.xy+c.zw*side*lateral+vec2(-c.w,c.z)*back;
      float lift=mix(${outlet.y}+.47*age,.08+power*(.31+1.26*seed.y)*4.*age*(1.-age),fast);
      float y=data.x-back*data.w+lift;
      vec4 eye=viewMatrix*vec4(xz.x,y,xz.y,1.);
      if(eye.z>-.87 || age>.98){gl_Position=vec4(2.,0.,0.,1.);return;}
      float size=mix(.13+age*.93,.17+age*(.62+seed.w*1.47),fast);
      eye.xy+=position.xy*vec2(1.1,.87)*size;
      st=uv*2.-1.;
      alpha=mix(.19,(.28+.19*seed.y)*intensity[index]*power,fast)*(1.-smoothstep(.1,.97,age))*smoothstep(.87,2.,-eye.z);
      tint=mix(vec3(.77,.86,1.),vec3(1.,.58,.53),(.18+.54*data.z)*(1.-smoothstep(2.,3.7,back)));
      gl_Position=projectionMatrix*eye;
    }`,
    /* glsl */ `
    varying vec2 st;
    varying vec3 tint;
    varying float alpha;
    void main(){
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      float soft=1.-smoothstep(.0,1.,dot(st,st));
      gl_FragColor=vec4(tint,alpha*soft*soft*(.62+.7*noise));
    }`,
  )
  // Low, windblown streamers on the exposed descent and lake.
  const gusts = batch(
    tv || low ? 5 : 12,
    /* glsl */ `
    attribute vec4 seed;
    uniform float clock,gust,ground;
    varying float alpha;
    varying vec2 st;
    void main(){
      vec2 pos=mod(seed.xy*44.+vec2(clock*9.,clock*2.6)-cameraPosition.xz+22.,44.)-22.;
      float r=length(pos);
      vec4 eye=viewMatrix*vec4(cameraPosition.x+pos.x,ground+.09+seed.z*.16,cameraPosition.z+pos.y,1.);
      eye.xy+=position.xy*vec2(4.+seed.w*5.,.24+seed.z*.46);
      alpha=.38*gust*smoothstep(3.,9.,r)*(1.-smoothstep(16.,22.,r));
      st=uv*2.-1.;
      gl_Position=projectionMatrix*eye;
    }`,
    /* glsl */ `
    varying vec2 st;
    varying float alpha;
    void main(){
      float density=.61+.23*sin(st.y*15.+sin(st.x*8.))+.12*cos(st.y*39.);
      gl_FragColor=vec4(.84,.92,1.,alpha*(1.-smoothstep(.0,1.,dot(st,st)))*density);
    }`,
  )
  function update(car: Car, reduced: boolean, split: boolean, pixels: number) {
    group.visible = !reduced
    if (reduced) return
    const section = track.snow!(car.s)
    const pose = track.sample(car.s, car.x)
    const yaw = pose.heading + car.yaw
    velocity.set(Math.sin(yaw), pose.slope, -Math.cos(yaw)).multiplyScalar(car.speed)
    uniforms.ground.value = pose.y
    // The TV interpolates display poses without sending the driver's tick count.
    uniforms.gust.value = snowGust(car.s, tv ? light.clock.value : car.ticks / hz, section)
    const budget = snowBudget(pixels, low, tv, split)
    flakes.instanceCount = budget.flakes
    powder.instanceCount = budget.puffs * light.shadowCount.value
    uniforms.wakeCount.value = budget.puffs
    gusts.instanceCount = uniforms.gust.value <= 0.01 ? 0 : tv || low ? 5 : 12
  }
  function wake(slot: number, car: Car) {
    uniforms.intensity.value[slot] = snowSpray(track.snow!(car.s), car.x) * (low || tv ? 1.55 : 1.18)
  }
  return { group, update, wake }
}
