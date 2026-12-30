import * as THREE from 'three'
import { lodges } from '../game/frost.ts'
import { random } from '../game/math.ts'
import type { Track } from '../game/tracks.ts'
import { MeshBuilder, tileScenery, type XYZ } from './art.ts'
import { lighting, type Lighting } from './light.ts'

// Each lodge is built along its own road tangent with a gabled end facing
// the passing cars. Its stone footing extends below the sloping ground.
export function frostVillage(
  track: Track,
  light: Lighting,
  terrainAt: (x: number, z: number) => number,
  low: boolean,
) {
  const mesh = new MeshBuilder()
  const rng = random(29206)
  for (const [s, x] of lodges) {
    const f = track.sample(s, x)
    const angle = f.heading + Math.sign(x) * 1.33 + 0.37 * (rng() - 0.5)
    const height = terrainAt(f.x, f.z) + 0.55
    const w = 4.1 + rng() * 1.65,
      d = 4.8 + rng(),
      eave = 3.38 + rng() * 0.9
    const timber = [0x904431, 0x593326, 0x77402c, 0x844e34][Math.floor(rng() * 4)]
    const at = (a: number, b: number, c: number): XYZ => [
      f.x + a * Math.cos(angle) - c * Math.sin(angle),
      height + b,
      f.z + a * Math.sin(angle) + c * Math.cos(angle),
    ]
    const box = (a: number, b: number, c: number, u: number, v: number, z: number, color: number, kind = 0) =>
      mesh.box(at(a, b, c), [u, v, z], color, kind, angle)
    box(0, -2.1, 0, w * 2 + 0.2, 4.5, d * 2 + 0.2, 0x4a4a50)
    box(0, eave / 2, 0, w * 2, eave, d * 2, timber, 1)
    box(w * 0.52, eave + 2.62, -d * 0.35, 0.79, 3.1, 0.82, 0x533331)
    box(w * 0.52, eave + 4.18, -d * 0.35, 0.95, 0.27, 0.96, 0xf0f6ff)
    const roof = (side: number, y: number, reach: number, depth: number): XYZ =>
      at(side * reach, eave + y - reach * 0.63, depth)
    for (const side of [-1, 1]) {
      const ridge = w * 0.63
      const outer = w + 0.77
      const front = d + 1.01
      const top = (a: number, b: number, c: number) => roof(side, ridge + b, a, c)
      // Deep snow cap and a darker bargeboard.
      mesh.quad(
        top(0, 0.31, -front),
        top(0, 0.31, front),
        top(outer, 0.31, front),
        top(outer, 0.31, -front),
        0xf7fbff,
      )
      mesh.quad(
        top(0, -0.16, -front),
        top(0, -0.16, front),
        top(outer, -0.16, front),
        top(outer, -0.16, -front),
        0x402724,
      )
      mesh.quad(
        top(outer, 0, -front),
        top(outer, 0, front),
        top(outer, 0.31, front),
        top(outer, 0.31, -front),
        0xc7dafa,
      )
      mesh.quad(
        top(outer, -0.16, -front),
        top(outer, -0.16, front),
        top(outer, 0, front),
        top(outer, 0, -front),
        0x8e4733,
      )
      for (const end of [-1, 1]) {
        mesh.quad(
          top(0, 0, end * front),
          top(0, 0.31, end * front),
          top(outer, 0.31, end * front),
          top(outer, 0, end * front),
          0xe4eeff,
        )
        mesh.quad(
          top(0, -0.16, end * front),
          top(0, 0, end * front),
          top(outer, 0, end * front),
          top(outer, -0.16, end * front),
          0x78311a,
        )
        if (side === 1)
          mesh.quad(
            at(-w, eave, end * d),
            at(0, eave + ridge, end * d),
            at(w, eave, end * d),
            at(0, eave, end * d),
            timber,
            1,
          )
        box(side * (w - 0.16), 1.65, end * (d + 0.05), 0.24, 3.35, 0.24, 0x4a2317)
      }
    }
    // Windows and muntins are coplanar grids of individual luminous panes.
    const windowAt = (side: number, x: number, y: number, size: number) => {
      const point = (i: number, j: number) =>
        side ? at((w + 0.025) * side, y + j * size, x + i * size) : at(x + i * size, y + j * size, d + 0.025)
      const tone = rng() > 0.27 ? 0xffaf4f : 0xffcf7e
      for (const a of [-0.54, 0.04])
        for (const b of [-0.65, 0.04])
          mesh.quad(point(a, b), point(a + 0.5, b), point(a + 0.5, b + 0.61), point(a, b + 0.61), tone, 2)
      if (!low) {
        if (side) box((w + 0.1) * side, y - 0.68 * size, x, 0.24, 0.094, 1.32 * size, 0xe9f7ff)
        else box(x, y - 0.68 * size, d + 0.12, 1.32 * size, 0.094, 0.24, 0xe9f7ff)
      }
    }
    for (const side of [-1, 1]) {
      for (const z of [-0.68, 0, 0.68]) if (rng() > 0.15) windowAt(side, z * d, 1.83, 1.32)
      windowAt(0, w * 0.59 * side, 1.8, 1.45)
      windowAt(0, 0.77 * side, eave + 0.83, 1.04)
    }
    box(0, 1.21, d + 0.08, 1.42, 2.42, 0.13, 0x301e13)
    box(0, 1.71, d + 0.16, 0.82, 0.88, 0.05, 0xffb762, 2)
    box(0, 0.06, d + 0.8, 4.4, 0.16, 1.66, 0xc5d8f3)
    for (const side of [-1, 1]) box(side * 1.9, 1.38, d + 1.19, 0.17, 2.76, 0.17, 0x67372c)
    box(0, 2.78, d + 0.86, 4.42, 0.16, 1.8, 0x411e14)
    box(0, 2.96, d + 0.86, 4.5, 0.22, 1.86, 0xe6f4ff)
  }
  return tileScenery(
    new THREE.Mesh(
      mesh.build(),
      new THREE.ShaderMaterial({
        uniforms: light,
        side: THREE.DoubleSide,
        vertexShader: `
      attribute vec3 tint;
      varying vec3 world,C,N; varying float kind;
      void main(){
        world=position; C=tint; N=normal; kind=uv.x;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
        fragmentShader:
          lighting +
          `
      varying vec3 world,C,N; varying float kind;
      void main(){
        if(baking==1){gl_FragColor=vec4(1.);return;}
        vec3 d=world-cameraPosition;
        vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.);
        if(kind<.5 && n.y<0.)n=-n;
        vec3 c=C*diffuse(n,sunlight(world+n*.09));
        if(kind>1.5)c=vec3(1.,.87,.64)*C*(1.07+.17*sin(world.y*2.1));
        else if(kind>.5){
          float y=world.y*4.28;
          float plank=.46+.54*smoothstep(.0,.15,fract(y));
          float light=.4+.6*pow(abs(sin(world.x*.56+world.z*.65)),4.);
          c=(c+vec3(.23,.091,.013)*light)*plank;
        }
        gl_FragColor=vec4(atmosphere(c,normalize(d),length(d)),1.);
      }`,
      }),
    ),
    104,
  )
}
