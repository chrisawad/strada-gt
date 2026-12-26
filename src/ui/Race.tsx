import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Flag,
  Home,
  Menu,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react'
import { aheadLimit, paints, topGearSpeeds, views } from '../game/drive.ts'
import { clamp, formatClock, ordinal } from '../game/math.ts'
import type { Button } from '../game/input.ts'
import { Run, type Reading } from '../game/run.ts'
import type { Sound } from '../game/sound.ts'
import { getTrack, type Track } from '../game/tracks.ts'
import { bestFor, setupKey, type Profile } from '../game/profile.ts'
import type { Session } from '../online/session.ts'
import { Controls, Modal, type Preferences } from './Dialogs.tsx'
import { Cover } from './Home.tsx'
import { Photo } from './Photo.tsx'

function MiniMap({ track, r }: { track: Track; r: Reading }) {
  const pos = track.point(r.car.s)
  return (
    <svg className="minimap" viewBox="-5 -4 110 80" aria-label={track.info.name + ' circuit map'} role="img">
      <path d={track.path} stroke="#000b" strokeWidth="5.1" fill="none" />
      <path d={track.path} stroke="#ffffffe6" strokeWidth="2.7" fill="none" />
      {r.rivals.map((c, i) => {
        const o = track.point(c.s)
        return (
          <circle
            key={i}
            cx={o.x}
            cy={o.y}
            r="2.6"
            fill={paints[c.paint]}
            stroke="#161620"
            strokeWidth=".8"
          />
        )
      })}
      <g
        transform={
          'translate(' +
          pos.x +
          ' ' +
          pos.y +
          ') rotate(' +
          (track.near(r.car.s).heading * 180) / Math.PI +
          ')'
        }
      >
        <path
          d="M0 -6.5 4.6 4.5 0 2.95 -4.6 4.5Z"
          fill="var(--yellow)"
          stroke="#15161b"
          strokeWidth="1.15"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}
function Dial({ r, p }: { r: Reading; p: Profile }) {
  const speed = Math.round(r.car.speed * (p.units === 'mph' ? 2.236936 : 3.6))
  const rpm = clamp(r.car.rpm / 8500)
  const gear = r.car.speed < 0.25 ? 'N' : r.car.gear
  const active = r.car.speed > topGearSpeeds[r.car.gear] * 0.924
  return (
    <div className={'dial' + (active ? ' redline' : '')}>
      <svg viewBox="0 0 200 148" aria-hidden="true">
        <defs>
          <linearGradient id="rev">
            <stop offset=".65" stopColor="white" />
            <stop offset=".88" stopColor="var(--yellow)" />
            <stop offset="1" stopColor="#ff5639" />
          </linearGradient>
        </defs>
        <path
          d="M22 136A87 87 0 1 1 178 136"
          pathLength="100"
          stroke="#ffffff56"
          strokeWidth="5.5"
          fill="none"
        />
        <path
          d="M22 136A87 87 0 1 1 178 136"
          pathLength="100"
          stroke="url(#rev)"
          strokeWidth="6"
          strokeDasharray={String(rpm * 100) + ' 100'}
          fill="none"
        />
        {Array.from({ length: 41 }, (_, i) => (
          <path
            key={i}
            d={'M100 2v' + (i % 5 === 0 ? '8' : '4')}
            strokeWidth={i % 5 === 0 ? 2 : 1.25}
            stroke={i > 34 ? '#ff5639' : '#fffd'}
            transform={'rotate(' + (i * 5.8 - 116) + ' 100 98)'}
          />
        ))}
      </svg>
      <span className="gear" aria-label={'Gear ' + gear}>
        {gear}
      </span>
      <strong>{speed}</strong>
      <span className="unit">{p.units}</span>
    </div>
  )
}

function Pedals({ run, auto }: { run: Run | null; auto: boolean }) {
  function pedal(button: Button, label: string, icon: React.ReactNode) {
    const press = (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      run?.input.press(e.pointerId, button)
    }
    const release = (e: PointerEvent) => run?.input.press(e.pointerId, null)
    return (
      <button
        type="button"
        aria-label={label}
        data-pedal={button}
        className={'pedal ' + button}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={press}
        onPointerUp={release}
        onLostPointerCapture={release}
        onPointerCancel={release}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('button')?.dataset.pedal
          if (b) run?.input.press(e.pointerId, b as Button)
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') run?.input.press(-1, button)
        }}
        onKeyUp={() => run?.input.press(-1, null)}
        onBlur={() => run?.input.press(-1, null)}
      >
        {icon}
      </button>
    )
  }
  return (
    <div className="pedals">
      <div>
        {pedal('left', 'Steer left', <ChevronLeft />)}
        {pedal('right', 'Steer right', <ChevronRight />)}
      </div>
      <div>
        {pedal('handbrake', 'Drift with handbrake', 'Drift')}
        {pedal('brake', 'Brake', 'Brake')}
        {!auto && pedal('gas', 'Gas to accelerate', 'Gas')}
      </div>
    </div>
  )
}

function Finish({
  r,
  trial,
  restart,
  home,
}: {
  r: Reading
  trial: boolean
  restart: () => void
  home: () => void
}) {
  const won = r.place === 1
  return (
    <Modal title={trial ? 'Time trial complete' : 'Race complete'} close={home} icon={<Flag />}>
      <div className="podium">
        {won ? <Trophy /> : <Flag />}
        <h2>{trial ? formatClock(r.time) : ordinal(r.place) + ' place'}</h2>
        {r.record?.personalBest && r.record.saved && <strong>Personal best</strong>}
      </div>
      <dl className="results">
        {!trial && (
          <div>
            <dt>Race time</dt>
            <dd>{formatClock(r.time)}</dd>
          </div>
        )}
        {r.record?.old && (
          <div>
            <dt>Previous best</dt>
            <dd>{formatClock(r.record.old.time)}</dd>
          </div>
        )}
        {!trial &&
          r.car.laps.map((lap, i) => (
            <div key={i}>
              <dt>Lap {i + 1}</dt>
              <dd>{formatClock(lap - (r.car.laps[i - 1] || 0))}</dd>
            </div>
          ))}
      </dl>
      {trial && r.record?.saved && <p className="hint">Your fastest run sets the pace for the next lap.</p>}
      {r.record && !r.record.saved && <p className="hint">This browser couldn’t save the result.</p>}
      <div className="tools">
        <button className="secondary" onClick={home}>
          <Home /> Menu
        </button>
        <button className="primary" onClick={restart}>
          <RotateCcw />
          Race again
        </button>
      </div>
    </Modal>
  )
}

export function Race({
  settings,
  change,
  session,
  home,
  restart,
  audio,
  notify,
}: Preferences & {
  session?: Session
  home: () => void
  restart: () => void
  audio: Sound
  notify: (s: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const ref = useRef<Run | null>(null)
  const [r, report] = useState<Reading>()
  const [menu, showMenu] = useState(false)
  const [help, showHelp] = useState(false)
  const [photo, shoot] = useState(false)
  const [best] = useState(() => bestFor(setupKey(settings)))
  const track = getTrack(settings.track)
  const trial = settings.mode === 'Time trial' && !session
  const laps = trial ? 1 : settings.laps
  const muted = !settings.sound
  const sound = () => {
    change({ sound: muted })
    if (muted) audio.start(true)
    else audio.quiet()
  }
  const camera = () => {
    const camera = views[(views.indexOf(settings.camera) + 1) % views.length]
    change({ camera })
    notify(camera + ' camera')
  }
  const actions = useRef({ camera, sound })
  actions.current = { camera, sound }
  useEffect(() => {
    const run = new Run(
      canvas.current!,
      settings,
      audio,
      { report, settings: (s) => actions.current[s](), menu: () => showMenu(true) },
      session,
    )
    ref.current = run
    return () => {
      ref.current = null
      run.dispose()
    }
  }, [])
  useEffect(() => {
    if (ref.current) {
      ref.current.settings = settings
      if (session) ref.current.input.enabled = !menu
    }
    audio.start(settings.sound)
  }, [settings, audio, menu, session])
  const loading = !r || r.phase === 'loading' || r.phase === 'waiting'
  const resume = () => {
    showMenu(false)
    showHelp(false)
    ref.current?.resume()
  }
  const idle = r?.phase === 'running' && r.car.s < 0 && r.car.speed < 0.5
  const turn = r && aheadLimit(track, r.car.s, 23, 83)
  const caution = !!turn && r && r.car.speed > turn.speed - 1 && turn.curve !== 0
  return (
    <main className={'race' + (settings.touch ? ' touch' : '') + (settings.reduced ? ' still' : '')}>
      <canvas ref={canvas} className="viewport" aria-label={'Racing on ' + track.info.name} role="img" />
      {r && !loading && r.phase !== 'error' && !photo && (
        <>
          <h1 className="sr-only">
            {track.info.name} · {trial ? 'Time trial' : session ? 'Multiplayer' : 'Race'}
          </h1>
          <div className="dash" style={{ '--hit': settings.reduced ? 0 : r.car.hit } as CSSProperties}>
            <div className="race-top">
              <div className="status">
                {!trial ? (
                  <div>
                    <span>Position</span>
                    <b>
                      {r.place}
                      <i> / {r.rivals.length + 1}</i>
                    </b>
                  </div>
                ) : (
                  <Timer />
                )}
                <div>
                  <span>Lap</span>
                  <b>
                    {Math.min(r.car.laps.length + 1, laps)}
                    <i> / {laps}</i>
                  </b>
                </div>
              </div>
              <div className="timing">
                <span>{trial ? 'Lap time' : 'Race time'}</span>
                <b>{formatClock(r.time)}</b>
                {!!best && !session && (
                  <small>
                    {r.split !== undefined && (
                      <span className={'gap ' + (r.split <= 0 ? 'ahead' : 'behind')}>
                        {r.split > 0 ? '+' : ''}
                        {r.split.toFixed(2)}
                      </span>
                    )}
                    Best {formatClock(best.time)}
                  </small>
                )}
              </div>
              <div className="race-tools">
                <button className="icon" onClick={camera} aria-label="Change camera">
                  <Camera />
                </button>
                <button
                  className="icon"
                  aria-label={session ? 'Race menu' : 'Pause race'}
                  onClick={() => ref.current?.pause()}
                >
                  {session ? <Menu /> : <Pause fill="currentColor" />}
                </button>
              </div>
            </div>
            {r.labels.map((label) => (
              <span
                className="driver-label"
                key={label.name}
                style={{ top: label.y + '%', left: label.x + '%' }}
              >
                {label.name}
              </span>
            ))}
            <div className="announcement" role="status">
              {r.count >= 0 ? (
                <strong className={'count' + (r.count === 0 ? ' green' : '')} key={r.count}>
                  {r.count || 'GO'}
                </strong>
              ) : r.phase === 'finished' && session ? (
                <span>Finished · Waiting for drivers</span>
              ) : caution ? (
                <span className="brake-call">{turn!.curve < 0 ? '‹ Left' : 'Right ›'} · Brake</span>
              ) : r.car.drafting > 0.49 ? (
                <span>
                  <Wind /> Slipstream
                </span>
              ) : r.remain > 0 && r.remain <= 35 ? (
                <span>{r.remain}s to finish</span>
              ) : null}
            </div>
            <MiniMap track={track} r={r} />
            <Dial r={r} p={settings} />
            {settings.touch && <Pedals run={ref.current} auto={settings.throttle === 'Auto'} />}
            {!settings.touch && (idle || r.phase === 'countdown') && (
              <div className="key-help">
                <span>
                  <kbd>←</kbd>
                  <kbd>→</kbd> Steer
                </span>
                {settings.throttle === 'Manual' && (
                  <span>
                    <kbd>↑</kbd> Gas
                  </span>
                )}
                <span>
                  <kbd>↓</kbd> Brake
                </span>
              </div>
            )}
            {settings.touch && settings.throttle === 'Auto' && r.phase === 'countdown' && (
              <div className="auto-help">Auto acceleration</div>
            )}
          </div>
        </>
      )}
      {loading && (
        <div className="starting">
          <Cover id={settings.track} />
          <div className="loader">
            <div className="spinner" />
            <div>
              <small>{r?.phase === 'waiting' ? 'Waiting for drivers' : 'Preparing circuit'}</small>
              <h1>{track.info.name}</h1>
            </div>
          </div>
        </div>
      )}
      {r?.phase === 'error' && (
        <Modal title="Couldn’t load the race" close={home}>
          <p>
            Check your connection or reopen the game with hardware acceleration enabled. This view needs WebGL
            2.
          </p>
          <button className="primary" onClick={home}>
            Back to menu
          </button>
        </Modal>
      )}
      {photo && r?.phase === 'paused' && ref.current && (
        <Photo run={ref.current} close={() => shoot(false)} notify={notify} />
      )}
      {!photo && (r?.phase === 'paused' || menu) && (
        <Modal title={session ? 'Race menu' : 'Paused'} close={resume} icon={<Pause />}>
          {session && <p className="hint">The race continues online while this menu is open.</p>}
          {help ? (
            <>
              <Controls p={settings} />
              <button className="secondary" onClick={() => showHelp(false)}>
                Back
              </button>
            </>
          ) : (
            <>
              <button className="primary" onClick={resume}>
                <Play fill="currentColor" />
                Resume
              </button>
              {!session && (
                <button className="secondary" onClick={restart}>
                  <RotateCcw /> Restart race
                </button>
              )}
              {!session && (
                <button className="secondary" onClick={() => shoot(true)}>
                  <Camera /> Photo mode
                </button>
              )}
              <div className="tools">
                <button className="secondary" onClick={sound}>
                  {muted ? <VolumeX /> : <Volume2 />}
                  {muted ? 'Sound off' : 'Sound on'}
                </button>
                <button className="secondary" onClick={() => showHelp(true)}>
                  <CircleHelp /> Controls
                </button>
              </div>
              {session && session.view.seat === 0 && (
                <button className="secondary" onClick={() => session.command('grid')}>
                  <Flag /> End race for everyone
                </button>
              )}
              <button className="secondary" onClick={home}>
                {session ? <X /> : <Home />}
                {session ? 'Leave room' : 'Main menu'}
              </button>
            </>
          )}
        </Modal>
      )}
      {r?.phase === 'finished' && !session && <Finish r={r} trial={trial} home={home} restart={restart} />}
    </main>
  )
}
