import * as THREE from 'three'
import { random } from '../game/math.ts'
import { bridges, type Track } from '../game/tracks.ts'
import { MeshBuilder, type XYZ } from './art.ts'
import type { Lighting } from './light.ts'

export const lampSpan = (track: Track) => track.length / Math.round(track.length / 31)
const red = 0xed3922
const steel = 0x374559
const strip = [0x0be5ff, 0xff239a]

// Rectangular girders with actual depth. Connecting sampled stations keeps
// the steelwork aligned even where a bridge follows a gentle bend.
function girder(m: MeshBuilder, start: XYZ, end: XYZ, width: number, color: number, style = 0) {
  const a = new THREE.Vector3(...start)
  const b = new THREE.Vector3(...end)
  const axis = b.clone().sub(a).normalize()
  const across = new THREE.Vector3()
    .crossVectors(axis, Math.abs(axis.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0))
    .normalize()
  const up = new THREE.Vector3().crossVectors(axis, across)
  const corners = (v: THREE.Vector3) =>
    [0, 1, 2, 3].map(
      (i) =>
        v
          .clone()
          .addScaledVector(across, ((i < 2 ? 1 : -1) * width) / 2)
          .addScaledVector(up, ((i === 0 || i === 3 ? 1 : -1) * width) / 2)
          .toArray() as XYZ,
    )
  const p = corners(a),
    q = corners(b)
  for (let i = 0; i < 4; i++) m.quad(p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], color, style)
}

function bridge(track: Track, m: MeshBuilder, start: number, end: number) {
  const rail = track.info.width + 2.75
  const stations = 24
  const point = (i: number, side: number, lift: number): XYZ => {
    const f = track.sample(start + ((end - start) * i) / stations, rail * side)
    return [f.x, f.y + lift, f.z]
  }
  const arch = (i: number) => 0.7 + 17.5 * (1 - ((2 * i) / stations - 1) ** 2)
  for (const side of [-1, 1]) {
    for (let i = 0; i < stations; i++) {
      girder(m, point(i, side, arch(i)), point(i + 1, side, arch(i + 1)), 0.91, red)
      girder(m, point(i, side, 1.12), point(i + 1, side, 1.12), 0.18, red)
      girder(m, point(i, side, 0.78), point(i + 1, side, 0.78), 0.09, red)
      girder(m, point(i, side, 0.19), point(i + 1, side, 0.19), 0.65, red)
      if (i > 0 && i % 2 === 0) {
        girder(m, point(i, side, 0.16), point(i, side, arch(i)), 0.22, 0xc9241e)
        if (i >= 4 && i <= 18)
          girder(m, point(i, side, arch(i)), point(i + 2, -side, arch(i + 2)), 0.23, 0xca2e1d)
        if (side === 1 && i >= 4 && i <= 20)
          girder(m, point(i, side, arch(i)), point(i, -side, arch(i)), 0.5, red)
      }
    }
  }
}

function port(track: Track, m: MeshBuilder) {
  const rand = random(491)
  const colors = [0x08647f, 0xcd472c, 0x0b4560, 0xba3b3c, 0x9ca8b4, 0x3d4b74]
  for (const side of [-1, 1]) {
    const rail = side * (track.info.width + 1.7)
    // Follow the entire curve with a continuous illuminated edge.
    const n = Math.ceil(track.length / 4)
    for (let j = 0; j < n; j++) {
      const left = track.sample((track.length * j) / n, rail)
      const right = track.sample((track.length * (j + 1)) / n, rail)
      const at = (p: typeof left, y: number): XYZ => [p.x, p.y + y, p.z]
      m.quad(at(left, -0.54), at(right, -0.54), at(right, 0.94), at(left, 0.94), j % 2 ? 0x454058 : 0x71627f)
      m.quad(at(left, 0.94), at(right, 0.94), at(right, 1.042), at(left, 1.042), strip[side === 1 ? 1 : 0], 4)
    }
    // Stacks are in runs separated by sight lines to the open water.
    for (let s = 18; s < track.length - 12; s += 15) {
      if (Math.sin(s * 0.027 + side * 2.1) < -0.24 || track.near(s).curve * side > 0.012) continue
      const p = track.sample(s, side * 17.5)
      const height = 1 + Math.floor(rand() * 3)
      const box = (
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        d: number,
        col: number,
        kind = 0,
      ) => {
        m.box(
          [
            p.x + x * Math.cos(p.heading) - z * Math.sin(p.heading),
            y,
            p.z + x * Math.sin(p.heading) + z * Math.cos(p.heading),
          ],
          [w, h, d],
          col,
          kind,
          p.heading,
        )
      }
      for (let k = 0; k < height; k++) {
        const tint = colors[Math.floor(rand() * colors.length)]
        const base = k * 2.68
        box(0, base + 1.31, 0, 2.5, 2.63, 12.2, tint, 5)
        for (const y of [base + 0.09, base + 2.58]) box(0, y, 0, 2.56, 0.095, 12.3, 0x25263d)
        for (const x of [-1.2, 1.2]) box(x, base + 1.31, 6.11, 0.105, 2.62, 0.11, 0x25263d)
        for (const x of [-0.86, -0.22, 0.22, 0.86]) box(x, base + 1.32, 6.14, 0.045, 2.37, 0.04, 0x9d9aa2)
      }
    }
  }
  // Quayside gantry cranes: tower, counterweight, boom, stays and lifting block.
  for (const [x, z, angle] of [
    [-93, -154, -0.4],
    [168, -387, 0.28],
    [346, -454, 0.45],
    [810, -121, 1.24],
    [572, 344, -0.65],
    [45, 330, 0.14],
  ]) {
    const pt = (u: number, y: number, d: number): XYZ => [
      x + u * Math.cos(angle) - d * Math.sin(angle),
      y,
      z + u * Math.sin(angle) + d * Math.cos(angle),
    ]
    for (const d of [-4, 4]) {
      for (const side of [-1, 1]) {
        girder(m, pt(11 * side, -7, d), pt(5 * side, 32, d), 1.7, steel)
        girder(m, pt(5 * side, 32, d), pt(0, 57, d), 1.15, steel)
        girder(m, pt(0, 56, d), pt(side < 0 ? -24 : 48, 33, d), 0.34, 0x26354d)
      }
      girder(m, pt(-29, 32, d), pt(61, 32, d), 1.9, steel)
      for (let i = 0; i < 11; i++) {
        girder(m, pt(-29 + i * 8, 32, d), pt(-25 + i * 8, 35, d), 0.32, steel)
        girder(m, pt(-25 + i * 8, 35, d), pt(-21 + i * 8, 32, d), 0.32, steel)
      }
      girder(m, pt(-29, 35, d), pt(60, 35, d), 0.42, steel)
      girder(m, pt(37, 32, d), pt(37, 18, d), 0.09, steel)
      m.box(pt(0, 57, d), [1, 1, 1], 0xff323e, 4)
    }
    m.box(pt(-19, 35.4, 0), [12, 6, 11], 0x69384b, 0, angle)
    m.box(pt(37, 18, 0), [3, 1, 9], 0xf6a81c, 0, angle)
  }
}

// Lens glow is one batch of camera-facing quads, not a light per lamp.
export function evening(track: Track, m: MeshBuilder, light: Lighting) {
  const wet = track.info.id === 'hakone'
  if (wet) for (const [start, end] of bridges) bridge(track, m, start, end)
  else if (!track.snow) port(track, m)
  const glow = new MeshBuilder()
  const span = lampSpan(track)
  for (let i = 0; i < Math.round(track.length / span); i++) {
    const s = (i + 0.5) * span
    if (track.snow && track.snow(s).lake > 0) continue
    for (const side of [-1, 1]) {
      if (track.snow && s > 160 && s < track.length - 120 && side !== (i % 2 ? 1 : -1)) continue
      const x = track.info.width
      const at = (lateral: number, h: number): XYZ => {
        const p = track.sample(s, lateral * side)
        return [p.x, p.y + h, p.z]
      }
      const h = wet || track.snow ? 7.1 : 9.5
      const lamp = at(x - 0.65, h)
      girder(m, at(x + 2.22, -1.3), at(x + 2.22, h - 0.65), 0.145, 0x505461, 1)
      girder(m, at(x + 2.22, h - 0.65), at(x + 0.93, h), 0.13, 0x616771, 1)
      girder(m, at(x + 0.93, h), lamp, 0.13, 0x616771, 1)
      const p = track.near(s)
      m.box(lamp, [1.04, 0.22, 0.53], 0x393e46, 1, p.heading)
      lamp[1] -= 0.13
      const tint = wet || track.snow ? 0xff9732 : strip[side === 1 ? 1 : 0]
      m.box(lamp, [0.99, 0.13, 0.5], wet || track.snow ? 0xffecb5 : 0xe9f3ff, 4, p.heading)
      const idx = glow.point(lamp, tint, -1, -1)
      glow.point(lamp, tint, 1, -1)
      glow.point(lamp, tint, 1, 1)
      glow.point(lamp, tint, -1, 1)
      glow.index.push(idx, idx + 1, idx + 2, idx, idx + 2, idx + 3)
    }
  }
  const halos = new THREE.Mesh(
    glow.build(),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: light,
      vertexShader: `
      attribute vec3 tint; varying vec3 c; varying vec2 st;
      void main(){
        vec4 p=viewMatrix*vec4(position,1.);
        c=tint*(1.-smoothstep(48.,240.,-p.z));
        st=uv;
        p.xy+=uv*4.4;
        p.z+=.28;
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `
      uniform int baking; varying vec3 c; varying vec2 st;
      void main(){
        if(baking==1)discard;
        float r=length(st);
        float flare=.65*exp(-r*13.)+.23*exp(-r*3.6)+.24*exp(-abs(st.y)*82.-r*3.);
        gl_FragColor=vec4(c,flare*(1.-smoothstep(.65,1.,r)));
      }`,
    }),
  )
  halos.renderOrder = 1
  return halos
}
