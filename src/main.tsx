import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { Gamepad2, Share2 } from 'lucide-react'
import { readInviteCode, setInviteCode } from '@chrisawad/multiplayer/invite'
import { loadProfile, read, roomKey, write, type Profile } from './game/profile.ts'
import { television } from './cast/sender.ts'
import { publicCar } from './cast/protocol.ts'
import { makeCar } from './game/drive.ts'
import { Sound } from './game/sound.ts'
import { tilt } from './game/tilt.ts'
import { getTrack, isCircuit } from './game/tracks.ts'
import { expandGame, gameURL, prepareFullscreen, prepareInstall, useUpdate } from './platform.ts'
import { Home, type Panel } from './ui/Home.tsx'
import { Controls, Install, Modal, Records, Settings, Setup } from './ui/Dialogs.tsx'
import { Lobby, Online } from './ui/Online.tsx'
import { Race } from './ui/Race.tsx'
import type { Session, RoomView, JoinRequest } from './online/session.ts'
import './styles.css'
import './panels.css'
import './driving.css'
import './results.css'

function resumable() {
  const t = read(roomKey, true)
  if (
    t &&
    Date.now() - t.saved < 5400000 &&
    typeof t.token === 'string' &&
    typeof t.code === 'string' &&
    isCircuit(t.config?.track)
  )
    return t
  return null
}

function takeInvite() {
  const url = new URL(location.href)
  const code = readInviteCode(url)
  if (!code) return ''
  setInviteCode(url, null)
  history.replaceState(history.state, '', url)
  return code
}

// Clear the private link before the first paint, including the short period
// when the two menu fonts are decoding.
const initialInvite = takeInvite()
void prepareFullscreen()
function App() {
  const [settings, set] = useState(loadProfile)
  const [invite, invitation] = useState(initialInvite)
  const [panel, open] = useState<Panel>(invite ? 'online' : null)
  const [solo, soloRace] = useState(false)
  const [runNumber, restart] = useState(0)
  const [room, updateRoom] = useState<RoomView>()
  const live = useRef<Session | null>(null)
  const intent = useRef(0)
  const askingMotion = useRef(false)
  const [sound] = useState(() => new Sound())
  const [notice, notify] = useState('')
  const update = useUpdate()
  const change = (patch: Partial<Profile>) => set((prev) => ({ ...prev, ...patch }))
  const close = () => {
    open(null)
    invitation('')
  }
  const ticket = resumable()
  useEffect(() => {
    write('driver', settings)
  }, [settings])
  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => notify(''), 2200)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    const check = () => {
      const code = takeInvite()
      if (code && !live.current && !solo) {
        invitation(code)
        open('online')
      }
    }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [solo])
  const racing =
    room?.status === 'connected' &&
    (room.race?.stage === 'loading' || room.race?.stage === 'racing' || room.race?.stage === 'results')
  const active = solo || racing
  const useMotion = settings.tilt && (active || panel === 'settings')
  useEffect(() => {
    if (useMotion) return tilt.watch()
  }, [useMotion])
  useEffect(() => {
    if (active) return
    const race = room?.status === 'connected' ? room.race : null
    const cars = race?.cars.length ? race.cars : [makeCar(0, settings.name, settings.paint)]
    television.show({
      mode: race ? 'Multiplayer' : settings.mode,
      stage: race ? 'grid' : 'home',
      track: race?.track || settings.track,
      units: settings.units,
      laps: race?.laps || (settings.mode === 'Time trial' ? 1 : settings.laps),
      count: -1,
      time: 0,
      cars: cars.map(publicCar),
    })
  }, [active, room, settings])
  useEffect(() => {
    const track = getTrack(room?.race?.track || settings.track)
    document.title = active
      ? track.info.name + ' · Strada GT'
      : room
        ? 'Multiplayer · Strada GT'
        : 'Strada GT'
    let wake: WakeLockSentinel | undefined
    let canceled = false
    const keepOn = async () => {
      if (!active || document.hidden || !navigator.wakeLock || (wake && !wake.released)) return
      try {
        const handle = await navigator.wakeLock.request('screen')
        if (canceled) await handle.release()
        else wake = handle
      } catch {
        /* Power saving and older devices can opt out. */
      }
    }
    void keepOn()
    document.addEventListener('visibilitychange', keepOn)
    return () => {
      canceled = true
      document.removeEventListener('visibilitychange', keepOn)
      void wake?.release().catch(() => {})
    }
  }, [active, !!room, room?.race?.track, settings.track])
  function home() {
    intent.current++
    live.current?.close()
    live.current = null
    sound.dispose()
    updateRoom(undefined)
    soloRace(false)
    close()
  }
  async function prepareDriving() {
    if (askingMotion.current) return false
    sound.start(settings.sound)
    // Request access during the tap, before fullscreen can consume the gesture.
    // Wait for the answer before starting a countdown or joining a room.
    const access = settings.tilt && tilt.needsPermission() ? tilt.enable() : undefined
    expandGame()
    if (access) {
      askingMotion.current = true
      if (!(await access)) change({ tilt: false })
      askingMotion.current = false
    }
    return true
  }
  async function start() {
    if (!(await prepareDriving())) return
    close()
    restart((i) => i + 1)
    soloRace(true)
  }
  async function join(request: JoinRequest) {
    if (!(await prepareDriving())) return
    close()
    const requestId = ++intent.current
    updateRoom({
      status: 'connecting',
      message: 'Connecting…',
      code: '',
      seat: 0,
      live: [],
      public: false,
      race: null,
    })
    try {
      const { Session } = await import('./online/session.ts')
      if (intent.current !== requestId) return
      live.current = new Session(
        request,
        request.type === 'resume' && ticket ? ticket.config : { track: settings.track, laps: settings.laps },
        updateRoom,
      )
    } catch {
      if (intent.current === requestId)
        updateRoom(
          (r) =>
            r && { ...r, status: 'error', message: 'Couldn’t open multiplayer. Reconnect and try again.' },
        )
    }
  }
  const actual: Profile =
    racing && room.race
      ? {
          ...settings,
          track: room.race.track,
          laps: room.race.laps,
          mode: 'Race',
          assist: room.race.drivers[room.seat].assist,
        }
      : settings
  return (
    <div className="app">
      {active ? (
        <Race
          key={solo ? 'solo' + runNumber : 'online' + room?.race?.heat}
          audio={sound}
          settings={actual}
          change={change}
          restart={start}
          home={home}
          session={live.current || undefined}
          notify={notify}
        />
      ) : room ? (
        <Lobby session={live.current} settings={settings} leave={home} room={room} />
      ) : (
        <Home settings={settings} change={change} start={start} open={open} update={update} notify={notify} />
      )}
      {panel === 'setup' && <Setup settings={settings} change={change} close={close} />}
      {panel === 'settings' && (
        <Settings
          settings={settings}
          change={change}
          close={close}
          install={() => open('install')}
          controls={() => open('controls')}
        />
      )}
      {panel === 'install' && <Install close={close} />}
      {panel === 'controls' && (
        <Modal title="Controls" icon={<Gamepad2 />} close={() => open('settings')}>
          <Controls p={settings} />
        </Modal>
      )}
      {panel === 'records' && <Records settings={settings} close={close} />}
      {panel === 'share' && (
        <Modal title="Share Strada GT" icon={<Share2 />} close={close}>
          <p>Copy the game link to share it.</p>
          <input readOnly value={gameURL()} onFocus={(e) => e.target.select()} aria-label="Game link" />
        </Modal>
      )}
      {panel === 'online' && (
        <Online
          settings={settings}
          change={change}
          join={join}
          close={close}
          invite={invite}
          resume={
            ticket ? () => void join({ type: 'resume', token: ticket.token, code: ticket.code }) : undefined
          }
        />
      )}
      <div role="status" className="toast">
        {notice}
      </div>
    </div>
  )
}
// Both faces are embedded in the game stylesheet. Decode them before
// measuring the first menu, so fallback glyph widths never move the grid.
void Promise.allSettled([
  prepareInstall(),
  document.fonts?.load('italic 800 24px Barlow'),
  document.fonts?.load('600 16px Inter'),
]).then(() => createRoot(document.getElementById('root')!).render(<App />))
