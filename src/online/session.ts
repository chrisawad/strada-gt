import { createGroupMultiplayer, type GroupJoin, type GroupResponse } from '@chrisawad/multiplayer/group'
import { read, roomKey, write } from '../game/profile.ts'
import { hornBit, hz, type Car } from '../game/drive.ts'
import { clamp, delta } from '../game/math.ts'
import {
  applyPacket,
  raceRules,
  maxTime,
  type Pedals,
  type RaceState,
  type RaceSettings,
  type RaceProtocol,
  type RaceAction,
} from './rules.ts'

type Join = GroupJoin<RaceProtocol>
export type JoinRequest = Extract<Join, { type: 'create' | 'join' | 'joinPublic' | 'resume' }>
type Ticket = { code: string; token: string; saved: number; config: RaceSettings }
export type RoomView = {
  status: 'connecting' | 'connected' | 'retry' | 'error'
  message: string
  code: string
  seat: number
  public: boolean
  live: boolean[]
  race: RaceState | null
}
type Link = ReturnType<ReturnType<typeof createGroupMultiplayer<RaceProtocol>>>
export function ticket(): Ticket | null {
  const r = read(roomKey, true)
  return r &&
    typeof r.token === 'string' &&
    /^[A-Z2-9]{5}$/.test(r.code) &&
    Date.now() - r.saved < 90 * 60 * 1000 &&
    r.config
    ? r
    : null
}
export class Session {
  private link?: Link
  private offset = 0
  private syncTime = 0
  private retryTimer = 0
  private attempts = 0
  private local: RaceState | null = null
  private lastSave = 0
  private honking: number[] = []
  private request: JoinRequest
  private config: RaceSettings
  private open: ReturnType<typeof createGroupMultiplayer<RaceProtocol>>
  private ended = false
  private changed: (view: RoomView) => void
  view: RoomView = {
    status: 'connecting',
    message: 'Connecting…',
    code: '',
    seat: 0,
    live: [],
    public: false,
    race: null,
  }
  constructor(request: JoinRequest, config: RaceSettings, onChange: (view: RoomView) => void) {
    this.request = request
    this.config = config
    this.changed = onChange
    const rules = raceRules(config, {
      load: (key) => read(key, true),
      save: (key, value) => {
        write(key, value, true)
      },
    })
    rules.relayUrl = import.meta.env.VITE_TURN_WORKER_URL
    if (import.meta.env.VITE_PEER_HOST)
      rules.peerOptions = {
        host: import.meta.env.VITE_PEER_HOST,
        port: Number(import.meta.env.VITE_PEER_PORT || 443),
        secure: import.meta.env.VITE_PEER_SECURE !== 'false',
        path: '/',
      }
    this.open = createGroupMultiplayer<RaceProtocol>(rules)
    this.connect(request)
    document.addEventListener('visibilitychange', this.visibility)
    window.addEventListener('pagehide', this.save)
    window.addEventListener('pageshow', this.visibility)
  }
  private update(patch: Partial<RoomView>) {
    if (this.ended) return
    this.view = { ...this.view, ...patch }
    this.changed(this.view)
  }
  private save = () => {
    this.link?.save()
  }
  private visibility = () => {
    if (!document.hidden && this.view.status === 'connected') this.link?.refresh()
  }
  private connect(request: JoinRequest) {
    this.link?.close()
    this.update({
      status: 'connecting',
      message:
        request.type === 'resume'
          ? 'Reconnecting…'
          : request.type === 'joinPublic'
            ? 'Finding a race…'
            : 'Connecting…',
    })
    this.link = this.open(request, this.receive, this.lost, () => {
      this.update({ message: 'Trying a backup connection…' })
    })
  }
  private receive = (event: GroupResponse<RaceProtocol>) => {
    if (this.ended) return
    switch (event.type) {
      case 'error':
        this.update({ status: 'error', message: event.message })
        if (event.fatal && this.view.code === ticket()?.code) write(roomKey, null, true)
        break
      case 'welcome':
        if (typeof event.role !== 'number') return
        this.attempts = 0
        this.syncTime = 0
        write(roomKey, { code: event.code, token: event.token, saved: Date.now(), config: this.config }, true)
        this.update({ code: event.code, seat: event.role, public: !!event.public })
        break
      case 'presence':
        this.update({ live: event.players })
        break
      case 'state': {
        const offset = event.now - Date.now()
        if (!this.syncTime || this.local?.stage !== 'racing')
          this.offset = this.syncTime ? Math.max(this.offset, offset) : offset
        this.syncTime = Date.now()
        if (
          this.local?.heat !== event.race.heat ||
          this.local.cars.length !== event.race.cars.length ||
          this.local.stage !== event.race.stage
        ) {
          this.honking = []
        }
        const seat = event.seat ?? this.view.seat
        this.local = event.race
        this.update({ status: 'connected', message: '', race: this.local, seat })
        break
      }
      case 'pedals':
        if (this.local && applyPacket(this.local, event.seat, event)) {
          // Ordered room events, unlike the fast stream, do not schedule
          // a save. Keep a recent recovery point on the host.
          if (this.view.seat === 0 && performance.now() - this.lastSave >= 500) {
            this.lastSave = performance.now()
            this.save()
          }
          if (
            !document.hidden &&
            event.inputs.some((n) => n & hornBit) &&
            Math.abs(this.elapsed() * hz - this.local.cars[event.seat].ticks) < hz
          )
            this.honking[event.seat] = performance.now() + 160
        }
        break
    }
  }
  private lost = (reason?: string) => {
    if (this.ended) return
    const t = ticket()
    if (!reason && t && this.attempts++ < 4) {
      this.update({ status: 'connecting', message: 'Reconnecting…' })
      window.clearTimeout(this.retryTimer)
      this.retryTimer = window.setTimeout(() => this.retry(), 1100 + 600 * this.attempts)
    } else
      this.update({
        status: 'retry',
        message: reason || 'Connection lost. Check your network and reconnect.',
      })
  }
  retry() {
    if (this.ended) return
    const t = ticket()
    if (t && t.code === this.view.code) this.connect({ type: 'resume', code: t.code, token: t.token })
    else this.connect(this.request)
  }
  command(command: RaceAction['command']) {
    if (this.local) this.link?.send({ type: 'action', action: { command, heat: this.local.heat } })
  }
  now() {
    return Date.now() + this.offset
  }
  elapsed() {
    return this.local ? Math.min(maxTime, this.now() - this.local.startAt) / 1000 : 0
  }
  transmit(packet: Pedals) {
    if (this.view.status === 'connected' && this.local?.stage === 'racing')
      this.link?.send({ type: 'action', action: packet })
  }
  hornVolume(listener: Car, length: number) {
    const race = this.local
    if (race?.stage !== 'racing') return 0
    let volume = 0
    const now = performance.now()
    for (let i = 0; i < this.honking.length; i++) {
      const car = race.cars[i]
      if (!car || car.finish || i === this.view.seat || !(this.honking[i] > now)) continue
      const distance = Math.hypot(delta(car.s - listener.s, length), car.x - listener.x)
      volume = Math.max(volume, 0.72 * clamp(1 - distance / 85) ** 1.6)
    }
    return volume
  }
  close(leave = true) {
    if (this.ended) return
    this.ended = true
    document.removeEventListener('visibilitychange', this.visibility)
    window.removeEventListener('pagehide', this.save)
    window.removeEventListener('pageshow', this.visibility)
    window.clearTimeout(this.retryTimer)
    if (leave) {
      this.link?.send({ type: 'leave' })
      if (this.view.code === ticket()?.code || this.request.type === 'resume') write(roomKey, null, true)
    }
    this.link?.close()
  }
}
