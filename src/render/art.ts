import * as THREE from 'three'
import type { CircuitId } from '../game/tracks.ts'
import { lightningAtlas } from './lightning.ts'

export const artUrl = (name: string) => import.meta.env.BASE_URL + 'art/' + name + '.webp'
export type Art = Awaited<ReturnType<typeof loadArt>>
export async function loadArt(id: CircuitId, wet = false) {
  const loader = new THREE.TextureLoader()
  const load = async (name: string, tile = false) => {
    const texture = await loader.loadAsync(artUrl(name))
    if (tile) {
      texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping
      texture.anisotropy = 4
    }
    return texture
  }
  const [sky, road, stone, grass, leaves, shrubs] = await Promise.all([
    load(id),
    load(id === 'lapland' ? 'lapland-ice' : 'asphalt', true),
    id === 'lapland' ? null : load(id === 'canyon' ? 'sandstone' : 'stone', true),
    load('grass', true),
    id !== 'canyon' ? load(id === 'lapland' ? 'lapland-pines' : 'vegetation') : null,
    id === 'lapland' ? null : load('scrub'),
  ])
  const bolts = wet ? new THREE.CanvasTexture(lightningAtlas()) : null
  return { sky, road, stone, grass, leaves, shrubs, bolts }
}

export function canvasMap(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = 4
  return texture
}

export function numeral(color: number) {
  return new THREE.Vector3((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255)
}

export function meshData(position: number[], uv: number[], indices: number[], normal?: number[]) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  if (normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  else g.computeVertexNormals()
  return g
}

// A single circuit spans more than a kilometre. Keep shared vertex and
// texture buffers, but cull batches behind the camera or outside the bend.
export function tileScenery(mesh: THREE.Mesh, size = 145) {
  const source = mesh.geometry
  const position = source.getAttribute('position')
  const index = source.getIndex()?.array
  const group = new THREE.Group()
  const tiles = new Map<number, { indices: number[]; bounds: THREE.Box3 }>()
  const p = new THREE.Vector3()
  const count = index ? index.length : position.count
  for (let i = 0; i < count; i += 3) {
    const a = index ? index[i] : i
    const cell = Math.floor(position.getX(a) / size) * 512 + Math.floor(position.getZ(a) / size)
    let tile = tiles.get(cell)
    if (!tile) {
      tile = { indices: [], bounds: new THREE.Box3() }
      tiles.set(cell, tile)
    }
    for (let j = 0; j < 3; j++) {
      const k = index ? index[i + j] : i + j
      tile.indices.push(k)
      tile.bounds.expandByPoint(p.fromBufferAttribute(position, k))
    }
  }
  for (const { indices, bounds } of tiles.values()) {
    const geometry = new THREE.BufferGeometry()
    for (const key in source.attributes) geometry.setAttribute(key, source.attributes[key])
    geometry.setIndex(indices)
    geometry.boundingBox = bounds
    geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere())
    group.add(new THREE.Mesh(geometry, mesh.material))
  }
  return group
}

// Static scenery and each car are packed by material. Vertices are shared
// across smooth panels. A second patch at a crease keeps its hard edge.
export type XYZ = [number, number, number]
export class MeshBuilder {
  pos: number[] = []
  uv: number[] = []
  color: number[] = []
  index: number[] = []
  point(p: XYZ, color: number, u = 0, v = 0) {
    this.pos.push(...p)
    this.color.push((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255)
    this.uv.push(u, v)
    return this.pos.length / 3 - 1
  }
  quad(a: XYZ, b: XYZ, c: XYZ, d: XYZ, color: number, kind = 0) {
    const i = this.point(a, color, kind, 0)
    this.point(b, color, kind, 0)
    this.point(c, color, kind, 1)
    this.point(d, color, kind, 1)
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  panel(
    cols: number,
    rows: number,
    point: (u: number, v: number) => XYZ,
    color: number,
    kind = 0,
    reverse = false,
  ) {
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const k = this.point(point(i / cols, j / rows), color, kind, j / rows)
        if (i > 0 && j > 0) {
          const a = k - cols - 2
          if (reverse) this.index.push(a, k, a + 1, a, k - 1, k)
          else this.index.push(a, a + 1, k, a, k, k - 1)
        }
      }
  }
  box(center: XYZ, size: XYZ, color: number, kind = 0, yaw = 0, tilt = 0) {
    const [x, y, z] = center,
      [w, h, l] = size
    const p = (a: number, b: number, c: number): XYZ => {
      const dx = a * w * 0.5,
        dy = b * h * 0.5,
        dz = c * l * 0.5
      return [
        x + dx * Math.cos(yaw) - dz * Math.sin(yaw),
        y + dy + dz * tilt,
        z + dx * Math.sin(yaw) + dz * Math.cos(yaw),
      ]
    }
    const a = p(-1, -1, -1),
      b = p(1, -1, -1),
      c = p(1, 1, -1),
      d = p(-1, 1, -1)
    const e = p(-1, -1, 1),
      f = p(1, -1, 1),
      g = p(1, 1, 1),
      i = p(-1, 1, 1)
    this.quad(a, d, c, b, color, kind)
    this.quad(f, g, i, e, color, kind)
    this.quad(a, e, i, d, color, kind)
    this.quad(b, c, g, f, color, kind)
    this.quad(i, g, c, d, color, kind)
    this.quad(a, b, f, e, color, kind)
  }
  build() {
    const g = meshData(this.pos, this.uv, this.index)
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.color, 3))
    return g
  }
}
