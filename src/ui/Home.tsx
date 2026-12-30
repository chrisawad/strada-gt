import { useEffect, useState } from 'react'
import {
  Check,
  CloudRain,
  Snowflake,
  MoonStar,
  Download,
  Flag,
  Gauge,
  Maximize,
  Minimize,
  Route,
  Settings,
  Share2,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Timer,
  RefreshCw,
} from 'lucide-react'
import { circuits, getTrack, type CircuitId } from '../game/tracks.ts'
import { CastButton } from './Cast.tsx'
import { expandGame, gameURL, sendLink, useFullscreen, useInstall } from '../platform.ts'
import { Modal, type Preferences } from './Dialogs.tsx'
import { FastForward, Logo } from './Logo.tsx'

export type Panel = 'setup' | 'settings' | 'online' | 'records' | 'install' | 'controls' | 'share' | null
export function Cover({ id }: { id: CircuitId }) {
  const url = import.meta.env.BASE_URL + 'art/cover' + (id === 'riviera' ? '' : '-' + id) + '.webp'
  return (
    <div className="cover" aria-hidden="true">
      <picture key={id}>
        <source
          media="(max-aspect-ratio: 0.88)"
          srcSet={import.meta.env.BASE_URL + 'art/phone-' + id + '.webp'}
        />
        <img src={url} alt="" fetchPriority="high" width={1672} height={941} />
      </picture>
    </div>
  )
}

export function Country({ country }: { country: string }) {
  return (
    <span aria-hidden="true" className={'flag ' + country}>
      <i />
    </span>
  )
}
export function FullscreenButton() {
  const { full, supported, toggle } = useFullscreen()
  const [help, showHelp] = useState(false)
  const close = () => showHelp(false)
  return (
    <>
      <button
        type="button"
        className="icon expand"
        aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
        onClick={() => {
          if (!supported) showHelp(true)
          else void toggle().catch(() => showHelp(true))
        }}
      >
        {full ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
        <span>{full ? 'Exit' : 'Fullscreen'}</span>
      </button>
      {help && (
        <Modal title="Fullscreen" icon={<Maximize aria-hidden="true" />} close={close}>
          <p>
            {supported
              ? 'Your browser blocked fullscreen. Try again or use its fullscreen menu.'
              : 'This browser can’t switch to fullscreen here. Open Strada GT from its installed app icon for the largest view.'}
          </p>
          {!supported && <p>On iPhone or iPad, use Share → Add to Home Screen in Safari.</p>}
          <button className="primary" onClick={close}>
            Got it
          </button>
        </Modal>
      )}
    </>
  )
}
export function Home({
  settings: p,
  change,
  start,
  open,
  update,
  notify,
}: Preferences & {
  start: () => void
  open: (s: Panel) => void
  update?: () => Promise<void>
  notify: (text: string) => void
}) {
  const install = useInstall()
  const [switching, setSwitching] = useState(false)
  const track = getTrack(p.track)
  const c = track.info
  const Weather = {
    riviera: Sunset,
    alpine: Sunrise,
    canyon: Sun,
    hakone: CloudRain,
    harbor: MoonStar,
    lapland: Snowflake,
  }[c.id]
  const time = p.mode === 'Time trial'
  const distance = (track.length * (p.units === 'mph' ? 0.000621371 : 0.001)).toFixed(2)
  function pick(id: CircuitId) {
    if (c.id === id) return
    setSwitching(true)
    change({ track: id })
  }
  useEffect(() => {
    if (!switching) return
    const t = setTimeout(() => setSwitching(false), 350)
    return () => clearTimeout(t)
  }, [switching, c.id])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || event.metaKey || event.altKey || event.ctrlKey) return
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        expandGame()
        const i = circuits.indexOf(c)
        const offset = event.key === 'ArrowRight' ? 1 : -1
        const id = circuits[(i + offset + circuits.length) % circuits.length].id
        pick(id)
        if (document.activeElement?.classList.contains('course'))
          document.getElementById('track-' + id)?.focus()
      } else if (event.key === 'Enter' && document.activeElement === document.body && !event.repeat) start()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div
      className="home"
      onClick={(event) => {
        // Keep the browser's user activation available for Install, Share and Cast.
        if (!(event.target as Element).closest('.menu-tools')) expandGame()
      }}
    >
      <Cover id={p.track} />
      <header className="top-bar">
        <h1>
          <Logo />
        </h1>
        <nav className="menu-tools" aria-label="Game">
          {install.showInstall && (
            <button
              type="button"
              className="icon install-now"
              aria-label="Install Strada GT"
              onClick={async () => {
                if (!(await install.request())) open('install')
              }}
            >
              <Download />
              Install
            </button>
          )}
          <button
            className="icon share"
            onClick={async () => {
              const result = await sendLink(gameURL())
              if (result === gameURL()) open('share')
              else if (result) notify(result)
            }}
          >
            <Share2 />
            Share
          </button>
          <div className="menu-icons">
            {update && (
              <button className="icon update" aria-label="Update Strada GT" onClick={() => void update()}>
                <RefreshCw />
              </button>
            )}
            <CastButton compact />
            <button
              className="icon records-tool"
              aria-label="Personal records"
              onClick={() => open('records')}
            >
              <Trophy />
            </button>
            <button
              className="icon audio-tool"
              aria-label={p.sound ? 'Mute sound' : 'Enable sound'}
              onClick={() => {
                change({ sound: !p.sound })
                notify(p.sound ? 'Sound off' : 'Sound on')
              }}
            >
              {p.sound ? <Volume2 /> : <VolumeX />}
            </button>
            <FullscreenButton />
            <button className="icon" aria-label="Settings" onClick={() => open('settings')}>
              <Settings />
            </button>
          </div>
        </nav>
      </header>
      <main className="selection">
        <div
          className={'track-copy' + (switching ? ' swap' : '')}
          key={c.id}
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="country-row">
            <Country country={c.country} />
            {c.location}
            <i />
            <Weather />
            {c.weather}
          </div>
          <h2>{c.name}</h2>
          <div className="track-stats">
            <span>
              <Route />
              {distance} {p.units === 'mph' ? 'mi' : 'km'}
            </span>
            <i />
            <span>
              <Flag />
              {time ? '1 lap' : p.laps + (p.laps === 1 ? ' lap' : ' laps')}
            </span>
            <i />
            <span>
              {time ? <Timer /> : <Gauge />}
              {time ? 'Time trial' : p.difficulty}
            </span>
            <button className="tune" onClick={() => open('setup')} aria-label="Race setup">
              <SlidersHorizontal />
              <span>Race setup</span>
            </button>
          </div>
        </div>
        <div className="launch">
          <div className="courses" role="group" aria-label="Select circuit">
            {circuits.map((course, i) => (
              <button
                id={'track-' + course.id}
                key={course.id}
                className="course"
                aria-label={'0' + (i + 1) + ' ' + course.name}
                aria-pressed={p.track === course.id}
                onClick={() => pick(course.id)}
              >
                <span className="card-art">
                  <img
                    width={640}
                    height={262}
                    src={import.meta.env.BASE_URL + 'art/' + course.id + '-card.webp'}
                    alt=""
                  />
                </span>
                <span className="number" aria-hidden="true">
                  0{i + 1}
                </span>
                {p.track === course.id && (
                  <span className="selected">
                    <Check size={16} strokeWidth={3.5} />
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="start-actions">
            <button className="race-button multiplayer" onClick={() => open('online')}>
              <Users />
              <span>Multiplayer</span>
            </button>
            <button className="race-button go" onClick={start}>
              <span>{time ? 'Start trial' : 'Start race'}</span>
              <FastForward />
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
