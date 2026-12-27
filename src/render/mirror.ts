import * as THREE from 'three'
import type { Track } from '../game/tracks.ts'
import type { Car } from '../game/drive.ts'

// A second perspective on the same cars and scenery. Keep the small feed
// on the GPU, mirror it horizontally, and reuse it between camera updates.
export function createMirror(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  track: Track,
  frame: HTMLElement,
  compact: boolean,
) {
  const rear = new THREE.PerspectiveCamera(24, 4, 0.18, 1700)
  const texture = new THREE.WebGLRenderTarget(compact ? 424 : 720, compact ? 106 : 180)
  const panel = new THREE.Scene()
  const camera = new THREE.Camera()
  const material = new THREE.ShaderMaterial({
    uniforms: { feed: { value: texture.texture } },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 point;
      void main() { point = uv; gl_Position = vec4(position.xy,0.,1.); }
    `,
    fragmentShader: `
      uniform sampler2D feed;
      varying vec2 point;
      void main() {
        vec2 p = abs((point - .5)*vec2(4.,1.));
        if (length(max(p-vec2(1.89,.39),0.)) > .11) discard;
        vec3 view = texture2D(feed,vec2(1.-point.x,point.y)).rgb;
        float shade = 1. - .18 * pow(max(p.x*.5,p.y*2.),6.);
        gl_FragColor = vec4(view * vec3(.97, 1., 1.03) * shade,1.);
      }
    `,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  panel.add(quad)
  const viewport = new THREE.Vector4()
  const canvas = renderer.domElement
  let refreshed = -Infinity
  let pixelWidth = 0,
    pixelHeight = 0
  let dirty = true
  let active = false
  const observer = new ResizeObserver(() => {
    dirty = true
  })
  observer.observe(frame)
  function measure() {
    // These siblings share the playfield as their offset parent. Work in
    // that space even while the phone OS rotates the viewport underneath.
    // The frame's left inset marks its centre (translateX(-50%)).
    const width = frame.offsetWidth
    const height = frame.offsetHeight
    const x = canvas.width / canvas.clientWidth
    const y = canvas.height / canvas.clientHeight
    viewport.set(
      Math.round((frame.offsetLeft - width / 2) * x),
      Math.round((canvas.clientHeight - frame.offsetTop - height) * y),
      Math.round(width * x),
      Math.round(height * y),
    )
    pixelWidth = canvas.width
    pixelHeight = canvas.height
    dirty = false
  }
  return {
    hide() {
      if (active) frame.classList.remove('visible')
      active = false
    },
    render(driver: Car, body: THREE.Group) {
      const now = performance.now()
      if (!active || dirty || pixelWidth !== canvas.width || pixelHeight !== canvas.height) measure()
      if (!active || now - refreshed >= (compact ? 45 : 32)) {
        const eye = track.sample(driver.s + 0.72, driver.x)
        const target = track.sample(driver.s - 17, driver.x)
        rear.position.set(eye.x, eye.y + 1.46, eye.z)
        rear.lookAt(target.x, target.y + 0.56, target.z)
        rear.rotateZ(-eye.bank * 0.5)
        body.visible = false
        renderer.setRenderTarget(texture)
        renderer.render(scene, rear)
        renderer.setRenderTarget(null)
        body.visible = true
        refreshed = now
      }
      renderer.autoClear = false
      renderer.setViewport(viewport)
      renderer.render(panel, camera)
      renderer.setViewport(0, 0, canvas.width, canvas.height)
      renderer.autoClear = true
      if (!active) frame.classList.add('visible')
      active = true
    },
    dispose() {
      observer.disconnect()
      texture.dispose()
      material.dispose()
      quad.geometry.dispose()
    },
  }
}
