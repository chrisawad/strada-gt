import * as THREE from 'three'
import { clamp, random } from '../game/math.ts'
import type { Car } from '../game/drive.ts'
import type { Track } from '../game/tracks.ts'

// The two rear tyres leave ribbons on the banked road. A single draw call
// handles both wheels, with a bounded history even in a long paused session.
export function tireEffects(track: Track, compact: boolean) {
  const group = new THREE.Group()
  const snow = track.snow
  const max = snow ? (compact ? 158 : 280) : compact ? 96 : 212
  const tracks = new THREE.BufferGeometry()
  const path = new THREE.BufferAttribute(new Float32Array(max * 6 * 3), 3).setUsage(THREE.DynamicDrawUsage)
  const stamps = new THREE.BufferAttribute(new Float32Array(max * 6 * 2), 2).setUsage(THREE.DynamicDrawUsage)
  const time = { value: 0 }
  tracks.setAttribute('position', path)
  tracks.setAttribute('stamp', stamps)
  const marks = new THREE.Mesh(
    tracks,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { time },
      vertexShader: `
      uniform float time;attribute vec2 stamp; varying float strength;
      void main(){
        strength=stamp.y*(1.-smoothstep(4.,7.,time-stamp.x));
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `
      varying float strength;
      void main(){gl_FragColor=vec4(.024,.021,.025,strength);}
    `,
    }),
  )
  marks.frustumCulled = false
  marks.renderOrder = -6
  group.add(marks)

  const harbor = track.info.id === 'harbor'
  const count = snow ? 0 : compact ? 32 : 76
  const particles = new THREE.InstancedBufferGeometry()
  const square = new THREE.PlaneGeometry(1, 1)
  particles.setAttribute('position', square.getAttribute('position'))
  particles.setAttribute('uv', square.getAttribute('uv'))
  particles.setIndex(square.getIndex())
  const center = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(
    THREE.DynamicDrawUsage,
  )
  const flow = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(
    THREE.DynamicDrawUsage,
  )
  particles.setAttribute('center', center)
  particles.setAttribute('flow', flow)
  particles.instanceCount = count
  const plume = new THREE.Mesh(
    particles,
    new THREE.ShaderMaterial({
      defines: harbor ? { HARBOR: 1 } : {},
      transparent: true,
      depthWrite: false,
      uniforms: { time },
      vertexShader: `
      uniform float time;attribute vec4 center,flow;
      varying vec2 st;varying float strength;varying vec3 color;
      void main(){
        float age=time-center.w;
        if(age>1.1||flow.z==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        color=mix(vec3(.78,.79,.82),vec3(.81,.58,.39),flow.w);
        strength=(1.-smoothstep(.02,1.08,age))*flow.z;
        vec3 p=center.xyz+vec3(flow.x,.8+flow.w*.8,flow.y)*age;
        vec4 mv=viewMatrix*vec4(p,1.);
        float angle=center.w*11.+age;
        mat2 spin=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
        st=spin*(uv-.5);
        #ifdef HARBOR
          // Warm from the stop lamps at the tire, cool in the harbor lights.
          color=mix(vec3(1.,.52,.51),vec3(.79,.78,.93),smoothstep(.0,.08,age));
          strength*=smoothstep(.65,2.3,-mv.z);
          mv.y+=age*1.48;
          mv.xy+=position.xy*(.84+age*12.);
        #else
          mv.xy+=position.xy*(.44+age*2.6);
        #endif
        gl_Position=projectionMatrix*mv;
      }`,
      fragmentShader: `
      varying vec2 st;varying float strength;varying vec3 color;
      void main(){
        float noise=.077*sin(18.*st.x+sin(11.*st.y))*cos(13.*st.y+.33);
        #ifdef HARBOR
          noise+=.13*sin(31.*st.y+cos(st.x*24.))*cos(22.*st.x+2.1);
          noise+=.06*cos(st.y*59.-st.x*34.);
        #endif
        float a=1.-smoothstep(.01,.5,length(st)*(1.+noise));
        gl_FragColor=vec4(color,a*strength);
      }
    `,
    }),
  )
  plume.frustumCulled = false
  plume.renderOrder = 3
  if (!snow) group.add(plume)

  let index = 0,
    puff = 0,
    started = false,
    lastS = 0,
    remaining = 0,
    lastPuff = -1
  const previous = [new THREE.Vector3(), new THREE.Vector3()]
  const current = new THREE.Vector3()
  const rng = random(788605)
  const active = track.info.id === 'canyon'
  const spacing = compact ? 0.74 : 0.46
  let remainder = 0
  function update(c: Car | undefined, dt: number, reduced: boolean) {
    time.value += dt
    remaining -= dt
    if (!c) {
      started = false
      marks.visible = remaining > 0
      plume.visible = false
      return
    }
    const drift = clamp((c.skid - 0.23) * 1.5)
    const dirt = clamp((Math.abs(c.x) - track.info.width + 0.07) * 2) * clamp(c.speed / 21)
    const opacity = drift * (harbor ? (compact ? 0.56 : 0.4) : 0.27) + dirt * 0.27
    const moving = dt > 0 && (snow ? c.speed > 2 : c.speed > 6 && (drift > 0.065 || dirt > 0.01))
    if (moving) {
      const gap = c.s - lastS
      const ink = started && gap > 0.05 && gap < 6.5
      // Sample both tire paths by distance. At 40 m/s a single frame can
      // span several tire widths, leaving isolated dots in a long slide.
      const trail = harbor && ink
      if (!trail) remainder = 0
      const smoke =
        reduced || snow
          ? 0
          : trail
            ? Math.floor((gap + remainder) / spacing)
            : Number(harbor || time.value - lastPuff > (compact ? 0.086 : 0.043))
      const depth = snow ? (0.15 + 0.14 * drift) * (1 - 0.85 * snow(c.s).ice) : 0.34 * drift + 0.1 * dirt
      const yaw = c.yaw + c.slip
      for (let wheel = 0; wheel < 2; wheel++) {
        const side = wheel ? 1 : -1
        const lateral = c.x + side * 0.881 * Math.cos(yaw) - 1.365 * Math.sin(yaw)
        const f = track.sample(c.s - 1.365 * Math.cos(yaw) - side * 0.881 * Math.sin(yaw), lateral)
        const offset = Math.abs(lateral) - track.info.width
        current.set(f.x, f.y + (offset > 0 && offset < 0.81 ? 0.069 : 0.015), f.z)
        if (ink) {
          const dx = 0.119 * Math.cos(f.heading + yaw),
            dz = 0.119 * Math.sin(f.heading + yaw)
          const points = previous[wheel]
          for (let j = 0; j < 6; j++) {
            const v = j === 0 || j === 1 || j === 3 ? points : current
            const s = j === 0 || j === 3 || j === 5 ? -1 : 1
            const i = index * 6 + j
            path.setXYZ(i, v.x + dx * s, v.y + f.bank * 0.119 * s, v.z + dz * s)
            stamps.setXY(i, time.value, depth)
          }
          index = (index + 1) % max
          path.needsUpdate = stamps.needsUpdate = true
        }
        for (let n = 0; n < smoke; n++) {
          const t = trail ? ((n + 1) * spacing - remainder) / gap : 1
          const last = previous[wheel]
          center.setXYZW(
            puff,
            last.x + (f.x - last.x) * t,
            last.y + (current.y - last.y) * t + 0.2,
            last.z + (f.z - last.z) * t,
            time.value - dt * (1 - t),
          )
          flow.setXYZW(
            puff,
            (rng() - 0.5) * 1.5,
            (rng() - 0.5) * 1.5,
            opacity * (0.6 + rng() * 0.52),
            dirt * (active ? 1 : 0.55),
          )
          puff = (puff + 1) % count
          center.needsUpdate = flow.needsUpdate = true
        }
        previous[wheel].copy(current)
      }
      if (trail && !reduced) remainder += gap - smoke * spacing
      lastS = c.s
      remaining = 7
      if (smoke) lastPuff = time.value
    }
    started = moving
    marks.visible = remaining > 0
    plume.visible = !snow && !reduced && time.value - lastPuff < 1.1
  }
  return { group, update }
}
