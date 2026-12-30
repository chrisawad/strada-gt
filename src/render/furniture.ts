import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import { evening } from './night.ts'
import { chevron, iceBoard } from './chevron.ts'
import { iceMarkers } from '../game/frost.ts'
import { TAU } from '../game/math.ts'
import { canvasMap, meshData, MeshBuilder, tileScenery, type XYZ } from './art.ts'
import { lighting, type Lighting } from './light.ts'

const yellow = '#ffda21'
function signage(winter: boolean) {
  return canvasMap(2048, 1024, (ctx) => {
    const rect = (x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = c
      ctx.fillRect(x, y, w, h)
    }
    const caption = (word: string, x: number, y: number, size: number, color: string, stretch = 1) => {
      ctx.save()
      ctx.fillStyle = color
      ctx.font = '900 ' + size + 'px Arial, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      ctx.translate(x, y)
      ctx.transform(stretch, 0, -0.21, 1, 0, 0)
      ctx.fillText(word, 0, 0)
      ctx.restore()
    }
    rect(0, 0, 2048, 1024, '#15191d')
    for (let a = 0; a < 2; a++)
      for (let i = 0; i < 7; i++)
        for (let j = 0; j < 5; j++) {
          if ((i + j) % 2 === 0) rect(a * 1712 + i * 48, 8 + j * 48, 48, 48, '#fdfdff')
        }
    caption('STRADA', 910, 135, 187, '#ffffff', 1.24)
    caption('GT', 1533, 135, 187, yellow, 1.2)
    rect(0, 250, 2048, 6, yellow)
    ctx.drawImage(chevron(true), 0, 256)
    ctx.drawImage(chevron(false), 256, 256)
    ;[50, 100, 150].forEach((n, i) => {
      const x = 512 + i * 384
      rect(x, 256, 384, 256, '#0f1422')
      rect(x + 8, 264, 368, 240, '#f8f8f5')
      rect(x + 22, 278, 340, 212, '#101720')
      caption(String(n), x + 183, 393, 165, '#ffffff')
    })
    if (winter) ctx.drawImage(iceBoard(), 1664, 256)
    rect(0, 512, 1024, 256, '#14171e')
    rect(1024, 512, 1024, 256, yellow)
    caption('STRADA', 365, 649, 144, '#f9f9fb')
    caption('GT', 825, 649, 144, yellow)
    caption('CORSA', 1536, 650, 156, '#161921', 1.36)
    for (let i = 0; i < 2; i++) {
      const x = 1024 * i
      rect(x, 768, 1024, 256, i ? '#f9fafb' : '#181a20')
      caption(i ? 'VELOCE' : 'SCUDERIA', x + 500, 905, 128, i ? '#171b20' : '#e9e9ed', 1.21)
      rect(x + 70, 981, 884, 11, i ? '#e22f23' : yellow)
    }
  })
}

export function fixtures(track: Track, light: Lighting, tv = false) {
  const group = new THREE.Group()
  const solid = new MeshBuilder()
  if (track.info.id === 'hakone' || track.info.id === 'harbor' || track.snow)
    group.add(evening(track, solid, light))
  const screens: number[] = [],
    coords: number[] = [],
    ids: number[] = []
  const width = track.info.width
  function board(s: number, x: number, y: number, w: number, h: number, tile: number, angle = 0) {
    const f = track.sample(s, x)
    const a = f.heading + angle
    const dx = Math.cos(a) * w * 0.5,
      dz = Math.sin(a) * w * 0.5
    const i = screens.length / 3
    const [left, top, size] = [
      [0, 0, 2048],
      [0, 256, 256],
      [256, 256, 256],
      [512, 256, 384],
      [896, 256, 384],
      [1280, 256, 384],
      [0, 512, 1024],
      [1024, 512, 1024],
      [0, 768, 1024],
      [1024, 768, 1024],
      [1664, 256, 384],
    ][tile]
    const u = (left + 3) / 2048,
      v = 1 - (top + 253) / 1024,
      r = (left + size - 3) / 2048,
      b = 1 - (top + 3) / 1024
    screens.push(
      f.x - dx,
      f.y + y,
      f.z - dz,
      f.x + dx,
      f.y + y,
      f.z + dz,
      f.x + dx,
      f.y + y + h,
      f.z + dz,
      f.x - dx,
      f.y + y + h,
      f.z - dz,
    )
    coords.push(u, v, r, v, r, b, u, b)
    ids.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  function box(s: number, x: number, y: number, w: number, h: number, d: number, tone: number, kind = 0) {
    const f = track.sample(s, x)
    solid.box([f.x, f.y + y, f.z], [w, h, d], tone, kind, f.heading, -f.slope)
  }
  const rail = width + 1.96
  // The lit port wall stands in front of the steel rail, including the
  // posts and reflectors. Keep the turn boards above it.
  const wall = tv && track.info.id === 'harbor'
  const n = Math.round(track.length / 3.85)
  for (const side of [-1, 1]) {
    const guard = (s: number, dx: number, y: number): XYZ => {
      const f = track.sample(s, (rail + dx) * side)
      return [f.x, f.y + y, f.z]
    }
    const profile = [
      [0.015, 0.38, 0x565759],
      [0, 0.46, 0x727678],
      [-0.085, 0.54, 0xbac1c4],
      [0.005, 0.615, 0x575659],
      [-0.067, 0.708, 0xcbcbcd],
      [-0.065, 0.765, 0xaaaaaa],
      [0.07, 0.78, 0xe5e2df],
    ]
    if (tv) profile.splice(2, 2)
    const quay = track.info.id === 'riviera' && side === -1
    for (let i = 0; i < n; i++) {
      const s = (i * track.length) / n,
        t = ((i + 1) * track.length) / n
      const f = track.near(s)
      if (track.snow) {
        if (i % 3 === 0 && Math.min(s, track.length - s) > 2) {
          const x = (width + 1.97) * side
          box(s, x, 0.84, 0.104, 1.97, 0.104, 0xd51c23, 3)
          box(s, x, 1.43, 0.112, 0.245, 0.112, 0xfffdeb, 4)
          box(s, x, 1.86, 0.117, 0.1, 0.117, 0xffe092, 4)
        }
      } else if (quay && Math.sin(s * 0.012) < -0.09) {
        solid.quad(guard(s, 0, -0.28), guard(s, 0, 0.83), guard(t, 0, 0.83), guard(t, 0, -0.28), 0xc7b69b, 2)
        solid.quad(
          guard(s, -0.07, 0.83),
          guard(s, 0.4, 0.83),
          guard(t, 0.4, 0.83),
          guard(t, -0.07, 0.83),
          0xe3d6be,
        )
        box(s, rail * side, 0.78, 0.5, 0.19, 0.26, 0xddd4c6)
      } else if (!wall) {
        for (let j = 1; j < profile.length; j++) {
          const [a, y] = profile[j - 1],
            [b, h, color] = profile[j]
          solid.quad(guard(s, a, y), guard(t, a, y), guard(t, b, h), guard(s, b, h), color, 1)
        }
        box(s, (rail + 0.08) * side, 0.26, 0.16, 0.99, 0.17, 0x65686b, 1)
      }
      if (!wall && !track.snow && i % 3 === 0) {
        box(s, rail * side, 0.91, 0.13, 0.35, 0.12, 0xdfdbcb)
        box(s - 0.066, rail * side, 0.97, 0.11, 0.11, 0.034, side === 1 ? 0xfc5321 : 0xffdf9e, 3)
      }
      if (f.curve * side < -0.006 && i % 4 === 0 && s > 50 && s < track.length - 65) {
        box(s, side * (rail + 0.54), 1.23, 0.11, 4.0, 0.11, 0x646161, 1)
        board(s - 0.14, (rail + 0.49) * side, 1.29, 1.92, 1.92, side === -1 ? 1 : 2, side * 0.31)
      }
    }
  }
  let previous = -500
  const markers: number[] = []
  for (let s = 178; s < track.length - 90; s += 8) {
    const f = track.near(s)
    if (Math.abs(f.curve) > 0.0105 && s - previous > 269) {
      previous = s
      const sign = Math.sign(f.curve)
      for (let j = 1; j <= 3; j++) {
        const q = s - j * 50
        markers.push(q)
        box(q, (rail + 0.25) * sign, 1.14, 0.09, 2.6, 0.09, 0x515151)
        board(q - 0.09, (rail + 0.25) * sign, 1.32, 1.65, 1.05, 2 + j)
      }
    }
  }

  if (track.snow) {
    for (const s of iceMarkers) {
      const side = Math.sign(track.near(s).curve) || 1
      const x = (rail + 0.8) * side
      box(s, x, 1.26, 0.11, 3.2, 0.11, 0x515568)
      board(s - 0.1, x, 1.35, 2.54, 1.69, 10, side * 0.26)
      markers.push(s)
    }
  }
  // Physical timing gantry, start lamps and track banners.
  for (const sign of [-1, 1]) {
    box(0, (width + 1.42) * sign, 3.68, 0.83, 7.63, 1.4, 0x24262c)
    box(-0.72, (width + 1.42) * sign, 2.8, 0.39, 5.53, 0.095, 0xffd227)
    box(0, (width + 1.42) * sign, 0.59, 1.14, 1.51, 2, 0x333539)
    for (let j = 0; j < 6; j++) {
      const a = -83 + j * 21.3
      box(a, (rail + 1.12) * sign, 3.55, 0.115, 7.64, 0.115, 0x707176, 1)
      const offset = (rail + 1.12) * sign
      for (let i = 0; i < 2; i++) {
        const pa = track.sample(a, offset),
          pb = track.sample(a - 0.84, offset + sign * 1.02)
        const y = pa.y + 7.24 - i * 2.22
        solid.quad(
          [pa.x, y, pa.z],
          [pb.x, y - 0.1, pb.z],
          [pb.x, y - 2.32, pb.z],
          [pa.x, y - 2.22, pa.z],
          (j + i) % 2 ? 0xfacf21 : 0x23262b,
        )
      }
    }
  }
  box(0, 0, 6.47, (width + 2.1) * 2, 2.25, 1.4, 0x171b21)
  board(-0.763, 0, 5.39, (width + 1.96) * 2, 2.17, 0)
  box(0, 0, 5.13, 4.73, 0.87, 0.66, 0x0c0c12)
  for (let j = 0; j < 5; j++) {
    const x = (j - 2) * 0.83
    box(-0.345, x, 5.07, 0.75, 0.73, 0.13, 0x292d31)
    for (let k = 0; k < 12; k++) {
      const f = track.sample(-0.421, x)
      const p = (i: number): XYZ => [
        f.x + 0.274 * Math.cos((i * TAU) / 12),
        f.y + 5.07 + 0.274 * Math.sin((i * TAU) / 12),
        f.z,
      ]
      solid.quad(p(k), p(k + 1), [f.x, f.y + 5.07, f.z], [f.x, f.y + 5.07, f.z], 0x2b1316, 6 + j)
    }
  }
  // Sponsor hoardings in the runoff face the approach to each bend.
  for (let i = 45, k = 0; i < track.length - 25; i += 86, k++) {
    if (track.snow && (track.snow(i).lake || k % 3 !== 1)) continue
    const f = track.near(i)
    const sign = f.curve > 0 ? -1 : 1
    if (
      markers.some((s) => Math.abs(s - i) < 12) ||
      Math.abs(f.curve) > 0.005 ||
      Math.abs(track.near(i - 8).curve) > 0.005 ||
      Math.abs(track.near(i + 8).curve) > 0.005
    )
      continue
    const x = (rail + 1.75) * sign
    const angle = sign * 1.27
    const p = track.sample(i, x)
    const a = p.heading + angle
    for (const q of [-2.3, 2.3]) {
      solid.box(
        [p.x + Math.cos(a) * q + Math.sin(a) * 0.12, p.y - 1.65, p.z + Math.sin(a) * q - Math.cos(a) * 0.12],
        [0.14, 8.6, 0.14],
        0x363a3d,
        1,
        a,
      )
    }
    board(i, x, 1.03, 7.4, 1.72, 6 + (k % 4), angle)
  }
  const material = new THREE.ShaderMaterial({
    defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
    uniforms: light,
    side: THREE.DoubleSide,
    vertexShader: `
    attribute vec3 tint; varying vec3 world,C,N; varying float styleId;
    void main(){
      world=position; N=normal; C=tint; styleId=uv.x;
      gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
    }`,
    fragmentShader:
      lighting +
      `
    varying vec3 world,C,N; varying float styleId; uniform float signal;
    void main(){
      if(baking==1){gl_FragColor=vec4(1.);return;}
      vec3 d=world-cameraPosition, ray=normalize(d);
      vec3 n=gl_FrontFacing?normalize(N):-normalize(N);
      float shadow=sunlight(world+n*.09);
      vec3 c=C*diffuse(n,shadow);
      if(styleId>.5&&styleId<1.5){
        vec3 ref=reflect(ray,n);
        c+=sunColor*shadow*(.45*pow(max(0.,dot(ref,sunDir)),12.)+.056);
        c=mix(c,simpleTV==1?hazeColor:sky(ref),.13);
      }
      if(styleId>1.5&&styleId<2.5){
        float y=world.y*3.6, x=(world.x+world.z)*1.8+floor(y)*.5;
        c*=.73+.17*sin(127.*floor(x)+floor(y))+.08*cos(floor(y)*17.);
        c*=.56+.44*smoothstep(.01,.064,min(fract(x),fract(y)));
      }
      if(styleId>2.5&&styleId<3.5)c=C;
      if(styleId>3.5&&styleId<4.5)c=C*1.16;
      if(styleId>4.5&&styleId<5.5){
        // Corrugated sides and a hint of colored spill from the barriers.
        float ridge=sin(dot(world.xz,vec2(-n.z,n.x))*23.);
        c*=.81+.18*ridge+.15*smoothstep(.32,.87,ridge);
        c+=vec3(.22,.055,.23)*exp(-world.y*.41);
      }
      if(sceneId==3&&C.r>.7&&C.g<.4)c+=C*.23;
      if(styleId>5.5){
        if(signal==0.) c=vec3(.31,1.,.15);
        else if(signal>0.&&styleId-5.5<(4.-signal)*1.72)c=vec3(1.,.065,.018);
      }
      gl_FragColor=vec4(atmosphere(c,ray,length(d)),1.);
    }`,
  })
  group.add(tileScenery(new THREE.Mesh(solid.build(), material), 190))
  const signs = new THREE.Mesh(
    meshData(screens, coords, ids),
    new THREE.ShaderMaterial({
      defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
      uniforms: { ...light, signs: { value: signage(!!track.snow) } },
      side: THREE.DoubleSide,
      vertexShader: `
      varying vec3 world;varying vec2 vTex;
      void main(){
        world=position;vTex=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
      fragmentShader:
        lighting +
        `
      varying vec3 world;varying vec2 vTex;uniform sampler2D signs;
      void main(){
        vec3 d=world-cameraPosition;
        vec3 c=texture2D(signs,vTex).rgb;
        if(sceneId==4&&vTex.y>.5&&vTex.y<.75&&vTex.x<.25){
          c=c.r*(vTex.x<.125?vec3(.13,.98,1.):vec3(1.,.07,.51));
        }else c*=.86+.14*sunlight(world);
        gl_FragColor=vec4(atmosphere(c,normalize(d),length(d)),1.);
      }`,
    }),
  )
  group.add(signs)
  return group
}
