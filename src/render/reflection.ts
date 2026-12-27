import * as THREE from 'three'
import type { Frame } from '../game/tracks.ts'
import type { Lighting } from './light.ts'

// A small reflected view on the road tangent picks up actual cars, lamps,
// forest and bridges. Low-power and split-screen views use the sky and
// projected light streaks alone, without a second scene render.
export function reflection(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  light: Lighting,
  hidden: THREE.Object3D[],
) {
  const texture = new THREE.WebGLRenderTarget(512, 288)
  const eye = new THREE.PerspectiveCamera()
  const normal = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const origin = new THREE.Vector3()
  const visible = hidden.map(() => false)
  function render(camera: THREE.PerspectiveCamera, f: Frame) {
    origin.set(f.x, f.y, f.z)
    const s = Math.sin(f.heading),
      c = Math.cos(f.heading)
    normal.set(-c * f.bank - s * f.slope, 1, c * f.slope - s * f.bank).normalize()
    eye.position.copy(camera.position).sub(origin).reflect(normal).add(origin)
    eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal)
    camera.getWorldDirection(ray).reflect(normal)
    eye.lookAt(ray.add(eye.position))
    eye.projectionMatrix.copy(camera.projectionMatrix)
    eye.projectionMatrix.elements[8] *= -1
    eye.updateMatrixWorld()
    light.reflectionMatrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)
    const previous = renderer.getRenderTarget()
    for (const [i, layer] of hidden.entries()) {
      visible[i] = layer.visible
      layer.visible = false
    }
    try {
      renderer.setRenderTarget(texture)
      renderer.render(scene, eye)
    } finally {
      renderer.setRenderTarget(previous)
      for (const [i, layer] of hidden.entries()) layer.visible = visible[i]
    }
    light.reflection.value = texture.texture
    light.reflecting.value = 1
  }
  return { render, dispose: () => texture.dispose() }
}
