import { createCastSender } from '@chrisawad/cast/sender'
import { read, write } from '../game/profile.ts'
import { namespace, type Frame, type Tank, type View } from './protocol.ts'
import { castDelivery, type CastPacket, type Delivery } from './delivery.ts'
import type { BrowserScreen } from './pair.ts'
import type { TVGraphics, TVStats } from './performance.ts'

const appId = import.meta.env.VITE_CAST_APP_ID?.trim()
const sender = appId
  ? createCastSender<CastPacket>({
      appId,
      namespace,
      mergePending(tail, next) {
        if (tail.type !== next.type || tail.type === 'getDisplayStatus') return false
        Object.assign(tail, next)
        return true
      },
    })
  : undefined

type Status = {
  graphics: TVGraphics
  delivery?: Delivery
  stats?: TVStats
  native: 'idle' | 'loading' | 'ready' | 'picker' | 'connected' | 'unavailable'
  error: string
  pairing: boolean
  code: string
  paired: boolean
}
let state: Status = { native: 'idle', error: '', pairing: false, code: '', paired: false, graphics: 'Auto' }
const subscribers = new Set<() => void>()
let paired: BrowserScreen | undefined
let latest: View | undefined
let tanks: Tank[] | undefined
let revision = Date.now() * 100
let keepAlive = 0
let pending: AbortController | undefined
let request = 0
let lastSent = 0
const feed =
  sender &&
  castDelivery(sender, (delivery, stats) => {
    if (state.delivery !== delivery || state.stats !== stats) update({ delivery, stats })
  })

function update(patch: Partial<Status>) {
  state = { ...state, ...patch }
  subscribers.forEach((f) => f())
}
function transmit() {
  if (!latest || !(sender?.isConnected() || state.paired)) return
  lastSent = performance.now()
  const frame: Frame = { ...latest, type: 'raceView', revision: ++revision }
  if (sender?.isConnected()) feed?.send(frame, state.graphics, tanks)
  else paired?.send(frame, state.graphics, tanks)
}
function changed() {
  clearInterval(keepAlive)
  if (sender?.isConnected() || state.paired) {
    transmit()
    keepAlive = window.setInterval(() => {
      if (performance.now() - lastSent > 3500) transmit()
    }, 4000)
  }
}
sender?.subscribe(() => {
  write('cast', sender.sessionId() || null, true)
  feed?.attach()
  update({
    native: sender.isConnected() ? 'connected' : 'ready',
    error: '',
    ...(!sender.isConnected() && !state.paired ? ({ graphics: 'Auto', stats: undefined } as const) : {}),
  })
  changed()
})

export const television = {
  status: () => state,
  connected: () => state.native === 'connected' || state.paired,
  subscribe(fn: () => void) {
    subscribers.add(fn)
    return () => {
      subscribers.delete(fn)
    }
  },
  show(view: View, gauges?: Tank[]) {
    latest = view
    tanks = gauges
    transmit()
  },
  setGraphics(graphics: TVGraphics) {
    if (graphics === state.graphics) return
    update({ graphics })
    transmit()
  },
  sync() {
    if (sender?.isConnected()) void sender.resume()
  },
  async prepare() {
    if (state.native !== 'idle' && state.native !== 'unavailable') return
    update({ native: 'loading' })
    const available = await sender?.load()
    if (!sender?.isConnected()) update({ native: available ? 'ready' : 'unavailable' })
  },
  async connect() {
    if (!sender || state.native !== 'ready' || state.pairing || state.paired) return
    update({ native: 'picker', error: '' })
    const picker = (pending = new AbortController())
    try {
      await sender.connect({ signal: picker.signal })
    } catch (e) {
      if (!picker.signal.aborted)
        update({ native: 'ready', error: e instanceof Error ? e.message : 'Choose the TV again.' })
    } finally {
      if (pending === picker) {
        pending = undefined
        if (!sender.isConnected()) update({ native: 'ready' })
      }
    }
  },
  reset() {
    pending?.abort()
    pending = undefined
    sender?.detach()
    write('cast', null, true)
    update({ native: 'idle', error: '' })
    void television.prepare()
  },
  stop() {
    request++
    pending?.abort()
    pending = undefined
    if (sender?.isConnected()) sender.stop()
    paired?.close()
    paired = undefined
    update({ paired: false, pairing: false, code: '', error: '', stats: undefined, graphics: 'Auto' })
    changed()
  },
  async pair() {
    if (state.pairing || state.paired || state.native === 'picker' || sender?.isConnected()) return
    const turn = ++request
    update({ pairing: true, error: '' })
    function fail(message: string) {
      if (turn !== request) return
      television.stop()
      update({ error: message })
    }
    try {
      const { openScreen } = await import('./pair.ts')
      if (turn !== request) return
      paired = openScreen(
        (code) => {
          if (turn === request) update({ code })
        },
        () => {
          if (turn !== request) return
          update({ pairing: false, paired: true, code: '', error: '', stats: undefined })
          changed()
        },
        fail,
        (stats) => {
          if (turn === request && state.paired) update({ stats })
        },
      )
    } catch {
      fail('Couldn’t start pairing. Reconnect to Wi-Fi and try again.')
    }
  },
}
const saved = read('cast', true)
if (typeof saved === 'string' && saved && sender) void sender.resume(saved)
const resume = () => {
  if (!document.hidden && sender?.isConnected()) void sender.resume()
}
document.addEventListener('visibilitychange', resume)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) resume()
})
window.addEventListener('pagehide', () => {
  if (paired) television.stop()
})
