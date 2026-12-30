import * as THREE from 'three'
import { loadArt } from './art.ts'
import { setupLight, bakeShadows, backdrop } from './light.ts'
import { landscape } from './terrain.ts'
import { roadSurface } from './road.ts'
import { fixtures } from './furniture.ts'
import { carKit, vehicle } from './vehicle.ts'
import { rainfall } from './rain.ts'
import { snowfall } from './snow.ts'
import { reflection } from './reflection.ts'
import { tireEffects } from './effects.ts'
import { createMirror } from './mirror.ts'
import { behind } from '../game/mirror.ts'
import type { Track } from '../game/tracks.ts'
import type { Storm } from '../game/storm.ts'
import type { CameraMode, Car } from '../game/drive.ts'
import { clamp, damp, delta, TAU } from '../game/math.ts'

export type PhotoView = { back: number; side: number; height: number; target: number; fov: number }
export type Tile = { id: number; x: number; y: number; width: number; height: number }
export type World = Awaited<ReturnType<typeof createWorld>>
export type Quality = 'Auto' | 'High' | 'Low'
export async function createWorld(
  canvas: HTMLCanvasElement,
  track: Track,
  quality: Quality | 'TV' | 'TV compact' | 'TV software',
  signal: AbortSignal,
) {
  const wet = track.info.weather === 'Rain'
  const snow = !!track.snow
  const art = await loadArt(track.info.id, wet)
  if (signal.aborted) throw new DOMException('Scene closed', 'AbortError')
  const software = quality === 'TV software'
  const compactTV = quality === 'TV compact' || software
  const tv = quality === 'TV' || compactTV
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: quality !== 'Low' && !compactTV,
    powerPreference: 'high-performance',
    alpha: false,
  })
  const light = setupLight(track.info.id, art)
  const camera = new THREE.PerspectiveCamera(57, 1, 0.12, 1700)
  const scene = new THREE.Scene()
  const compact =
    quality === 'Low' ||
    compactTV ||
    (quality === 'Auto' && (window.innerWidth < 850 || navigator.hardwareConcurrency <= 4))
  const b = track.bounds
  const center = new THREE.Vector3((b.east + b.west) * 0.5, 12, (b.north + b.south) * 0.5)
  scene.add(landscape(track, art, light, compact || tv, tv), fixtures(track, light, tv))
  // Keep the baked map at 2K on TVs. The multisampled display buffer can
  // grow to 4K during the race and shares the same graphics memory.
  const shadow = bakeShadows(renderer, scene, light, center, software ? 512 : compact || tv ? 2048 : 4096)
  const road = roadSurface(track, art, light, tv)
  scene.add(backdrop(light, tv), road)
  const rain = wet ? rainfall(track, light, compact, tv) : null
  if (rain) scene.add(rain.group)
  const winter = snow ? snowfall(track, light, compact, tv) : null
  if (winter) scene.add(winter.group)
  const closeKit = carKit(!compactTV),
    farKit = carKit(false, tv)
  let playerKit = closeKit
  const player = vehicle(light, closeKit, tv)
  const effects = tireEffects(track, compact)
  scene.add(player.group, effects.group)
  const reflectionPass =
    !compact && (wet || track.info.id === 'harbor' || (snow && !tv))
      ? reflection(renderer, scene, light, [
          road,
          effects.group,
          scene.getObjectByName('ground')!,
          ...(rain ? [rain.group] : []),
          ...(winter ? [winter.group] : []),
        ])
      : null
  const others: ReturnType<typeof vehicle>[] = []
  const rivalTracks = new Map<number, ReturnType<typeof tireEffects>>()
  const target = new THREE.Vector3()
  const frame = canvas.parentElement?.querySelector<HTMLElement>('.rear-mirror')
  let mirror: ReturnType<typeof createMirror> | undefined
  let showing = false
  let width = 0,
    height = 0,
    aspect = 1
  let scale = 1,
    prevScale = 0,
    frames = 0,
    total = 0
  function resize() {
    const w = canvas.clientWidth || innerWidth,
      h = canvas.clientHeight || innerHeight
    if (w === width && h === height && prevScale === scale) return
    width = w
    height = h
    prevScale = scale
    const limit = quality === 'High' ? 3800000 : quality === 'Low' ? 600000 : 1550000
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(limit / (w * h))) * scale
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    camera.aspect = aspect = w / h
  }
  function adapt(dt: number) {
    if (quality !== 'Auto' || dt <= 0 || dt > 0.45) return
    total += dt
    if (++frames >= 36) {
      if (total > 1.11) scale = Math.max(0.57, scale - 0.13)
      else if (total < 0.66) scale = Math.min(1, scale + 0.04)
      frames = total = 0
    }
  }
  // TV seats share one context, scenery, shadows and vehicle geometry. Keep
  // camera springs independent so the other cars never pull a view sideways.
  const springs: { bearing: number; smoothedX: number; roll: number; boost: number }[] = []
  const local = new THREE.Vector3()
  let paradeTime = 0
  function draw(
    c: Car,
    rivals: Car[],
    view: CameraMode,
    dt: number,
    countdown: number,
    reduced: boolean,
    noContact = false,
    photo?: PhotoView,
    tile?: Tile,
    results = false,
    storm?: Storm,
  ) {
    if (!tile) resize()
    if (tile) {
      const left = Math.round(canvas.width * tile.x)
      const bottom = Math.round(canvas.height * (1 - tile.y - tile.height))
      const w = Math.round(canvas.width * (tile.x + tile.width)) - left
      const h = Math.round(canvas.height * (1 - tile.y)) - bottom
      renderer.setScissorTest(true)
      renderer.setViewport(left, bottom, w, h)
      renderer.setScissor(left, bottom, w, h)
      camera.aspect = aspect = w / h
      // Scale by each driver's picture. Do this before updating the camera
      // projection so the frustum also rejects geometry beyond the rain fog.
      // Include rounded 720p sizes on surfaces such as 1918 × 1078.
      light.simpleTV.value = w * h <= 1280 * 720 * 1.01 ? 1 : 0
      camera.far = snow ? (light.simpleTV.value ? 380 : 510) : light.simpleTV.value ? (wet ? 390 : 720) : 1700
      // At 360p and in small splits reuse the simpler vehicle geometry.
      const kit = w * h < 600 * 600 ? farKit : closeKit
      if (kit !== playerKit) {
        player.useGeometry(kit)
        playerKit = kit
      }
    }
    if (!tile && countdown < 0) adapt(dt)
    if (!tile?.id) light.clock.value += dt
    light.auroraTime.value = reduced ? 0 : light.clock.value
    light.speed.value = c.speed
    light.signal.value = countdown
    const f = track.sample(c.s, c.x)
    if (!tile?.id) paradeTime = results ? paradeTime + dt : 0
    const portrait = clamp((1.25 - aspect) / 0.75)
    // Frame the car beside the standings. Ease into a low tracking shot
    // and keep the camera inside the rail as the road bends.
    if (results) {
      const drift = reduced ? 0 : Math.sin(paradeTime * 0.36)
      const side = clamp(drift * 2.35, -track.info.width - c.x, track.info.width - c.x)
      photo = {
        back: 5.95 - 0.45 * Math.abs(drift) + portrait * 1.75,
        side,
        height: 1.67 + 0.44 * Math.cos(reduced ? 0 : paradeTime * 0.52) + f.bank * side,
        target: 1.02,
        fov: (aspect > 1 && (height < 560 || tile) ? 51 : 45) + portrait * 32,
      }
    }
    player.set(c, track)
    effects.group.visible = !wet && (!tile || tile.width * tile.height === 1)
    if ((!photo || results) && effects.group.visible) effects.update(c, dt, reduced)
    light.shadowCount.value = 0
    const cast = (model: typeof player, car: Car) => {
      const { position: p, rotation: r } = model.group
      const slot = light.shadowCount.value++
      winter?.wake(slot, car)
      if (wet || snow || track.info.id === 'harbor')
        light.motion.value[slot].set(p.y, car.speed, car.braking ? 1 : 0, r.x)
      const shadow = light.silhouettes.value[slot]
      shadow.set(p.x, p.z, Math.cos(r.y), -Math.sin(r.y))
    }
    cast(player, c)
    const hood = view === 'Hood' && !photo
    showing = !!frame && !tile && hood && countdown < 0 && behind(c, rivals, track.length, showing)
    player.group.visible = true
    const near = view === 'Close'
    const force = reduced ? 0 : 1
    const fast = clamp((c.speed - 12) / 65)
    const angle = f.heading + (c.yaw + c.slip * 0.42) * (hood ? 0.57 : 0.26)
    // Paint IDs stay with each driver if an earlier seat leaves mid-race.
    const id = tile ? c.paint : 0
    const spring = (springs[id] ??= { bearing: angle, smoothedX: c.x, roll: 0, boost: 0 })
    spring.boost = damp(spring.boost, c.boosting ? 1 : 0, c.boosting ? 9 : 5, dt)
    let { bearing, smoothedX, roll } = spring
    if (Math.abs(smoothedX - c.x) > 4.5) {
      bearing = angle
      smoothedX = c.x
    }
    bearing += delta(angle - bearing, TAU) * (1 - Math.exp(-dt * 10))
    smoothedX = damp(smoothedX, c.x, 9, dt)
    const pitch = Math.atan(f.slope)
    const back = photo?.back ?? (hood ? -1.015 : (near ? 5.38 : 6.81) + portrait * 1.21 + fast * 0.53 * force)
    const cameraHeight = photo?.height ?? (hood ? 1.12 : (near ? 1.77 : 2.49) + portrait * 1.03 + fast * 0.17)
    const side = photo?.side ?? (hood ? 0 : (smoothedX - c.x) * 0.34)
    const cam = photo ? f.heading : hood ? f.heading + c.yaw + c.slip : bearing
    const crash = force * c.hit
    camera.position.set(
      f.x - Math.sin(cam) * back + Math.cos(cam) * side + crash * 0.075 * Math.cos(c.ticks * 2.3),
      f.y + cameraHeight - back * Math.sin(pitch) + crash * 0.049 * Math.cos(c.ticks * 3.8),
      f.z + Math.cos(cam) * back + Math.sin(cam) * side,
    )
    roll = damp(roll, f.bank * 0.49 + c.roll * 0.025 * force, 7, dt)
    spring.bearing = bearing
    spring.smoothedX = smoothedX
    spring.roll = roll
    const look = track.sample(c.s + (hood ? 24 : 13), c.x)
    const lead = delta(look.heading - f.heading, TAU)
    const direction = f.heading + (c.yaw + c.slip * 0.25) * (hood ? 0.71 : 0.29) + lead * (hood ? 0.52 : 0.27)
    const dist = hood ? 24 : 12
    if (photo) {
      target.set(f.x, f.y + photo.target, f.z)
    } else {
      target.set(
        f.x + Math.sin(direction) * dist,
        f.y +
          dist * Math.sin(pitch) +
          (look.slope - f.slope) * 3 -
          (hood ? 0.78 : near ? 0.31 : 1.01) -
          portrait * 1.03,
        f.z - Math.cos(direction) * dist,
      )
    }
    camera.up.set(0, 1, 0)
    camera.lookAt(target)
    if (!photo) camera.rotateZ(roll)
    const speedZoom = (fast + spring.boost) * 6 * force
    camera.fov = photo?.fov ?? (hood ? 69 : near ? 53 : 56) + portrait * 19 + speedZoom
    if (results) {
      const vertical = aspect <= 1
      const offset = reduced ? 1 : 1 - Math.exp(-paradeTime * 5)
      const shift = height < 560 || tile ? 0.265 : Math.min(0.245, 0.404 / aspect)
      camera.setViewOffset(
        aspect,
        1,
        vertical ? 0 : -aspect * shift * offset,
        vertical ? 0.3 * offset : 0,
        aspect,
        1,
      )
    } else {
      if (camera.view?.enabled) camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }
    for (let i = 0; i < Math.max(rivals.length, others.length); i++) {
      if (i === others.length) {
        const model = vehicle(light, farKit, tv)
        scene.add(model.group)
        others.push(model)
      }
      const rival = rivals[i],
        model = others[i]
      if (!rival) {
        model.group.visible = false
        continue
      }
      const gap = delta(rival.s - c.s, track.length)
      const lateral = Math.abs(rival.x - c.x)
      const separation = Math.hypot(gap * 0.51, lateral)
      const opacity = noContact ? clamp((separation - 1.15) / 1.17) : 1
      model.group.visible =
        gap > (showing ? -92 : -6) && gap < 355 && opacity > 0.01 && (!rival.finish || gap > 6)
      if (model.group.visible) {
        model.set(rival, track, opacity)
        if (gap < 84 && opacity > 0.65) cast(model, rival)
      }
    }
    if (winter && !tile && (!photo || results) && dt > 0) {
      for (const rival of rivals) {
        if (rivalTracks.has(rival.paint) || Math.abs(delta(rival.s - c.s, track.length)) > 96) continue
        const trail = tireEffects(track, true)
        rivalTracks.set(rival.paint, trail)
        effects.group.add(trail.group)
      }
      // Let old tracks fade when the driver moves away or leaves the race.
      for (const [paint, trail] of rivalTracks) {
        const rival = rivals.find((r) => r.paint === paint && Math.abs(delta(r.s - c.s, track.length)) <= 96)
        trail.update(rival, dt, reduced)
      }
    }
    const area = tile ? tile.width * tile.height : 1
    winter?.update(c, reduced && (!photo || results), area < 1, canvas.width * canvas.height * area)
    rain?.update(
      c,
      camera,
      reduced && (!photo || results),
      area < 1,
      canvas.width * canvas.height * area,
      storm,
    )
    light.reflecting.value = 0
    if (reflectionPass && (tile ? tvReflections : scale > 0.77)) reflectionPass.render(camera, f)
    renderer.render(scene, camera)
    if (showing && frame) {
      mirror ??= createMirror(renderer, scene, track, frame, compact)
      light.reflecting.value = 0
      const weather = rain ?? winter
      const visible = weather?.group.visible
      if (weather) weather.group.visible = false
      mirror.render(c, player.group)
      if (weather) weather.group.visible = !!visible
    } else mirror?.hide()
  }
  const project = (car: Car) => {
    const p = track.sample(car.s, car.x)
    local.set(p.x, p.y + 1.73, p.z).project(camera)
    return { x: (local.x + 1) * 50, y: (1 - local.y) * 50, visible: local.z > 0 && local.z < 1 }
  }
  function dispose() {
    mirror?.dispose()
    light.reflection.value = null
    reflectionPass?.dispose()
    const resources = new Set<{ dispose(): void }>([shadow])
    for (const map of Object.values(art)) if (map) resources.add(map)
    for (const kit of [closeKit, farKit]) for (const item of Object.values(kit)) if (item) resources.add(item)
    scene.traverse((item) => {
      if (item instanceof THREE.Mesh || item instanceof THREE.Sprite) {
        resources.add(item.geometry)
        const m = item.material
        resources.add(m)
        if (m instanceof THREE.ShaderMaterial)
          for (const uniform of Object.values(m.uniforms)) {
            if (uniform.value instanceof THREE.Texture) resources.add(uniform.value)
          }
      }
    })
    for (const item of resources) item.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
  let tvReflections = false
  function setTVSize(w: number, h: number, reflections: boolean) {
    tvReflections = reflections
    if (width === w && height === h) return
    width = w
    height = h
    renderer.setSize(w, h, false)
  }
  return { draw, project, dispose, setTVSize, art, info: renderer.info }
}
