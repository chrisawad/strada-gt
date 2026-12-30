import { placeLabels, type LabelSizes } from './driverLabels.ts'
import { Finish } from './Finish.tsx'
import { CastButton } from './Cast.tsx'
import {
  useEffect,
  useLayoutEffect,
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
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react'
import { aheadLimit, nosCapacity, nosPercent, paints, views } from '../game/drive.ts'
import { formatClock } from '../game/math.ts'
import type { Button } from '../game/input.ts'
import { tilt } from '../game/tilt.ts'
import { Run, type Reading } from '../game/run.ts'
import type { Sound } from '../game/sound.ts'
import { getTrack, type Track } from '../game/tracks.ts'
import { bestFor, setupKey, type Profile } from '../game/profile.ts'
import type { Session } from '../online/session.ts'
import { Controls, Modal, TiltOptions, type Preferences } from './Dialogs.tsx'
import { Cover } from './Home.tsx'
import { mountSpeedometer } from './speedometer.ts'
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
function DriverLabels({ labels }: { labels: Reading['labels'] }) {
  const layer = useRef<HTMLDivElement>(null)
  const [sizes, measure] = useState<LabelSizes>()
  const names = labels.map((l) => l.name).join('\n')
  useLayoutEffect(() => {
    const box = layer.current!
    // Measure when a tag appears or a font or screen size changes. Never
    // force layout every time a moving car projects to a new position.
    const resize = new ResizeObserver(() => {
      const tags = new Map<string, { width: number; height: number }>()
      for (const tag of box.querySelectorAll('span'))
        tags.set(tag.textContent!, { width: tag.offsetWidth, height: tag.offsetHeight })
      measure({ width: box.clientWidth, height: box.clientHeight, tags })
    })
    resize.observe(box)
    for (const tag of box.children) resize.observe(tag)
    return () => resize.disconnect()
  }, [names])
  return (
    <div className="driver-labels" ref={layer}>
      {(sizes ? placeLabels(labels, sizes) : labels).map((label) => (
        <span className="driver-label" key={label.name} style={{ top: label.y + '%', left: label.x + '%' }}>
          {label.name}
        </span>
      ))}
    </div>
  )
}

function Dial({ r, p }: { r: Reading; p: Profile }) {
  const dial = useRef<HTMLDivElement>(null)
  const update = useRef<ReturnType<typeof mountSpeedometer> | null>(null)
  useLayoutEffect(() => {
    update.current = mountSpeedometer(dial.current!, p.units, true)
  }, [p.units])
  useLayoutEffect(() => {
    update.current?.(r.car)
  }, [r, p.units])
  return (
    <div
      className={'dial' + (r.car.boosting && r.phase === 'running' ? ' injecting' : '')}
      style={{ '--charge': r.car.nos / nosCapacity } as CSSProperties}
      role="group"
      aria-label="Speedometer"
      ref={dial}
    />
  )
}

function DrivingControls({
  run,
  settings,
  reading,
}: {
  run: Run | null
  settings: Profile
  reading: Reading
}) {
  const { touch } = settings
  const countdown = reading.phase === 'countdown'
  const { nos, boosting } = reading.car
  const percent = nosPercent(nos)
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
        title={steering ? undefined : button === 'nos' ? 'Hold for NOS · N or Shift' : label}
        aria-disabled={button === 'nos' && !nos ? true : undefined}
        aria-description={button === 'nos' ? `Hold to boost. ${percent}% remaining.` : undefined}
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
        <div className="aux-pad">
          <div>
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
          <div
            className="nos-pad"
            data-boosting={boosting && reading.phase === 'running'}
            style={{ '--charge': nos / nosCapacity } as CSSProperties}
          >
            {pedal(
              'nos',
              'NOS boost',
              <>
                <b>NOS</b>
                <small>{nos ? percent + '%' : 'Empty'}</small>
                {!touch && <kbd>N</kbd>}
              </>,
            )}
          </div>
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
  const finished = r?.phase === 'finished' || session?.view.race?.stage === 'results'
  const holdLandscape =
    settings.tilt &&
    settings.holdLandscape &&
    !menu &&
    r?.phase !== 'paused' &&
    !finished &&
    r?.phase !== 'error'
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
        ref.current.input.enabled = !menu && !finished
        if (menu) ref.current.input.clear()
      }
    }
    if (!finished) audio.start(settings.sound)
  }, [settings, audio, menu, session, finished])
  const loading = !r || r.phase === 'loading' || r.phase === 'waiting'
  const resume = () => {
    showMenu(false)
    showHelp(false)
    ref.current?.resume()
  }
  const idle = r?.phase === 'running' && r.car.s < 0 && r.car.speed < 0.5
  const turn = r && aheadLimit(track, r.car.s, 23, 83, r.car.x)
  const caution = !!turn && r && r.car.speed > turn.speed - 1 && turn.curve !== 0
  return (
    <main className={'race' + (settings.touch ? ' touch' : '') + (settings.reduced ? ' still' : '')}>
      <canvas ref={canvas} className="viewport" aria-label={'Racing on ' + track.info.name} role="img" />
      {!trial && <div className="rear-mirror" role="img" aria-label="Rear-view mirror" />}
      {r && !loading && !finished && r.phase !== 'error' && !photo && (
        <>
          <h1 className="sr-only">
            {track.info.name} · {trial ? 'Time trial' : session ? 'Multiplayer' : 'Race'}
          </h1>
          <div
            className="dash"
            data-weather={track.info.weather}
            style={{ '--hit': settings.reduced ? 0 : r.car.hit } as CSSProperties}
          >
            <DrivingControls run={ref.current} settings={settings} reading={r} />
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
            {r.drift && (
              <div className={'drift-score' + (r.drift.active ? ' scoring' : '')}>
                <span>Drift</span>
                <b>{r.drift.points}</b>
                {r.drift.multiplier > 1 && <strong>×{r.drift.multiplier}</strong>}
              </div>
            )}
            {r.labels.length > 0 && <DriverLabels labels={r.labels} />}
            <div className="announcement" role="status">
              {r.count >= 0 ? (
                <strong className={'count' + (r.count === 0 ? ' green' : '')} key={r.count}>
                  {r.count || 'GO'}
                </strong>
              ) : caution ? (
                <span className="brake-call">
                  {turn!.curve < 0 ? '‹ Left' : 'Right ›'} ·{' '}
                  {r.drift && r.car.speed < turn!.speed + 7 ? 'Drift' : 'Brake'}
                </span>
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
      {loading && !finished && (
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
      {r?.phase === 'error' && !finished && (
        <Modal title="Couldn’t load the race" close={home}>
          {settings.quality === 'Very Low' ? (
            <p>Check your connection and reopen the game to reload the track.</p>
          ) : session ? (
            <p>Try Settings → Graphics → Very Low to race without WebGL 2.</p>
          ) : (
            <>
              <p>Very Low uses simpler graphics that work without WebGL 2.</p>
              <button
                className="primary"
                onClick={() => {
                  change({ quality: 'Very Low' })
                  restart()
                }}
              >
                Retry on Very Low
              </button>
            </>
          )}
          <button
            className={session || settings.quality === 'Very Low' ? 'primary' : 'secondary'}
            onClick={home}
          >
            Back to menu
          </button>
        </Modal>
      )}
      {photo && r?.phase === 'paused' && ref.current && (
        <Photo run={ref.current} close={() => shoot(false)} notify={notify} />
      )}
      {!finished && !photo && (r?.phase === 'paused' || menu) && (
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
      {finished && r && ref.current && (
        <Finish r={r} run={ref.current} session={session} home={home} restart={restart} />
      )}
    </main>
  )
}
