import { CastButton } from './Cast.tsx'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
} from 'react'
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
import { tilt } from '../game/tilt.ts'
import { Run, type Reading } from '../game/run.ts'
import type { Sound } from '../game/sound.ts'
import { getTrack, type Track } from '../game/tracks.ts'
import { bestFor, setupKey, type Profile } from '../game/profile.ts'
import type { Session } from '../online/session.ts'
import { Controls, Modal, TiltOptions, type Preferences } from './Dialogs.tsx'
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

function DrivingControls({
  run,
  settings,
  countdown,
}: {
  run: Run | null
  settings: Profile
  countdown: boolean
}) {
  const { touch } = settings
  const ready = useSyncExternalStore(tilt.subscribe, tilt.status) === 'ready'
  const guide = countdown && touch ? (settings.tilt && ready ? 'Tilt' : 'Tap') : ''
  function pedal(button: Button, label: string, icon: React.ReactNode, text?: string) {
    const steering = button === 'left' || button === 'right'
    const press = (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || (steering && e.pointerType === 'touch' && !touch)) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      run?.input.press(e.pointerId, button)
    }
    const release = (e: PointerEvent) => run?.input.press(e.pointerId, null)
    return (
      <button
        type="button"
        aria-label={label}
        title={steering ? undefined : label}
        data-pedal={button}
        className={(steering ? 'steer-zone ' : 'pedal ') + button}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={press}
        onPointerUp={(e) => run?.input.press(e.pointerId, null, steering)}
        onLostPointerCapture={release}
        onPointerCancel={release}
        onPointerMove={(e) => {
          if (
            !e.currentTarget.hasPointerCapture(e.pointerId) ||
            (steering && e.pointerType === 'touch' && !touch)
          )
            return
          const target = document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest<HTMLButtonElement>('[data-pedal]')
          // A thumb can switch sides or slide between pedals, but crossing
          // from a pedal to the track must never start a turn (or vice versa).
          const within = target?.parentElement === e.currentTarget.parentElement
          run?.input.press(e.pointerId, within ? (target!.dataset.pedal as Button) : null)
        }}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault()
            run?.input.press(-1, button)
          }
        }}
        onKeyUp={() => run?.input.press(-1, null, steering)}
        onBlur={() => run?.input.press(-1, null)}
      >
        {icon}
        {text && <span>{text}</span>}
      </button>
    )
  }
  return (
    <>
      <div className={'steer-zones' + (guide ? ' guide' : '')}>
        {pedal('left', 'Steer left', <ChevronLeft />, guide && guide + ' left')}
        {pedal('right', 'Steer right', <ChevronRight />, guide && guide + ' right')}
      </div>
      <div className={'pedals' + (settings.throttle === 'Auto' ? ' auto' : ' manual')}>
        <div className="horn-pad">
          {pedal(
            'horn',
            'Horn',
            <svg viewBox="0 0 32 26" aria-hidden="true">
              <path d="M4 12h6l11-6v13l-11-4H4zM10 12v3M21 4v17M26 10l3-2m-3 8 3 2m-3-5h4" />
              <path d="M4 10.5a2.8 2.8 0 1 0 0 5.6M10 16c0 7 7 7 7 3" />
            </svg>,
            touch ? undefined : 'H',
          )}
        </div>
        {touch && (
          <div className="brake-pad">
            {pedal(
              'handbrake',
              'Drift with handbrake',
              <svg viewBox="0 0 32 30" aria-hidden="true">
                <g transform="rotate(12 16 12)">
                  <path d="M6 16V9l3-6h14l3 6v7H6Zm1-7h18M9 12h2m10 0h2M8 16v2m16-2v2" />
                </g>
                <path d="M8 18c-9 4 11 4-1 9m15-6c-8 4 9 4-2 7" />
              </svg>,
              'Drift',
            )}
            {pedal(
              'brake',
              'Brake',
              <svg viewBox="0 0 32 30" aria-hidden="true">
                <circle cx="16" cy="15" r="10" />
                <path d="M6 5Q-2 15 6 25M26 5q8 10 0 20M16 10v6m0 4v.2" />
              </svg>,
              'Brake',
            )}
            {settings.throttle === 'Manual' &&
              pedal(
                'gas',
                'Gas to accelerate',
                <svg viewBox="0 0 32 30" aria-hidden="true">
                  <path d="m6 23 10-10 10 10M6 14 16 4l10 10" />
                </svg>,
                'Gas',
              )}
          </div>
        )}
      </div>
    </>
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
  const holdLandscape =
    settings.tilt && settings.holdLandscape && !menu &&
    r?.phase !== 'paused' && r?.phase !== 'finished' && r?.phase !== 'error'
  useEffect(() => {
    if (holdLandscape && canvas.current?.parentElement)
      return tilt.holdLandscape(canvas.current.parentElement)
  }, [holdLandscape])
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
      if (session) {
        ref.current.input.enabled = !menu
        if (menu) ref.current.input.clear()
      }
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
      {!trial && <div className="rear-mirror" role="img" aria-label="Rear-view mirror" />}
      {r && !loading && r.phase !== 'error' && !photo && (
        <>
          <h1 className="sr-only">
            {track.info.name} · {trial ? 'Time trial' : session ? 'Multiplayer' : 'Race'}
          </h1>
          <div className="dash" style={{ '--hit': settings.reduced ? 0 : r.car.hit } as CSSProperties}>
            <DrivingControls run={ref.current} settings={settings} countdown={r.phase === 'countdown'} />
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
              <CastButton />
              {(settings.touch || settings.tilt || navigator.maxTouchPoints > 0) && (
                <TiltOptions settings={settings} change={change} />
              )}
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
