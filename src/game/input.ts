import { clamp } from './math.ts'
import { neutral, type Controls } from './drive.ts'
import type { Profile } from './profile.ts'
import { tilt } from './tilt.ts'

export type Button = 'left' | 'right' | 'gas' | 'brake' | 'handbrake' | 'horn'
const bindings: Record<string, Button> = {
  ArrowUp: 'gas',
  KeyW: 'gas',
  ArrowDown: 'brake',
  KeyS: 'brake',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'handbrake',
  KeyH: 'horn',
}

export class Input {
  private keys = new Set<string>()
  private pointers = new Map<number, Button>()
  private active = new Set<Button>()
  private fired = new Set<number>()
  private event: (s: 'pause' | 'camera' | 'sound') => void
  private visible = true
  private hornStart = -Infinity
  private hornDown = false
  private marked = ''
  enabled = true
  constructor(event: (s: 'pause' | 'camera' | 'sound') => void) {
    this.event = event
    document.addEventListener('keydown', this.down)
    document.addEventListener('keyup', this.up)
    window.addEventListener('blur', this.clear)
    document.addEventListener('visibilitychange', this.visibility)
  }
  private down = (e: KeyboardEvent) => {
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      return
    if (bindings[e.code]) {
      e.preventDefault()
      this.keys.add(e.code)
      if (!e.repeat && e.code === 'KeyH') this.honk()
    }
    if (e.repeat) return
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault()
      this.event('pause')
    }
    if (e.code === 'KeyC') this.event('camera')
    if (e.code === 'KeyM') this.event('sound')
  }
  private up = (e: KeyboardEvent) => this.keys.delete(e.code)
  private visibility = () => {
    this.visible = !document.hidden
    this.clear()
  }
  clear = () => {
    this.keys.clear()
    this.pointers.clear()
    this.active.clear()
    this.hornStart = -Infinity
    this.hornDown = false
    this.mark()
  }
  press(id: number, button: Button | null) {
    if (!button) this.pointers.delete(id)
    else if (this.enabled && this.visible) {
      if (button === 'horn' && this.pointers.get(id) !== button) this.honk()
      this.pointers.set(id, button)
    }
  }
  private honk() {
    const now = performance.now()
    if (!this.hornDown && now - this.hornStart >= 180) this.hornStart = now
    this.hornDown = true
  }
  private mark() {
    const state = Array.from(this.active).join(' ')
    if (state === this.marked) return
    this.marked = state
    for (const el of document.querySelectorAll<HTMLElement>('[data-pedal]')) {
      const pressed = this.active.has(el.dataset.pedal as Button)
      if (el.classList.contains('held') !== pressed) el.classList.toggle('held', pressed)
    }
  }
  sample(settings: Profile): Controls {
    if (!this.enabled || !this.visible) return neutral()
    this.active.clear()
    for (const key of this.keys) this.active.add(bindings[key])
    for (const button of this.pointers.values()) this.active.add(button)
    const button = (b: Button) => (this.active.has(b) ? 1 : 0)
    let steer = button('right') - button('left')
    let gas = button('gas'),
      brake = button('brake'),
      hand = button('handbrake')
    let gamepad: Gamepad | undefined
    try {
      gamepad = navigator.getGamepads?.().find((p): p is Gamepad => p?.mapping === 'standard')
    } catch {
      /* disabled by browser policy */
    }
    if (gamepad) {
      const axis = gamepad.axes[0] || 0
      const key = (i: number) => gamepad.buttons[i]?.value || 0
      if (!steer)
        steer = Math.abs(axis) > 0.12 ? (Math.sign(axis) * (Math.abs(axis) - 0.12)) / 0.88 : key(15) - key(14)
      gas = Math.max(gas, key(7), key(0))
      brake = Math.max(brake, key(6), key(1))
      hand = Math.max(hand, key(2))
      if (key(4) > 0.5 || key(10) > 0.5) this.active.add('horn')
      for (const k of [3, 9]) {
        if (key(k) > 0.5) {
          if (!this.fired.has(k)) this.event(k === 3 ? 'camera' : 'pause')
          this.fired.add(k)
        } else this.fired.delete(k)
      }
    }
    if (this.active.has('horn')) this.honk()
    else this.hornDown = false
    // Even a tap between rendered frames sounds. A stuck key cannot blare indefinitely.
    const age = performance.now() - this.hornStart
    const horn = age < 155 || (this.hornDown && age < 1500)
    if (horn) this.active.add('horn')
    else this.active.delete('horn')
    if (!steer && !button('left') && !button('right') && settings.tilt)
      steer = tilt.value(settings.sensitivity)
    if (settings.touch) {
      if (steer < -0.12) this.active.add('left')
      if (steer > 0.12) this.active.add('right')
      if (gas) this.active.add('gas')
      if (brake) this.active.add('brake')
      if (hand) this.active.add('handbrake')
    }
    this.mark()
    return {
      steer: clamp(steer, -1, 1),
      throttle: settings.throttle === 'Auto' ? 1 : gas,
      brake,
      handbrake: hand > 0.5,
      horn,
    }
  }
  dispose() {
    this.clear()
    document.removeEventListener('keydown', this.down)
    document.removeEventListener('keyup', this.up)
    window.removeEventListener('blur', this.clear)
    document.removeEventListener('visibilitychange', this.visibility)
  }
}
