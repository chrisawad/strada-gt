import { namespace, type Frame } from './protocol.ts'
import type { TVStats } from './performance.ts'

export type Delivery = 'checking' | 'received' | 'legacy' | 'waiting'
export type CastPacket =
  | { type: 'raceState'; snapshot: Frame }
  | { type: 'getDisplayStatus'; requestId: number }
  | { type: 'part'; start: true; end: true; data: string }
type Reply = (channel: string, data: unknown) => void
type Session = {
  getSessionId(): string
  addMessageListener(channel: string, listener: Reply): void
  removeMessageListener(channel: string, listener: Reply): void
}
type Sender = {
  sessionId(): string | undefined
  send(packet: CastPacket): void
  sendNow(packet: CastPacket): Promise<void>
}

// A successful Cast send confirms the route, not whether the TV accepted
// the picture. Check the oldest outstanding revision, not the newest one:
// a moving race can advance several frames before the reply gets back.
export function castDelivery(sender: Sender, notify: (delivery: Delivery, stats?: TVStats) => void) {
  let session: Session | undefined
  let latest: Frame | undefined
  let target = 0
  let requestId = 1_000_000
  let missed = 0
  let timer = 0
  let legacy = false

  function packet(snapshot: Frame): CastPacket {
    // A TV already open during deployment understands the shared library's
    // multipart format. A single complete part protects even small frames
    // from metadata added to the outer Cast message by the route.
    return legacy
      ? { type: 'part', start: true, end: true, data: JSON.stringify(snapshot) }
      : { type: 'raceState', snapshot }
  }
  function schedule(ms: number) {
    clearTimeout(timer)
    timer = window.setTimeout(check, ms)
  }
  function check() {
    if (!session || !latest || legacy) return
    if (document.hidden || !target) return schedule(1500)
    if (missed) {
      // Bypass a stuck snapshot queue. Stale copies are ignored by the TV.
      void sender.sendNow(packet(latest))
      if (missed >= 3) notify('waiting')
    }
    missed++
    schedule(missed > 3 ? 4000 : 1200)
    void sender.sendNow({ type: 'getDisplayStatus', requestId: ++requestId })
  }
  const reply: Reply = (channel, data) => {
    if (channel !== namespace || !session || !latest || !target || !missed || legacy) return
    try {
      const value = typeof data === 'string' ? JSON.parse(data) : data
      if (value?.type !== 'displayStatus' || value.requestId !== requestId) return
      if (!('stradaGT' in value)) {
        legacy = true
        clearTimeout(timer)
        sender.send(packet(latest))
        notify('legacy')
        return
      }
      if (!Number.isSafeInteger(value.stradaGT) || value.stradaGT < target) return
      missed = target = 0
      const stats = value.display
      const measured =
        stats &&
        [stats.fps, stats.updates].every((n) => Number.isInteger(n) && n >= 0 && n <= 240) &&
        (stats.view === '3D' || stats.view === 'Light')
      notify('received', measured ? { fps: stats.fps, updates: stats.updates, view: stats.view } : undefined)
      schedule(4000)
    } catch {
      // Ignore unrelated messages on the Cast session.
    }
  }
  function attach() {
    clearTimeout(timer)
    try {
      session?.removeMessageListener(namespace, reply)
    } catch {
      // The previous route may already be closed.
    }
    session = latest = undefined
    timer = missed = target = 0
    legacy = false
    const id = sender.sessionId()
    if (!id) return
    try {
      const sdk = window as Window & {
        cast?: { framework: { CastContext: { getInstance(): { getCurrentSession(): Session | null } } } }
      }
      const active = sdk.cast?.framework.CastContext.getInstance().getCurrentSession()
      if (active?.getSessionId() === id) {
        active.addMessageListener(namespace, reply)
        session = active
      }
    } catch {
      // The shared transport still works without a second listener.
    }
    legacy = !session
    notify(legacy ? 'legacy' : 'checking')
  }
  function send(frame: Frame) {
    const paused = frame.stage === 'paused' && latest?.stage !== 'paused'
    latest = frame
    sender.send(packet(frame))
    if (legacy || !session) return
    if (!target) target = frame.revision
    if (!timer || (paused && !missed)) schedule(350)
  }
  return { attach, send }
}
