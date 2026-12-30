import * as THREE from 'three'
import { bridges, type Track } from '../game/tracks.ts'
import { clamp, mix, random, TAU } from '../game/math.ts'
import { meshData, MeshBuilder, tileScenery, type Art } from './art.ts'
import { lighting, worldVertex, type Lighting } from './light.ts'
import { landmarks } from './landmarks.ts'
import { pineTiles } from '../game/frost.ts'
import { frostVillage } from './frostVillage.ts'

const smooth = (a: number, b: number, t: number) => {
  const x = clamp((t - a) / (b - a))
  return x * x * (3 - 2 * x)
}

export function landscape(track: Track, art: Art, light: Lighting, low: boolean, tv = false) {
  const riviera = track.info.id === 'riviera',
    desert = track.info.id === 'canyon',
    wet = track.info.id === 'hakone',
    port = track.info.id === 'harbor'
  const snow = track.snow
  const area = new THREE.Group()
  const { west, east, north, south } = track.bounds
  const border = riviera ? 76 : 136
  // The quay is nearly flat and has no rocks, banks of foliage or cliffs.
  const cell = tv && port ? 8 : snow && tv ? 5.5 : low ? 4 : 2.65
  const x0 = west - border,
    z0 = north - border
  const cols = Math.ceil((east + border - x0) / cell),
    rows = Math.ceil((south + border - z0) / cell)
  const count = (cols + 1) * (rows + 1)
  const closest = new Uint16Array(count),
    distances = new Float32Array(count).fill(Infinity)
  const heights = new Float32Array(count)
  const rand = random(3998)
  const at = (a: number, b: number) => b * (cols + 1) + a
  // A nearest-road height field keeps inner hairpins joined without folding
  // the ground ribbon over itself. Only the first few metres must match the bank.
  const radius = Math.ceil(178 / cell)
  for (let k = 0; k < track.frames.length; k += 4) {
    const f = track.frames[k],
      a = Math.round((f.x - x0) / cell),
      b = Math.round((f.z - z0) / cell)
    const endA = Math.min(a + radius, cols),
      endB = Math.min(b + radius, rows)
    for (let j = Math.max(0, b - radius); j <= endB; j++) {
      const dz = z0 + j * cell - f.z
      for (let i = Math.max(0, a - radius); i <= endA; i++) {
        const dx = x0 + i * cell - f.x,
          d = dx * dx + dz * dz
        const n = at(i, j)
        if (d < distances[n]) {
          distances[n] = d
          closest[n] = k
        }
      }
    }
  }
  const pos: number[] = [],
    uv: number[] = [],
    index: number[] = []
  function ridge(x: number, z: number) {
    return (
      Math.sin(x * 0.039 + Math.cos(z * 0.013)) * 0.44 +
      Math.cos(0.042 * z + 0.011 * x) * 0.29 +
      Math.sin(z * 0.061 + x * 0.077) * 0.17 +
      Math.sin(z * 0.094 - x * 0.24) * 0.1
    )
  }
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const n = at(i, j),
        f = track.frames[closest[n]]
      const x = x0 + i * cell,
        z = z0 + j * cell
      const lateral = (x - f.x) * Math.cos(f.heading) + (z - f.z) * Math.sin(f.heading)
      const along = (x - f.x) * Math.sin(f.heading) - (z - f.z) * Math.cos(f.heading)
      const d = Math.sqrt(distances[n])
      const edge = track.info.width + (low ? 4.6 : 3.65)
      const side = lateral > 0 ? 1 : -1
      const level = f.y + clamp(lateral, -edge, edge) * f.bank + along * f.slope - 0.28
      const hill = ridge(x, z)
      const noise = rand() - 0.5
      const near = clamp((d - edge - 1) * 0.34)
      const crag = smooth(0.04, 0.51, hill)
      let y = 0
      if (riviera) {
        if (side === -1) {
          const ledge = crag * 9
          y = -smooth(edge + ledge, edge + 28 + ledge, d) * (52 + 10 * hill) + noise * near * 1.3
        } else {
          y =
            near * (noise * 2.2 + hill * 0.7) +
            (6 + crag * 27) * smooth(edge + 0.5, edge + 24 - crag * 9, d) +
            smooth(23, 75, d) * (19 + 23 * hill + noise * 4)
        }
      } else if (desert) {
        const shelf = smooth(0.19, 0.62, hill + noise * 0.079)
        y =
          near * (noise * 1.03 + hill * 1.7) +
          smooth(edge + 6, edge + 35, d) * (-4 + hill * 6) +
          shelf * (smooth(edge + 5, edge + 18, d) * 9 + smooth(edge + 21, edge + 28, d) * 10)
      } else {
        y =
          near * (noise * 0.56 + hill * 0.8) +
          smooth(edge + 1, edge + 36, d) * (6 * side + hill * 15 + crag * 11) +
          smooth(32, 92, d) * (18 * side + hill * 26 + noise * 3)
      }
      const far = smooth(57, 137, d)
      const horizon = riviera && side === -1 ? -82 : (desert ? -9 : 12) + hill * 27
      const lake = snow?.((closest[n] * track.length) / track.frames.length).lake || 0
      if (snow) {
        // A low shore lets the driver see across the entire lake. Keep the
        // village sites level and soften the hills beneath the snowpack.
        const open = 1 - smooth(210, 328, z)
        const terrain = smooth(edge + 3, edge + 38, d) * (hill * 11 + 5) + near * (hill + noise * 0.37)
        const upland = mix(level + terrain * smooth(90, 160, -z), 4 + (17 + 9 * open) * hill, far)
        heights[n] = mix(upland, -0.21 + noise * 0.025, lake)
      } else if (port) {
        heights[n] = mix(level, -0.1, smooth(edge, edge + 6, d))
      } else {
        if (wet) {
          const s = (closest[n] * track.length) / track.frames.length
          for (const [start, end] of bridges) {
            const span = smooth(start - 6, start + 9, s) * (1 - smooth(end - 9, end + 6, s))
            y = mix(y, -25 * smooth(edge, edge + 16, d), span)
          }
        }
        heights[n] = mix(level + y, horizon, far)
      }
      if (i === 0 || i === cols || j === 0 || j === rows) heights[n] -= 114
      if (i && j) {
        const a = n - cols - 2
        index.push(a, n, a + 1, a, n - 1, n)
      }
      uv.push(d, snow ? lake : noise)
    }
  // Soften Voronoi boundaries away from the track.
  for (let pass = 0; pass < 3; pass++) {
    const original = heights.slice()
    for (let j = 1; j < rows; j++)
      for (let i = 1; i < cols; i++) {
        const n = at(i, j)
        if (distances[n] > 40 * 40)
          heights[n] =
            original[n] * 0.25 +
            0.1875 * (original[n - 1] + original[n + 1] + original[n - cols - 1] + original[n + cols + 1])
      }
  }
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) pos.push(x0 + i * cell, heights[at(i, j)], z0 + j * cell)
  const ground = new THREE.Mesh(
    meshData(pos, uv, index),
    new THREE.ShaderMaterial({
      defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
      uniforms: { ...light, rockMap: { value: art.stone }, grassMap: { value: art.grass } },
      vertexShader: worldVertex,
      fragmentShader:
        lighting +
        /* glsl */ `
    varying vec3 world,N; varying vec2 tex;
    uniform sampler2D rockMap, grassMap;
    void main(){
      if(baking==1){gl_FragColor=vec4(1.);return;}
      vec3 n=normalize(N);
      vec3 d=world-cameraPosition;
      if(sceneId==5){
        float r=texture2D(grassMap,world.xz*.018).g;
        float crystal=texture2D(grassMap,world.xz*.107).g;
        vec3 c=vec3(.61,.709,.85)*(.78+.35*r+.11*crystal);
        c*=.69+.18*abs(n.y)+.17*sunlight(world+n*.26);
        if(tex.y>.01){
          vec3 image=sky(reflect(normalize(d),vec3(0.,1.,0.)));
          c=mix(c,vec3(.16,.26,.43)*(.6+.7*r)+image*.51+crystal*.085,tex.y);
        }
        vec3 ray=normalize(d);
        c=atmosphere(c,ray,length(d));
        // Only sample the horizon past the near terrain, where the
        // reduced TV view ends. Leave the frozen shoreline visible.
        float fade=max(smoothstep(78.,159.,length(d))*tex.y,smoothstep(242.,364.,length(d)));
        if(fade>.0)c=mix(c,sky(ray),fade);
        gl_FragColor=vec4(c,1.);
        return;
      }
      vec2 rockUV=vec2(world.x+world.z,world.y)*.093;
      vec3 rock=texture2D(rockMap,rockUV).rgb;
      rock*=.61+texture2D(rockMap,vec2(world.z-world.x*.5,world.y)*.032).g*.85;
      vec3 grass=texture2D(grassMap,world.xz*.2).rgb;
      float broad=texture2D(grassMap,world.xz*.024).g;
      grass*=.59+broad*.85;
      grass*=sceneId==2?vec3(.86,1.07,.87):vec3(.92,.89,.74);
      if(sceneId==3) grass*=vec3(.39,.78,.75);
      if(sceneId==4) grass=vec3(.22,.2,.29)*(.68+grass.g*.81);
      if(sceneId==1) grass=vec3(1.32,.93,.64)*(.32+grass.g*.78);
      float slope=1.-abs(n.y);
      float blend=smoothstep(.08,.39,slope+(broad-.48)*.44+tex.y*.16);
      vec3 color=mix(grass,rock,sceneId==4?0.:blend);
      float shadow=sunlight(world+n*.27);
      color*=diffuse(n,shadow)*1.08;
      color*=.89+.15*tex.y;
      vec3 ray=normalize(d);
      color=atmosphere(color,ray,length(d));
      vec2 fog=sceneId==3 && simpleTV==1 ? vec2(220.,375.) : vec2(355.,670.);
      if(sceneId!=0 && length(d)>fog.x)color=mix(color,sky(ray),smoothstep(fog.x,fog.y,length(d)));
      gl_FragColor=vec4(color,1.);
    }`,
    }),
  )
  const land = tileScenery(ground)
  land.name = 'ground'
  area.add(land)
  if (port) return area

  function terrainAt(x: number, z: number) {
    const i = clamp((x - x0) / cell, 0, cols - 0.001),
      j = clamp((z - z0) / cell, 0, rows - 0.001)
    const a = Math.floor(i),
      b = Math.floor(j)
    // Sample the exact supporting triangle. Bilinear height can float several
    // metres above a sharply folded rock face.
    const u = i - a,
      v = j - b
    const diag = mix(heights[at(a, b)], heights[at(a + 1, b + 1)], Math.min(u, v))
    return diag + Math.abs(u - v) * (heights[u > v ? at(a + 1, b) : at(a, b + 1)] - heights[at(a, b)])
  }
  function distanceAt(x: number, z: number) {
    return Math.sqrt(distances[at(Math.round((x - x0) / cell), Math.round((z - z0) / cell))])
  }

  if (snow && art.leaves) {
    const trees: Plant[] = []
    const interval = tv ? 3.5 : low ? 2.16 : 1.24
    for (let s = 0; s < track.length; s += interval) {
      const side = rand() < 0.5 ? 1 : -1
      const shore = snow(s).lake
      const village = s < 154 || s > track.length - 134
      const range = (village ? 30 : 15) + rand() ** 1.74 * 68
      const p = track.sample(s, range * side)
      if (shore || distanceAt(p.x, p.z) < 13.7 || (s > 2040 && s < 3040 && p.z > 95)) continue
      const h = terrainAt(p.x, p.z)
      if (h < p.y - 32) continue
      const height = 8.5 + rand() * (village ? 10 : 14.5)
      trees.push({ x: p.x, y: h - 0.76, z: p.z, h: height, type: Math.floor(rand() * 3) })
    }
    area.add(plants(trees, art.leaves, false, light, tv))
    area.add(frostVillage(track, light, terrainAt, low))
    return area
  }

  // Wind-eroded limestone and sandstone outcrops, built from irregular rings.
  const rocks = new MeshBuilder()
  function outcrop(x: number, y: number, z: number, w: number, height: number, depth: number) {
    const sides = desert && height > 10 ? 16 : 8
    const rotation = rand() * 6.28
    const jitter = Array.from({ length: sides }, () => rand() * 0.35 + 0.78)
    const levels = desert
      ? [
          [-0.49, 1.32],
          [0.23, 0.91],
          [0.34, 0.86],
          [0.41, 0.67],
          [0.56, 0.65],
          [0.59, 0.61],
          [0.87, 0.56],
          [0.97, 0.49],
          [1, 0],
        ]
      : [
          [-0.44, 1.09],
          [0.18, 1.1],
          [0.66, 0.81],
          [0.92, 0.53],
          [1, 0.015],
        ]
    let start = 0
    const tone = Math.floor(176 + rand() * 78) * 0x010101
    for (const [top, r] of levels) {
      const last = start
      start = rocks.pos.length / 3
      for (let i = 0; i < sides; i++) {
        const t = (i * TAU) / sides + rotation,
          m = jitter[i] * r * (0.92 + rand() * 0.15)
        const p = rocks.point(
          [
            x + w * Math.cos(t) * m,
            y + height * (top + (rand() - 0.5) * (desert ? 0.035 : 0.14)),
            z + depth * Math.sin(t) * m,
          ],
          tone,
        )
        if (top > 0) {
          const k = (i + 1) % sides
          rocks.index.push(last + i, p, start + k, last + i, start + k, last + k)
        }
      }
    }
  }
  for (let i = 0; i < track.length; i += low ? 6 : 3.4) {
    const desertPillar = desert && rand() < 0.078
    const sign = rand() < (riviera ? 0.85 : 0.52) ? 1 : -1
    const range = desertPillar ? 35 + rand() * 64 : 12.7 + rand() * 20
    const p = track.sample(i, sign * range)
    const y = terrainAt(p.x, p.z)
    const size = desertPillar ? 8 + rand() * 15 : rand() ** 2 * 5.5 + 0.38
    if (distanceAt(p.x, p.z) < size * 1.6 + 11.5 || y < p.y - 14) continue
    if (!desert && !riviera && rand() < 0.53) continue
    outcrop(
      p.x,
      y - size * 0.26,
      p.z,
      size,
      size * (desertPillar ? 1.4 + rand() * 2.75 : 0.8 + rand() * 1.9),
      size * (0.74 + rand() * 0.6),
    )
  }
  if (riviera) {
    // Anchor the viaduct to a headland that extends all the way to the sea.
    const f = track.sample(923)
    const shelf = random(884)
    for (let i = 0; i < 13; i++) {
      const x = -95 + (i ? shelf() - 0.5 : 0) * 31,
        z = -4 + (i ? shelf() - 0.5 : 0) * 43
      const w = i ? 9 + shelf() * 13 : 23
      outcrop(
        f.x + Math.cos(f.heading) * x - Math.sin(f.heading) * z,
        f.y - 23,
        f.z + Math.sin(f.heading) * x + Math.cos(f.heading) * z,
        w,
        i ? 28 + 20 * shelf() : 52,
        w * 1.17,
      )
    }
  }
  const rockGeometry = rocks.build().toNonIndexed()
  rockGeometry.computeVertexNormals()
  area.add(
    tileScenery(
      new THREE.Mesh(
        rockGeometry,
        new THREE.ShaderMaterial({
          uniforms: { ...light, rockMap: { value: art.stone } },
          side: THREE.DoubleSide,
          vertexShader: `varying vec3 world,N,T;attribute vec3 tint;
    void main(){world=position;N=normal;T=tint;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
          fragmentShader:
            lighting +
            `
    varying vec3 world,N,T; uniform sampler2D rockMap;
    void main(){
      if(baking==1){gl_FragColor=vec4(1.);return;}
      vec3 n=normalize(N),d=world-cameraPosition;
      vec3 weights=pow(abs(n),vec3(3.)); weights/=dot(weights,vec3(1.));
      vec3 tc=world*.14;
      vec3 rock=texture2D(rockMap,tc.zy).rgb*weights.x+
        texture2D(rockMap,tc.xz).rgb*weights.y+texture2D(rockMap,tc.xy).rgb*weights.z;
      float grit=texture2D(rockMap,vec2(world.z+world.x,world.y)*.052).g;
      vec3 c=T*rock*diffuse(n,sunlight(world+n*.24))*(.83+grit*.72);
      gl_FragColor=vec4(atmosphere(c,normalize(d),length(d)),1.);
    }`,
        }),
      ),
    ),
  )
  const trees: Plant[] = [],
    brush: Plant[] = []
  for (let s = 0; s < track.length; s += low ? 1 : 0.62) {
    const sign = rand() < (riviera ? 0.72 : 0.54) ? 1 : -1
    const range = track.info.width + 2.6 + rand() ** 2 * 14
    const p = track.sample(s, range * sign)
    const h = terrainAt(p.x, p.z)
    if (distanceAt(p.x, p.z) < track.info.width + 1.6 || h < p.y - 6) continue
    if (Math.abs(terrainAt(p.x + 1, p.z) - h) > 1.12 || Math.abs(terrainAt(p.x, p.z + 1) - h) > 1.12) continue
    const species = desert ? (rand() < 0.054 ? 0 : rand() < 0.72 ? 1 : 3) : riviera && rand() < 0.34 ? 2 : 3
    const tall = species === 0 ? 2.8 + rand() * 3 : species === 3 ? 0.27 + rand() * 0.52 : 0.54 + rand() * 1.1
    brush.push({ x: p.x, y: h - 0.17, z: p.z, h: tall, type: species })
  }
  if (!desert) {
    const spacing = tv ? 1.8 : low ? 2.4 : 1.36
    // The widest camera-facing pines are almost 18 metres across.
    // Leave room for their lower branches outside the barrier.
    const clearance = tv && wet ? track.info.width + 10 : 12.3
    for (let s = 0; s < track.length; s += spacing) {
      const sign = rand() < (riviera ? 0.92 : 0.68) ? 1 : -1
      const range = clearance + rand() ** 1.8 * (riviera ? 38 : 68)
      const p = track.sample(s, range * sign),
        h = terrainAt(p.x, p.z)
      if (distanceAt(p.x, p.z) < clearance - 0.5 || h < p.y - 23 || ridge(p.x + 172, p.z) < -0.48) continue
      const species = (riviera ? 0 : 2) + (rand() < (riviera ? 0.39 : 0.22) ? 1 : 0)
      const tall = wet ? 13 + rand() * 16 : (riviera ? 6 : 9) + rand() * (riviera ? 7 : 12)
      trees.push({ x: p.x, y: h - 1.05, z: p.z, h: tall, type: species })
    }
    // A rhythm of cypresses leading into the pit straight.
    if (riviera)
      for (let i = 0; i < 13; i++) {
        const p = track.sample(30 + i * 7, 12.3)
        trees.push({
          x: p.x,
          y: terrainAt(p.x, p.z) - 0.92,
          z: p.z,
          h: 10 + rand() * 3.5,
          type: i % 4 === 0 ? 0 : 1,
        })
      }
  }
  if (art.leaves) area.add(plants(trees, art.leaves, false, light, tv))
  if (art.shrubs) area.add(plants(brush, art.shrubs, true, light, tv))
  if (!wet) area.add(landmarks(track, art, light, terrainAt))
  return area
}

type Plant = { x: number; y: number; z: number; h: number; type: number }

function plants(items: Plant[], map: THREE.Texture, shrubs: boolean, light: Lighting, tv: boolean) {
  const g = new THREE.InstancedBufferGeometry()
  const base = new THREE.PlaneGeometry(1, 1)
  g.setAttribute('position', base.getAttribute('position'))
  g.setAttribute('uv', base.getAttribute('uv'))
  g.setIndex(base.getIndex())
  const winter = light.sceneId.value === 5
  const rects = winter
    ? pineTiles
    : shrubs
      ? [
          [0.005, 0.21, 0.045, 1],
          [0.187, 0.469, 0.045, 0.612],
          [0.488, 0.727, 0.045, 0.58],
          [0.746, 0.998, 0.045, 0.69],
        ]
      : [
          [0.001, 0.312, 0.021, 0.86],
          [0.313, 0.43, 0.018, 0.999],
          [0.48, 0.749, 0.018, 0.999],
          [0.751, 0.999, 0.018, 0.999],
        ]
  const rand = random(3628),
    dims: number[] = [],
    anchor: number[] = [],
    tiles: number[] = []
  for (const p of items) {
    const [u, u2, v, v2] = rects[p.type]
    const scale = ((u2 - u) * (winter ? 1.5 : 2)) / (v2 - v)
    anchor.push(p.x, p.y, p.z)
    dims.push(scale * p.h * (0.84 + rand() * 0.26) * (rand() > 0.5 ? 1 : -1), p.h, 0.71 + rand() * 0.4)
    tiles.push(u, u2, v, v2)
  }
  g.setAttribute('anchor', new THREE.InstancedBufferAttribute(new Float32Array(anchor), 3))
  g.setAttribute('dims', new THREE.InstancedBufferAttribute(new Float32Array(dims), 3))
  g.setAttribute('tile', new THREE.InstancedBufferAttribute(new Float32Array(tiles), 4))
  g.instanceCount = items.length
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      defines: tv ? { TV_CIRCUIT: light.sceneId.value } : {},
      uniforms: {
        ...light,
        atlas: { value: map },
        range: { value: shrubs ? 155 : tv && (winter || light.sceneId.value === 3) ? 320 : 440 },
      },
      vertexShader: `
    attribute vec3 anchor,dims; attribute vec4 tile;
    varying vec2 tc; varying vec3 world; varying float tint; varying vec2 cell;
    uniform float range;uniform int baking;
    void main(){
      if(baking==0 && length(anchor-cameraPosition)>range){gl_Position=vec4(2.,0.,0.,1.);return;}
      vec3 side=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));
      float foot=tile.z<.03 && tile.x<.01 ? .098:0.;
      world=anchor+side*(position.x+foot)*dims.x+vec3(0.,uv.y*dims.y,0.);
      tc=vec2(mix(tile.x,tile.y,uv.x),mix(tile.z,tile.w,uv.y));tint=dims.z*(.62+.47*uv.y);
      cell=uv;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,
      fragmentShader:
        lighting +
        `
    varying vec2 tc; varying vec3 world; varying float tint; varying vec2 cell;
    uniform sampler2D atlas;uniform float range;
    void main(){
      vec4 tex=texture2D(atlas,tc);
      if(range<160.){
        // Neighboring plants interlock at the edges of the atlas. Taper
        // empty corners so cut stems never appear beside a smaller shrub.
        float width=tc.x<.211&&cell.x>.5?mix(.18,.5,smoothstep(.15,.34,cell.y)):.5;
        if(tc.x>.17&&cell.x<.5&&tc.x<.211)width=.376;
        tex.a*=1.-smoothstep(width-.048,width,abs(cell.x-.5));
      }
      vec3 d=world-cameraPosition;
      if(tex.a<.37+(baking==1?0.:.64*smoothstep(.83,1.,length(d)/range)))discard;
      if(baking==1){gl_FragColor=vec4(1.);return;}
      vec3 c=tex.rgb*tint;
      if(sceneId==5)c*=vec3(.55,.66,.86);
      else c*=sceneId==3?vec3(.39,.69,.78):sceneId==0?vec3(.94,.77,.65):vec3(1.05,.98,.94);
      c*=simpleTV==1 && (sceneId==3 || sceneId==5) ? .92 : .79+.23*sunlight(world+sunDir*1.2);
      gl_FragColor=vec4(atmosphere(c,normalize(d),length(d)),1.);
    }`,
    }),
  )
  mesh.frustumCulled = false
  return mesh
}
