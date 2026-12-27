import Peer from 'peerjs'
import { screenOptions, screenId, isScreenCode } from './pair.ts'
import { Television } from './television.ts'
import { readGraphics, type TVGraphics } from './performance.ts'
import './tv.css'
import './browser.css'

const screen = new Television(document.querySelector<HTMLElement>('#screen')!)
const form = document.querySelector('form')!
const panel = document.querySelector<HTMLElement>('#pair')!
const input = document.querySelector<HTMLInputElement>('#code')!
const submit = form.querySelector('button')!
const note = document.querySelector<HTMLElement>('#note')!
const end = document.querySelector<HTMLButtonElement>('#end')!
const full = document.querySelector<HTMLButtonElement>('#full')!
const nav = document.querySelector('nav')!
let viewer: Peer | undefined
let timeout = 0
let hide = 0
function reveal() {
  nav.classList.remove('idle')
  clearTimeout(hide)
  if (panel.hidden) hide = window.setTimeout(() => nav.classList.add('idle'), 3500)
}
function clear(message = '') {
  const old = viewer
  viewer = undefined
  old?.destroy()
  clearTimeout(timeout)
  panel.hidden = submit.disabled = input.disabled = false
  end.hidden = true
  note.textContent = message
  screen.clear()
  reveal()
  input.focus()
  input.select()
}
function connect() {
  const code = input.value.trim().toUpperCase()
  if (!isScreenCode(code)) {
    clear('Enter the six characters shown under Cast on your phone.')
    return
  }
  submit.disabled = input.disabled = true
  end.hidden = false
  note.textContent = 'Connecting…'
  const peer = (viewer = new Peer(screenOptions))
  const fail = () => {
    if (viewer === peer) clear('TV disconnected. Check Wi-Fi and pair again using a new code.')
  }
  timeout = window.setTimeout(fail, 18000)
  peer.on('error', fail)
  peer.on('open', () => {
    if (viewer !== peer) return
    const link = peer.connect(screenId(code), {
      reliable: true,
      serialization: 'json',
      label: 'screen',
      metadata: { raceState: true },
    })
    link.on('open', () => peer.disconnect())
    link.on('error', fail)
    link.on('close', fail)
    let nextReport = 0
    let graphics: TVGraphics = 'Auto'
    let lastStage: string | undefined
    link.on('data', (message) => {
      if (viewer !== peer) return
      if (
        message &&
        typeof message === 'object' &&
        'type' in message &&
        message.type === 'tvGraphics' &&
        'graphics' in message
      ) {
        graphics = readGraphics(message.graphics)
        nextReport = 0
        return
      }
      let snapshot = message
      let tanks: unknown
      let mode = graphics
      if (message && typeof message === 'object' && 'type' in message && message.type === 'raceState') {
        if (!('snapshot' in message)) return
        snapshot = message.snapshot
        mode = readGraphics('graphics' in message ? message.graphics : undefined)
        tanks = 'tanks' in message ? message.tanks : undefined
      }
      const frame = screen.receive(snapshot, mode, tanks)
      if (!frame) return
      if (mode !== graphics) nextReport = 0
      graphics = mode
      if (!panel.hidden) {
        panel.hidden = true
        input.value = ''
        reveal()
      }
      clearTimeout(timeout)
      timeout = window.setTimeout(fail, 30000)
      const now = performance.now()
      if (
        (now >= nextReport || frame.stage !== lastStage) &&
        link.open &&
        link.dataChannel.bufferedAmount < 4096
      ) {
        nextReport = now + 4000
        lastStage = frame.stage
        try {
          // JSON omits undefined properties. Explicitly clear race stats on the grid.
          link.send({ type: 'displayStatus', display: screen.stats() ?? null })
        } catch {
          // The optional status exchange must never interrupt a race.
        }
      }
    })
  })
}
form.onsubmit = (e) => {
  e.preventDefault()
  if (!viewer) connect()
}
end.onclick = () => clear()
full.hidden = !document.fullscreenEnabled
full.onclick = () => {
  const p = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen()
  void p.catch(() => {
    full.hidden = true
  })
}
document.addEventListener('fullscreenchange', () => {
  full.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'
  full.blur()
  reveal()
})
window.addEventListener('pointermove', reveal)
window.addEventListener('pointerdown', reveal)
window.addEventListener('keydown', reveal)
window.addEventListener('pagehide', () => clear())
const code = new URLSearchParams(location.hash.slice(1)).get('screen')
if (code) {
  history.replaceState(null, '', location.pathname)
  input.value = code
  connect()
}
