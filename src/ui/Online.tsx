import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Earth,
  KeyRound,
  Link2,
  LogOut,
  Plus,
  Share2,
  Users,
  WifiOff,
} from 'lucide-react'
import { drawInviteQR, inviteURL, isRoomCode, shareInvite } from '@chrisawad/multiplayer/invite'
import { getTrack } from '../game/tracks.ts'
import { paints, rankCars } from '../game/drive.ts'
import { formatClock } from '../game/math.ts'
import { validName, type Profile } from '../game/profile.ts'
import type { JoinRequest, RoomView, Session } from '../online/session.ts'
import { Choice, DriverName, Modal, Paints, type Preferences } from './Dialogs.tsx'
import { CastButton } from './Cast.tsx'
import { Cover, Country } from './Home.tsx'
import { FastForward, Logo } from './Logo.tsx'

export function Online({
  settings,
  change,
  join,
  close,
  invite,
  resume,
}: Preferences & {
  join: (step: JoinRequest) => void
  close: () => void
  invite: string
  resume?: () => void
}) {
  const [step, setStep] = useState<'choose' | 'join' | 'create' | 'public'>(invite ? 'join' : 'choose')
  const [code, setCode] = useState(invite)
  const live = useOnline()
  const track = getTrack(settings.track).info
  const valid = isRoomCode(code)
  const send = () => {
    const driver = { name: settings.name, paint: settings.paint, assist: settings.assist }
    if (!validName(driver.name)) return
    if (step === 'join') {
      if (valid) join({ type: 'join', ...driver, code, invited: true })
    } else
      join({
        type: step === 'public' ? 'joinPublic' : 'create',
        ...driver,
        track: settings.track,
        laps: settings.laps,
      })
  }
  return (
    <Modal
      title={
        step === 'choose'
          ? 'Multiplayer'
          : step === 'join'
            ? 'Join a friend'
            : step === 'create'
              ? 'Host a race'
              : 'Public match'
      }
      icon={<Users />}
      close={close}
    >
      {!live && (
        <p className="hint warning">
          <WifiOff /> Connect to the internet to race online.
        </p>
      )}
      {step === 'choose' ? (
        <>
          <p className="hint">
            Race together in real time. In online races, cars can pass through each other.
          </p>
          {resume && (
            <button className="primary flat" disabled={!live} onClick={resume}>
              Return to room <ArrowRight />
            </button>
          )}
          <div className="choices">
            <button className="choice-row" disabled={!live} onClick={() => setStep('create')}>
              <Plus />
              <span>
                Host a race<small>Invite up to five friends.</small>
              </span>
              <ArrowRight />
            </button>
            <button className="choice-row" disabled={!live} onClick={() => setStep('join')}>
              <KeyRound />
              <span>
                Join a friend<small>Enter a private room code.</small>
              </span>
              <ArrowRight />
            </button>
            <button className="choice-row" disabled={!live} onClick={() => setStep('public')}>
              <Earth />
              <span>
                Public match<small>Find one rival on this circuit.</small>
              </span>
              <ArrowRight />
            </button>
          </div>
        </>
      ) : (
        <>
          {step === 'join' ? (
            <div className="driver-field">
              <label htmlFor="code">Room code</label>
              <input
                id="code"
                value={code}
                spellCheck={false}
                autoComplete="off"
                maxLength={5}
                placeholder="ABCDE"
                onChange={(e) => setCode(e.currentTarget.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && live) send()
                }}
              />
            </div>
          ) : (
            <>
              <p className="info-line">
                <Country country={track.country} />
                {track.name}
              </p>
              <Choice
                title="Laps"
                items={[1, 2, 3]}
                value={settings.laps}
                onChange={(laps) => change({ laps })}
              />
            </>
          )}
          <DriverName settings={settings} change={change} />
          <Paints settings={settings} change={change} />
          <p className="hint">
            {step === 'public'
              ? 'Your nickname and car color are visible to your opponent. Players connect directly when possible.'
              : 'Use a nickname. Other drivers in this room will see it.'}
          </p>
          <div className="tools">
            <button className="secondary" onClick={() => setStep('choose')}>
              Back
            </button>
            <button className="primary flat" disabled={!live || (step === 'join' && !valid)} onClick={send}>
              {step === 'join' ? 'Join race' : step === 'public' ? 'Find race' : 'Create room'}
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function useOnline() {
  const [online, set] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => set(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}
function Invite({ code }: { code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [copied, setCopied] = useState('')
  const [manual, show] = useState(false)
  const url = inviteURL(code, location.href, 'fragment')
  useEffect(() => {
    if (canvas.current) void drawInviteQR(canvas.current, url, 208, 2).catch(() => show(true))
  }, [url])
  useEffect(() => {
    if (copied) {
      const id = setTimeout(() => setCopied(''), 2300)
      return () => clearTimeout(id)
    }
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('Copied')
    } catch {
      show(true)
    }
  }
  return (
    <div className="invite">
      <div className="invite-main">
        <div>
          <span className="eyebrow">Room code</span>
          <strong data-room-code={code}>{code}</strong>
        </div>
        <canvas width={208} height={208} aria-label="Scan to join this race" role="img" ref={canvas} />
      </div>
      <div className="tools">
        <button className="secondary" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied || 'Copy link'}
        </button>
        <button
          className="secondary"
          onClick={async () => {
            if (!(await shareInvite({ url, title: 'Strada GT', text: 'Join my race in Strada GT.' })))
              await copy()
          }}
        >
          <Share2 />
          Share invite
        </button>
      </div>
      {manual && <input aria-label="Room link" value={url} readOnly onFocus={(e) => e.target.select()} />}
    </div>
  )
}

export function Lobby({
  room,
  settings,
  session,
  leave,
}: {
  room: RoomView
  settings: Profile
  session: Session | null
  leave: () => void
}) {
  const r = room.race
  const track = getTrack(r?.track || settings.track).info
  const laps = r?.laps || settings.laps
  const host = room.seat === 0
  const closed = room.message.includes('left the game')
  const active = room.status === 'connected'
  const hasGroup = !!r && r.drivers.length > 1
  const canStart = hasGroup && r.drivers.every((_, i) => room.live[i])
  const finished = r?.stage === 'results'
  const word = finished ? 'Race results' : room.public ? 'Public match' : 'Private race'
  const seats = hasGroup ? r.drivers : [settings]
  const drivers = seats.map((driver, i) => ({ driver, i, car: r?.cars[i] }))
  if (finished) drivers.sort((a, b) => rankCars(a.car!, b.car!))
  return (
    <main className="session-screen">
      <Cover id={track.id} />
      <div className="top-bar">
        <Logo />
        <div className="room-menu">
          <CastButton compact />
          <button className="secondary" onClick={leave}>
            <LogOut /> Leave
          </button>
        </div>
      </div>
      <div className="lobby">
        {!active ? (
          <div className="lobby-problem">
            {room.status === 'connecting' ? <div className="spinner" /> : closed ? <Users /> : <WifiOff />}
            <h1>
              {room.status === 'connecting' ? 'Multiplayer' : closed ? 'Room closed' : 'Race unavailable'}
            </h1>
            <p role="status">{room.message}</p>
            <div className="tools">
              <button className="secondary" onClick={leave}>
                Back to menu
              </button>
              {room.status === 'retry' && (
                <button className="primary" onClick={() => session?.retry()}>
                  Reconnect
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="lobby-heading">
              <h1>{word}</h1>
              <p className="info-line">
                <Country country={track.country} />
                {track.name} · {laps} {laps === 1 ? 'lap' : 'laps'}
              </p>
            </div>
            <div className={'lobby-columns' + (finished || room.public ? ' no-invite' : '')}>
              {!finished && !room.public && <Invite code={room.code} />}
              <div className="roster">
                {!finished && (
                  <h2>
                    Drivers{' '}
                    <span>
                      {seats.length} / {room.public ? 2 : 6}
                    </span>
                  </h2>
                )}
                <ol>
                  {drivers.map(({ driver, i, car }, index) => (
                    <li key={i} className={i === room.seat ? 'self' : ''}>
                      {finished && <b>{index + 1}</b>}
                      <i style={{ background: paints[driver.paint] }} />
                      {driver.name}
                      {i === room.seat && <small>You</small>}
                      <span>
                        {finished
                          ? car?.finish
                            ? formatClock(car.finish)
                            : 'DNF'
                          : !room.live[i]
                            ? 'Away'
                            : i === 0
                              ? 'Host'
                              : 'Ready'}
                      </span>
                    </li>
                  ))}
                </ol>
                {!finished && (
                  <p className="hint" role="status">
                    {!hasGroup
                      ? room.public
                        ? 'Looking for an opponent…'
                        : 'Waiting for friends to join…'
                      : !canStart
                        ? 'Waiting for drivers to reconnect…'
                        : host
                          ? 'Everyone is connected.'
                          : 'Waiting for the host to start.'}
                  </p>
                )}
                {finished && !host && <p className="hint">Waiting for the host to return to the grid.</p>}
                {host &&
                  (finished ? (
                    <button className="primary flat" onClick={() => session?.command('grid')}>
                      <Link2 />
                      Return to grid
                    </button>
                  ) : (
                    <button
                      className="primary flat"
                      disabled={!canStart}
                      onClick={() => session?.command('start')}
                    >
                      Start race <FastForward />
                    </button>
                  ))}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
