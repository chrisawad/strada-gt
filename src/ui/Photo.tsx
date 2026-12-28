import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, Download, RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react'
import type { Run } from '../game/run.ts'
import { clamp } from '../game/math.ts'

export function Photo({ run, close, notify }: { run: Run; close: () => void; notify: (s: string) => void }) {
  const canvas = useRef<HTMLDivElement>(null)
  const light = run.settings.quality === 'Very Low'
  const orbit = useRef({ angle: light ? -0.3 : -0.69, height: 1.34, zoom: 1 })
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const [saving, busy] = useState(false)
  const draw = () => {
    const { angle, height, zoom } = orbit.current
    const side = 6.46 * Math.sin(angle)
    const back = 6.46 * Math.cos(angle)
    const aspect = innerWidth / innerHeight
    const field = (2 * Math.atan((2.41 + 0.82 * Math.abs(Math.sin(angle))) / (6.46 * aspect)) * 180) / Math.PI
    run.photo({ side, back, height, target: 0.74, fov: clamp(Math.max(field, 30) / zoom, 13, 112) })
  }
  const move = (angle: number, height = 0, zoom = 1) => {
    const p = orbit.current
    // The Light car sheet covers the rear arc of the car.
    p.angle = light ? clamp(p.angle + angle, -0.52, 0.52) : p.angle + angle
    p.height = clamp(p.height + height, light ? 1.05 : 0.61, light ? 2.6 : 6.4)
    p.zoom = clamp(p.zoom * zoom, 0.77, light ? 1.4 : 1.95)
    draw()
  }
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      if (e.key === 'ArrowLeft') move(-0.12)
      else if (e.key === 'ArrowRight') move(0.12)
      else if (e.key === 'ArrowUp') move(0, 0.29)
      else if (e.key === 'ArrowDown') move(0, -0.29)
      else if (e.key === '+' || e.key === '=') move(0, 0, 1.1)
      else if (e.key === '-') move(0, 0, 1 / 1.1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('resize', draw)
    canvas.current?.focus()
    draw()
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('resize', draw)
      run.photo()
    }
  }, [run])
  async function save() {
    busy(true)
    try {
      draw()
      const image = await run.capture()
      const url = URL.createObjectURL(image)
      const link = document.createElement('a')
      link.href = url
      link.download = 'Strada-GT-' + run.track.info.id + '.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch {
      notify('Couldn’t save the photo')
    } finally {
      busy(false)
    }
  }
  return (
    <section className="photo" aria-label="Photo mode">
      <div
        className="orbit"
        tabIndex={0}
        ref={canvas}
        role="group"
        aria-label="Drag or use arrow keys to orbit your car. Use plus and minus to zoom."
        onPointerDown={(e) => {
          if (pointer.current) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          const p = pointer.current
          if (p?.id !== e.pointerId) return
          move((p.x - e.clientX) * 0.009, (e.clientY - p.y) * 0.016)
          p.x = e.clientX
          p.y = e.clientY
        }}
        onLostPointerCapture={(e) => {
          if (pointer.current?.id === e.pointerId) pointer.current = null
        }}
        onWheel={(e) => move(0, 0, e.deltaY < 0 ? 1.07 : 1 / 1.07)}
      />
      <div className="photo-top">
        <button className="icon" aria-label="Back to pause menu" onClick={close}>
          <ArrowLeft />
        </button>
        <span>
          <Camera /> Photo mode
        </span>
        <button className="icon" aria-label="Save photo" onClick={save} disabled={saving}>
          <Download />
        </button>
      </div>
      <div className="photo-tools">
        <button className="icon" onClick={() => move(-0.32)} aria-label="Rotate left">
          <RotateCcw />
        </button>
        <button className="icon" onClick={() => move(0.32)} aria-label="Rotate right">
          <RotateCw />
        </button>
        <button className="icon" onClick={() => move(0, 0, 1 / 1.13)} aria-label="Zoom out">
          <ZoomOut />
        </button>
        <button className="icon" onClick={() => move(0, 0, 1.13)} aria-label="Zoom in">
          <ZoomIn />
        </button>
      </div>
    </section>
  )
}
