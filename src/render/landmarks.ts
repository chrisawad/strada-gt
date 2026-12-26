import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import { MeshBuilder, type Art, type XYZ } from './art.ts'
import { lighting, type Lighting } from './light.ts'
import { random } from '../game/math.ts'

// Each course has identifiable landmarks that double as braking references.
// Coordinates below are in local metres relative to a road station.
export function landmarks(
  track: Track,
  art: Art,
  light: Lighting,
  terrainAt: (x: number, z: number) => number,
) {
  const m = new MeshBuilder()
  const rand = random(87897)
  const coastal = track.info.id === 'riviera'
  const desert = track.info.id === 'canyon'
  const walls = [0xe7ca9a, 0xe5a77d, 0xe1b66e, 0xffe5c5, 0xe8c2a5]
  function house(x: number, y: number, z: number, heading: number, tall: boolean) {
    const X = Math.cos(heading),
      Z = Math.sin(heading)
    function p(h: number, v: number, d: number): XYZ {
      return [x + h * X - d * Z, y + v, z + h * Z + d * X]
    }
    const box = (h: number, v: number, d: number, w: number, a: number, b: number, col: number, type = 0) =>
      m.box(p(h, v, d), [w, a, b], col, type, heading)
    const wall = coastal ? walls[Math.floor(rand() * walls.length)] : 0xe4dacc
    const wood = coastal ? 0x284943 : 0x553424
    const roof = coastal ? 0xa25134 : 0x453c36
    const h = tall ? 9.2 : 6.3,
      width = 3.6 + rand() * 1.3
    const depth = 3.15
    box(0, h * 0.5 - 2, 0, width * 2, h + 4, depth * 2, wall)
    if (!coastal) box(0, h - 1.35, 0, width * 2 + 0.09, 2.72, depth * 2 + 0.09, 0x825234, 3)
    for (const side of [-1, 1]) {
      const roofH = coastal ? 1.52 : 2.47
      const e = side * (width + 0.63)
      m.quad(p(0, h + roofH, -3.79), p(0, h + roofH, 3.79), p(e, h, 3.79), p(e, h, -3.79), roof, 3)
      m.quad(p(e, h, -3.79), p(e, h, 3.79), p(e, h - 0.24, 3.79), p(e, h - 0.24, -3.79), 0x403028)
      m.quad(
        p(-width, h - 0.01, depth * side),
        p(width, h - 0.01, depth * side),
        p(0, h + roofH, depth * side),
        p(0, h + roofH, depth * side),
        coastal ? wall : wood,
      )
      for (let j = 0; j < (tall ? 3 : 2); j++) {
        for (let k = -1; k <= 1; k++) {
          const b = k * width * 0.675,
            v = h - 1.52 - j * 2.89
          box(b, v, (depth + 0.056) * side, 1.04, 1.54, 0.11, 0x33404a, 1)
          box(b, v, (depth + 0.12) * side, 0.062, 1.54, 0.07, 0xdbc7af)
          box(b, v - 0.83, (depth + 0.08) * side, 1.38, 0.14, 0.27, 0xdecfb0)
          for (const dir of [-1, 1]) box(b + dir * 0.78, v, (depth + 0.069) * side, 0.41, 1.54, 0.12, wood, 3)
          if (k !== 0) box((width + 0.065) * side, v, k * 1.62, 0.13, 1.5, 1.06, 0x2a363b, 1)
        }
      }
      if (!coastal) {
        box(0, h - 2.61, side * 3.68, 2 * width + 0.57, 0.22, 1.36, wood)
        box(0, h - 2.13, side * 4.26, 2 * width + 0.57, 0.87, 0.15, wood, 3)
      }
    }
    box(width * 0.61, h + 0.78, 0.67, 0.64, 2.82, 0.76, 0xb29782)
    box(width * 0.61, h + 2.11, 0.67, 0.87, 0.19, 0.96, roof)
  }

  if (!desert) {
    for (const start of coastal ? [283, 675, 1280, 1935, 2260] : [413, 1117, 1874, 2403, 3050]) {
      for (let i = 0; i < 4; i++) {
        const side = coastal ? 1 : start === 413 || start === 1874 ? -1 : 1
        const f = track.sample(start + i * 17, side * (20 + rand() * 14))
        const y = terrainAt(f.x, f.z)
        if (Math.abs(y - f.y) > 27) continue
        const corners = [
          [-4, 3],
          [4, 3],
          [-4, -3],
          [4, -3],
        ].map(([x, z]) => terrainAt(f.x + x, f.z + z))
        if (Math.max(...corners) - Math.min(...corners) > 6) continue
        house(f.x, Math.min(...corners) + 0.36, f.z, f.heading + side * (1.13 + rand() * 0.38), rand() < 0.36)
      }
    }
  }
  if (coastal) {
    // Older hillside railway viaduct. There is clear space for the entire
    // road, safety fence and camera inside the central span.
    const f = track.sample(923)
    const p = (x: number, y: number, z: number): XYZ => [
      f.x + Math.cos(f.heading) * x - Math.sin(f.heading) * z,
      f.y + y,
      f.z + Math.sin(f.heading) * x + Math.cos(f.heading) * z,
    ]
    m.box(p(-89.25, -18, 0), [4.5, 69, 6.9], 0xc1ad94, 2, f.heading)
    for (let k = -3; k <= 1; k++) {
      const x = k * 25.5
      m.box(p(x + 12.75, -23, 0), [3.7, 61, 5.8], 0xc1ad94, 2, f.heading)
      m.box(p(x + 12.75, 6.61, 0), [4.02, 0.85, 6.16], 0xcdbaa2, 2, f.heading)
      const point = (t: number, r: number, z: number) =>
        p(x + r * Math.cos(t), 6.92 + r * 0.81 * Math.sin(t), z)
      for (let j = 0; j < 32; j++) {
        const a = (j / 32) * Math.PI,
          b = ((j + 1) / 32) * Math.PI
        m.quad(
          point(a, 10.92, -2.9),
          point(a, 10.92, 2.9),
          point(b, 10.92, 2.9),
          point(b, 10.92, -2.9),
          0x8c7c69,
          2,
        )
        for (const z of [-2.9, 2.9]) {
          const col = j % 2 ? 0xcdbaa2 : 0xbfab94
          m.quad(
            point(a, 10.92, z),
            point(b, 10.92, z),
            p(x + 10.92 * Math.cos(b), 17.4, z),
            p(x + 10.92 * Math.cos(a), 17.4, z),
            0xb9a691,
            2,
          )
          m.quad(
            point(a, 10.92, z * 1.013),
            point(b, 10.92, z * 1.013),
            point(b, 11.85, z * 1.013),
            point(a, 11.85, z * 1.013),
            col,
            2,
          )
        }
      }
      m.box(p(x, 17.54, 0), [25.5, 1.26, 6.22], 0xc4b296, 2, f.heading)
      m.box(p(x, 18.22, 0), [25.5, 0.25, 6.37], 0xdccbbb, 2, f.heading)
      for (let j = -6; j <= 6; j++)
        m.box(p(x + 1.95 * j, 18.79, 2.74), [0.09, 0.97, 0.1], 0x343434, 0, f.heading)
      m.box(p(x, 19.29, 2.74), [25.5, 0.088, 0.098], 0x343434, 0, f.heading)
    }
    // A striped navigation tower stands on the headland at the seaward end.
    function section(bottom: number, top: number, r0: number, r1: number, color: number, type = 0) {
      m.panel(
        20,
        1,
        (u, v) => {
          const r = r0 + (r1 - r0) * v
          return p(
            -95 + Math.cos(u * Math.PI * 2) * r,
            bottom + (top - bottom) * v,
            -4 + Math.sin(u * Math.PI * 2) * r,
          )
        },
        color,
        type,
      )
    }
    section(21, 36, 3.25, 1.95, 0xe9e7da)
    section(36, 39, 1.95, 1.73, 0xcc4524)
    section(39, 42, 1.73, 1.66, 0xe9e7da)
    section(42, 42.7, 1.66, 2.51, 0x3c3331)
    section(42.7, 42.72, 2.51, 0, 0x413739)
    section(42.7, 45.36, 1.51, 1.51, 0xff9c36, 5)
    section(45.36, 46.88, 2.1, 0.04, 0x8b321f)
    for (let j = 0; j < 8; j++)
      m.box(
        p(-95 + 1.48 * Math.cos(j * 0.7854), 44, -4 + 1.48 * Math.sin(j * 0.7854)),
        [0.16, 2.86, 0.16],
        0x242225,
      )
  }
  if (desert) {
    // Sandstone bridge with broken bedding planes and asymmetric shoulders.
    // Rows run across the arch. Irregular rings form a continuous underside.
    for (const s of [815, 2467]) {
      const f = track.sample(s)
      const steps = 52,
        sides = 21
      const rows: XYZ[][] = []
      for (let j = 0; j <= steps; j++) {
        const t = j / steps,
          u = t * 2 - 1
        const x = u * 31
        const h = 19 - 22 * u ** 4 + 2.1 * Math.sin(t * 3.6)
        const w = 5.4 + Math.sin(t * 11) + 8.1 * Math.abs(u) ** 2
        const thick = 4.25 + Math.sin(t * 7.2) + 14.3 * Math.abs(u) ** 3
        const row: XYZ[] = []
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2
          const dx = x + Math.sin(a * 5 + t * 6) * 0.64 + (rand() - 0.5) * 1.57
          const dy = h + thick * Math.sin(a) + 0.94 * Math.sin(18 * t + 2 * a) + 0.64 * (rand() - 0.5)
          const dz = w * Math.cos(a) + 0.96 * Math.sin(a * 7.7) + 1.3 * Math.cos(t * 9) + 0.7 * rand()
          row.push([
            f.x + Math.cos(f.heading) * dx - Math.sin(f.heading) * dz,
            f.y + dy,
            f.z + Math.sin(f.heading) * dx + Math.cos(f.heading) * dz,
          ])
        }
        rows.push(row)
        if (j)
          for (let i = 0; i < sides; i++) {
            const k = (i + 1) % sides
            m.quad(rows[j - 1][i], row[i], row[k], rows[j - 1][k], 0xfadbbd, 4)
          }
      }
    }
  }
  const material = new THREE.ShaderMaterial({
    uniforms: { ...light, rock: { value: art.stone } },
    side: THREE.DoubleSide,
    vertexShader: `
    attribute vec3 tint;
    varying vec3 P,T,N;
    varying float style;
    void main(){P=position;T=tint;N=normal;style=uv.x;gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);}
    `,
    fragmentShader:
      lighting +
      `
    varying vec3 P,T,N;
    varying float style;
    uniform sampler2D rock;
    void main(){
      if(baking==1){gl_FragColor=vec4(1.);return;}
      vec3 d=P-cameraPosition;
      vec3 n=normalize(N);
      if(dot(d,n)>0.)n=-n;
      vec3 ray=normalize(d);
      float lit=sunlight(P+n*.19);
      vec3 base=T;
      vec3 tc=P*.1;
      vec3 weights=pow(abs(n),vec3(3.));
      weights/=max(.001,dot(weights,vec3(1.)));
      vec3 stone=texture2D(rock,tc.zy).rgb*weights.x+texture2D(rock,tc.xz).rgb*weights.y+
        texture2D(rock,tc.xy).rgb*weights.z;
      if(style>3.5){
        base=stone*T*1.21*(.94+.07*sin(P.y*2.14)+.039*sin(P.y*8.43));
      }else if(style>2.5){
        base*=.88+.12*sin(P.y*38.);
      }else if(style>1.5){
        float y=P.y*2.27,x=(P.x+P.z)*1.18+floor(y)*.5;
        base*=.56+stone.g*.81;
        base*=.59+.41*smoothstep(.01,.058,min(fract(x),fract(y)));
      }else if(style>.5){
        base=mix(base,sky(reflect(ray,n)),.23);
      }else base*=.86+stone.g*.32;
      vec3 result=style>4.5?vec3(1.,.93,.59):base*diffuse(n,lit);
      gl_FragColor=vec4(atmosphere(result,ray,length(d)),1.);
    }
    `,
  })
  return new THREE.Mesh(m.build(), material)
}
