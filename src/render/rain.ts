import * as THREE from 'three'
import { random } from '../game/math.ts'
import type { Car } from '../game/drive.ts'
import type { Track } from '../game/tracks.ts'
import { lampSpan } from './night.ts'
import type { Lighting } from './light.ts'
import { strikeHeading } from './lightning.ts'
import type { Storm } from '../game/storm.ts'

// Both the shower and the spray use a single batch each. Random initial
// positions live on the GPU, so there is no per-drop work during a frame.
export function rainfall(track: Track, light: Lighting, compact: boolean, tv = false) {
  const group = new THREE.Group()
  const rng = random(5918)
  const span = lampSpan(track)
  const geometry = (count: number) => {
    const g = new THREE.InstancedBufferGeometry()
    const quad = new THREE.PlaneGeometry(1, 1)
    g.setAttribute('position', quad.getAttribute('position'))
    g.setAttribute('uv', quad.getAttribute('uv'))
    g.setIndex(quad.getIndex())
    g.setAttribute(
      'seed',
      new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rng), 4),
    )
    g.instanceCount = count
    return g
  }
  const velocity = new THREE.Vector3()
  const surface = new THREE.Vector3()
  const uniforms = {
    ...light,
    velocity: { value: velocity },
    surface: { value: surface },
  }
  const dropCount = compact ? 2300 : tv ? 3600 : 6600
  const drops = new THREE.Mesh(
    geometry(dropCount),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform vec3 velocity,surface;
      uniform float clock;
      varying vec2 st; varying float alpha;
      void main(){
        // Wrap a world-space volume around the eye. Camera motion changes
        // the exposure vector and perspective, including during a slide.
        vec3 box=vec3(33.,14.,33.);
        vec3 wind=vec3(-2.7+seed.w, -15.-9.*seed.w, 1.25);
        vec3 r=mod(seed.xyz*box+wind*clock-cameraPosition+box*.5,box)-box*.5;
        vec3 p=cameraPosition+r;
        vec3 head=mat3(viewMatrix)*r;
        vec3 trail=mat3(viewMatrix)*(wind-velocity)*(.008+.009*seed.x);
        float z=max(.2,-head.z);
        vec2 dir=normalize(trail.xy+head.xy*trail.z/z+vec2(.00001));
        head+=trail*position.y;
        head.xy+=vec2(dir.y,-dir.x)*position.x*(.0041+z*.00178);
        st=uv;
        float height=p.y-surface.x-dot(p.xz-cameraPosition.xz,surface.yz);
        alpha=(.18+.37*seed.w)*smoothstep(.05,.37,height)*smoothstep(.32,1.4,z)*
          (1.-smoothstep(9.,16.,length(r)));
        gl_Position=projectionMatrix*vec4(head,1.);
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 st; varying float alpha;
      uniform vec4 flash;
      void main(){
        float edge=1.-abs(st.x*2.-1.);
        gl_FragColor=vec4(.83,.90,1.,alpha*edge*(1.-st.y*st.y)*(1.+flash.z*.48));
      }`,
    }),
  )
  // On a TV, fewer overlapping layers of slightly denser spray keep the
  // tyre wake visible while saving transparent overdraw close to the camera.
  const perCar = compact ? 50 : tv ? 64 : 104
  const spray = new THREE.Mesh(
    geometry(perCar * 6),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float clock;
      uniform vec4 silhouettes[6],motion[6];
      varying vec2 st; varying float alpha; varying vec3 mist;
      void main(){
        int id=gl_InstanceID/${perCar};
        vec4 car=silhouettes[id],data=motion[id];
        float age=fract(seed.x+clock*(1.43+seed.y*.71));
        float side=seed.z>.5?1.:-1.;
        float power=smoothstep(4.,47.,data.y);
        float back=1.54+age*(1.85+data.y*.154);
        float width=.87+(.063+1.34*age)*(.15+seed.y);
        vec2 xz=car.xy+car.zw*width*side+vec2(-car.w,car.z)*back;
        float h=data.x-back*data.w+.13+(1.-pow(1.-age,3.))*(.17+seed.w*1.5)*power;
        vec4 eye=viewMatrix*vec4(xz.x,h,xz.y,1.);
        float size=.23+age*(1.52+seed.w*1.92);
        eye.xy+=position.xy*vec2(1.23,.8)*size;
        st=uv*2.-1.;
        mist=mix(vec3(.72,.81,.87),vec3(.98,.55,.49),(.24+.4*data.z)*(1.-smoothstep(2.,4.4,back)));
        alpha=power*(${tv ? '.194' : '.137'}+.106*seed.y)*(1.-smoothstep(.12,.94,age))*smoothstep(.45,2.05,-eye.z);
        gl_Position=projectionMatrix*eye;
      }`,
      fragmentShader: /* glsl */ `
      varying vec2 st; varying float alpha; varying vec3 mist;
      void main(){
        float grains=sin(st.x*23.+st.y*11.)*.106+cos(st.y*19.)*.093;
        grains+=.13*(fract(1273.*fract(.012*gl_FragCoord.x+.0371*gl_FragCoord.y))-.5);
        float f=1.-smoothstep(.02,1.,dot(st,st)+grains);
        gl_FragColor=vec4(mist,f*f*alpha);
      }`,
    }),
  )
  drops.frustumCulled = spray.frustumCulled = false
  drops.renderOrder = 6
  spray.renderOrder = 4
  group.add(drops, spray)
  function update(car: Car, camera: THREE.Camera, reduced: boolean, split: boolean, storm?: Storm) {
    if (storm?.cloud && !reduced) {
      const heading = strikeHeading(track, car, storm)
      light.flash.value.set(Math.sin(heading), Math.cos(heading), storm.cloud, storm.bolt)
      light.fork.value = storm.strike.fork
    } else light.flash.value.set(0, 1, 0, 0)
    const f = track.sample(car.s, car.x)
    const angle = f.heading + car.yaw
    velocity.set(Math.sin(angle), f.slope, -Math.cos(angle)).multiplyScalar(car.speed)
    const dx = f.bank * Math.cos(f.heading) + f.slope * Math.sin(f.heading)
    const dz = f.bank * Math.sin(f.heading) - f.slope * Math.cos(f.heading)
    surface.set(f.y + dx * (camera.position.x - f.x) + dz * (camera.position.z - f.z), dx, dz)
    drops.geometry.instanceCount = dropCount / (split ? 2 : 1)
    spray.geometry.instanceCount = perCar * light.shadowCount.value
    drops.visible = !reduced
    spray.visible = !reduced && light.shadowCount.value > 0
    // Track the four nearest pairs by road station, including lap wrap.
    const near = Math.floor(car.s / span - 0.5)
    light.lamps.value.forEach((lamp, i) => {
      const s = (near + Math.floor(i / 2) + 0.5) * span
      const p = track.sample(s, (i % 2 ? 1 : -1) * (track.info.width - 0.65))
      lamp.set(p.x, p.y + 6.97, p.z)
    })
  }
  return { group, update }
}
