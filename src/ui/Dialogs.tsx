import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ArrowLeftRight,
  Camera,
  Check,
  Download,
  Flag,
  Gamepad2,
  Gauge,
  Monitor,
  RotateCcw,
  Settings2,
  Smartphone,
  SlidersHorizontal,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { difficulties, hz, nosCapacity, paintNames, paints, views } from '../game/drive.ts'
import { bestFor, graphicsLevels, setupKey, validName, type Profile } from '../game/profile.ts'
import { circuits } from '../game/tracks.ts'
import { formatClock, ordinal } from '../game/math.ts'
import { driftAngle, driftMarker, driftSpeed, tilt, tiltMeter } from '../game/tilt.ts'
import { useFullscreen, useInstall } from '../platform.ts'

export type Change = (patch: Partial<Profile>) => void
export type Preferences = { settings: Profile; change: Change }
export function Modal({
  children,
  title,
  close,
  icon,
  wide = false,
  lock = false,
}: {
  children: ReactNode
  title: string
  close: () => void
  icon?: ReactNode
  wide?: boolean
  lock?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => {
      dialog.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={wide ? 'wide' : ''}
      {...{ closedby: lock ? 'closerequest' : 'any' }}
      onClose={(e) => {
        if (!e.currentTarget.open) close()
      }}
    >
      <div className="panel-top">
        <h1 id={id}>
          {icon}
          {title}
        </h1>
        <button className="icon clear" type="button" onClick={close} aria-label="Close">
          <X />
        </button>
      </div>
      <div className="panel-body">{children}</div>
    </dialog>
  )
}

export function Choice<T extends string | number>({
  title,
  items,
  value,
  onChange,
  icon,
}: {
  title: string
  items: readonly T[]
  value: T
  onChange: (v: T) => void
  icon?: ReactNode
}) {
  return (
    <fieldset className="choice">
      <legend>
        {icon}
        {title}
      </legend>
      <div className="segments">
        {items.map((v) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
            {v}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Switch({
  title,
  active,
  toggle,
  small,
}: {
  title: string
  active: boolean
  toggle: () => void
  small?: string
}) {
  return (
    <button type="button" className="toggle" role="switch" aria-checked={active} onClick={toggle}>
      <span>
        {title}
        {small && <small>{small}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  )
}

export function Paints({ settings, change }: Preferences) {
  return (
    <fieldset className="paint-options">
      <legend>
        Car color <span>{paintNames[settings.paint]}</span>
      </legend>
      <div>
        {paints.map((hex, paint) => (
          <button
            type="button"
            className="swatch"
            key={hex}
            aria-label={paintNames[paint]}
            aria-pressed={settings.paint === paint}
            onClick={() => change({ paint })}
          >
            <span style={{ backgroundColor: hex }}>
              {settings.paint === paint && <Check size={18} strokeWidth={3.3} />}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function DriverName({ settings, change }: Preferences) {
  const [value, set] = useState(settings.name)
  const id = useId()
  return (
    <div className="driver-field">
      <label htmlFor={id}>Driver name</label>
      <input
        id={id}
        value={value}
        autoComplete="nickname"
        maxLength={16}
        spellCheck={false}
        onFocus={(e) => {
          if (value === 'Driver') e.target.select()
        }}
        onChange={(e) => {
          const next = e.currentTarget.value
          set(next)
          if (validName(next)) change({ name: next.trim() })
        }}
        onBlur={() => {
          set(settings.name)
        }}
      />
    </div>
  )
}

export function Setup({ settings: p, change, close }: Preferences & { close: () => void }) {
  return (
    <Modal title="Race setup" icon={<SlidersHorizontal />} close={close}>
      <Choice
        title="Mode"
        icon={<Flag />}
        items={['Race', 'Time trial'] as const}
        value={p.mode}
        onChange={(mode) => change({ mode })}
      />
      {p.mode === 'Race' ? (
        <>
          <Choice
            title="Laps"
            icon={<RotateCcw />}
            items={[1, 2, 3]}
            value={p.laps}
            onChange={(laps) => change({ laps })}
          />
          <Choice
            title="Rivals"
            icon={<Gauge />}
            items={difficulties}
            value={p.difficulty}
            onChange={(difficulty) => change({ difficulty })}
          />
        </>
      ) : (
        <p className="hint">
          One lap from a standing start. Set a time, then race the ghost of your fastest run.
        </p>
      )}
      <Paints settings={p} change={change} />
      <button className="primary flat" onClick={close}>
        Done <Check />
      </button>
    </Modal>
  )
}

export function TiltOptions({ settings: p, change }: Preferences) {
  const state = useSyncExternalStore(tilt.subscribe, tilt.status)
  const marker = useRef<HTMLSpanElement>(null)
  const [asking, ask] = useState(false)
  const [message, show] = useState('')
  const [centered, confirm] = useState(false)
  useEffect(() => {
    if (state !== 'ready' || !p.tilt) return
    const draw = () => {
      const x = tiltMeter(tilt.offset(), p.sensitivity, p.tiltDrift)
      if (marker.current) {
        marker.current.style.left = 50 + 48 * x + '%'
        marker.current.classList.toggle('at-limit', p.tiltDrift && Math.abs(x) >= driftMarker)
      }
      frame = requestAnimationFrame(draw)
    }
    let frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [p.sensitivity, p.tilt, p.tiltDrift, state])
  useEffect(() => {
    if (!centered) return
    const cancel = window.setTimeout(() => confirm(false), 1500)
    return () => clearTimeout(cancel)
  }, [centered])
  async function enable() {
    if (asking) return
    show('')
    ask(true)
    const granted = await tilt.enable()
    change({ tilt: granted })
    if (!granted)
      show(
        tilt.status() === 'denied'
          ? 'Motion access was denied. Allow motion for this site to use tilt steering.'
          : tilt.status() === 'insecure'
            ? 'Tilt steering needs a secure connection.'
            : 'No orientation sensor is available here. Tap either side of the screen or use the keyboard.',
      )
    ask(false)
  }
  const speed = Math.round(driftSpeed * (p.units === 'mph' ? 2.236936 : 3.6)) + ' ' + p.units
  return (
    <div className="tilt-controls">
      <div className="switches">
        <Switch
          title="Tilt steering"
          active={p.tilt}
          toggle={() => (p.tilt ? change({ tilt: false }) : void enable())}
          small="Turn your phone like a steering wheel."
        />
        {p.tilt && state === 'ready' && (
          <Switch
            title="Tilt to drift"
            active={p.tiltDrift}
            toggle={() => change({ tiltDrift: !p.tiltDrift })}
            small={'Hold a deep turn at ' + speed + ' or faster. Ease back or brake to end the slide.'}
          />
        )}
        {p.tilt && state === 'ready' && (
          <Switch
            title="Hold landscape"
            active={p.holdLandscape}
            toggle={() => change({ holdLandscape: !p.holdLandscape })}
            small="Keeps the race sideways through turns. Hold your phone upright for half a second to return to portrait."
          />
        )}
      </div>
      {message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
      {p.tilt &&
        (state === 'ready' ? (
          <>
            <Choice
              title="Tilt sensitivity"
              icon={<Smartphone />}
              items={['Gentle', 'Normal', 'Quick'] as const}
              value={p.sensitivity}
              onChange={(sensitivity) => change({ sensitivity })}
            />
            <div className={'tilt-line' + (p.tiltDrift ? ' drift-range' : '')} aria-hidden="true">
              <span ref={marker} />
            </div>
            <p className="hint">
              {p.tiltDrift
                ? 'Center the dot, then hold ' +
                  driftAngle(p.sensitivity) +
                  '° briefly in either striped end to drift.'
                : 'Hold your phone comfortably and center the dot. Tap either side of the screen to override tilt.'}
            </p>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                tilt.recenter()
                confirm(true)
              }}
            >
              <RotateCcw />
              {centered ? 'Steering centered' : 'Center steering'}
            </button>
          </>
        ) : state === 'permission' ? (
          <button type="button" className="secondary" disabled={asking} onClick={enable}>
            <Smartphone /> Allow motion access
          </button>
        ) : (
          <p className="hint" role="status">
            {state === 'waiting' || state === 'idle'
              ? 'Hold your phone level to set the center…'
              : 'No motion detected. Tap either side to steer. Check motion access, then turn tilt off and on to retry.'}
          </p>
        ))}
    </div>
  )
}

export function Controls({ p }: { p: Profile }) {
  return (
    <div className="controls-list">
      <p className="hint">
        Brake before a tight turn, then accelerate out. Stay close behind a rival in solo races to pick up
        speed in their slipstream.
      </p>
      <dl>
        {[
          ['Steer', '← →', 'A D'],
          ['Accelerate', '↑', 'W'],
          ['Brake', '↓', 'S'],
          ['Handbrake', 'Space'],
          ['NOS boost', 'N', 'Shift'],
          ['Horn', 'H'],
          ['Camera', 'C'],
          ['Sound', 'M'],
          ['Pause / menu', 'Esc', 'P'],
        ].map(([title, ...keys]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>
              {keys.map((k) => (
                <kbd key={k}>{k}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
      <p className="hint">
        <strong>Steering</strong> · Tap or click either side of the track to turn. Hold for a longer bend, or
        slide across the center to switch directions. Touch takes priority over tilt until you let go.
      </p>
      <p className="hint">
        <strong>NOS</strong> · Hold the blue button to boost. Release to save the rest. You get{' '}
        {nosCapacity / hz} seconds per race, one per segment. Braking or drifting cuts the boost.
      </p>
      <p className="hint">
        <strong>Lapland Frost</strong> · Follow the dark tire tracks for grip. Brake before the blue ice and
        steer gently on the lake. Loose snow near the banks makes the car slide wider.
      </p>
      <p className="hint">
        <strong>Harbor Drift</strong> · Slide through a bend, then drift the other way within 2.4 seconds to
        build a multiplier up to 5×. Hitting a wall or leaving the asphalt breaks the chain. Finish times
        still decide the race.
      </p>
      <p className="hint">
        <strong>Pedals</strong> · Hold Drift while turning, then release and countersteer. Hold Brake to slow
        down. With Tilt to drift on, you can also start a slide by tilting past full steering lock.{' '}
        {p.throttle === 'Auto'
          ? 'Auto acceleration stays on until you brake.'
          : 'Hold the yellow pedal to accelerate.'}
      </p>
      <p className="hint">
        <strong>Gamepad</strong> · Use the left stick, right trigger for gas, left trigger to brake, X for the
        handbrake, RB for NOS, Y for the camera and LB or the left stick button for the horn.
      </p>
      <p className="hint">
        <strong>Hood camera</strong> · The rear-view mirror appears when another driver closes in behind you.
        Nearby drivers hear your horn in multiplayer.
      </p>
    </div>
  )
}

export function Install({ close }: { close: () => void }) {
  const ios =
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return (
    <Modal title="Install Strada GT" icon={<Download />} close={close}>
      <p>Install the game to launch from your home screen and race offline after the first download.</p>
      {ios ? (
        <p>
          In Safari, open the browser’s Share menu, choose <b>Add to Home Screen</b>, then tap <b>Add</b>.
        </p>
      ) : (
        <p>
          Open the browser menu and choose <b>Install Strada GT</b> or <b>Add to Home screen</b>. If neither
          appears, open the game in Chrome or Edge.
        </p>
      )}
      <p className="hint">You need an internet connection to race friends.</p>
      <button className="primary flat" onClick={close}>
        Got it
      </button>
    </Modal>
  )
}

export function Settings({
  settings: p,
  change,
  close,
  install,
  controls,
}: Preferences & { close: () => void; install: () => void; controls: () => void }) {
  const status = useInstall()
  useEffect(() => void status.refresh(), [status.refresh])
  const screen = useFullscreen()
  const [blocked, warn] = useState(false)
  return (
    <Modal title="Settings" icon={<Settings2 />} close={close}>
      <div className="tools">
        <button className="secondary" onClick={controls}>
          <Gamepad2 /> Controls
        </button>
        {status.showInstall && (
          <button
            className="secondary"
            onClick={async () => {
              if (!(await status.request())) install()
            }}
          >
            <Download /> Install
          </button>
        )}
        <button
          className="icon"
          aria-label={p.sound ? 'Mute sound' : 'Enable sound'}
          onClick={() => change({ sound: !p.sound })}
        >
          {p.sound ? <Volume2 /> : <VolumeX />}
        </button>
      </div>
      <DriverName settings={p} change={change} />
      {screen.supported && (
        <button className="secondary" onClick={() => void screen.toggle().catch(() => warn(true))}>
          {screen.full ? 'Exit fullscreen' : 'Enter fullscreen'}
        </button>
      )}
      {blocked && <p className="hint">This browser requires fullscreen from its own menu.</p>}
      <TiltOptions settings={p} change={change} />
      <Choice
        title="Acceleration"
        icon={<Gauge />}
        items={['Manual', 'Auto'] as const}
        value={p.throttle}
        onChange={(throttle) => change({ throttle })}
      />
      <Choice
        title="Speed"
        icon={<ArrowLeftRight />}
        items={['km/h', 'mph'] as const}
        value={p.units}
        onChange={(units) => change({ units })}
      />
      <Choice
        title="Camera"
        icon={<Camera />}
        items={views}
        value={p.camera}
        onChange={(camera) => change({ camera })}
      />
      <Choice
        title="Graphics"
        icon={<Monitor />}
        items={graphicsLevels}
        value={p.quality}
        onChange={(quality) => change({ quality })}
      />
      <p className="hint graphics-hint">
        {p.quality === 'Very Low'
          ? 'Using simpler graphics on this device. TV graphics are set separately.'
          : 'If racing feels choppy, try Very Low for simpler graphics.'}
      </p>
      <div className="switches">
        <Switch
          title="Steering assist"
          small="Adds a small correction in bends. Turn it off for full control."
          active={p.assist}
          toggle={() => change({ assist: !p.assist })}
        />
        <Switch
          title="Touch controls"
          small="Tap either side to steer. Use the pedals to brake or drift."
          active={p.touch}
          toggle={() => change({ touch: !p.touch })}
        />
        <Switch
          title="Reduce motion"
          small="Disables camera shake, speed zoom and lightning flashes."
          active={p.reduced}
          toggle={() => change({ reduced: !p.reduced })}
        />
      </div>
      <button className="primary flat" onClick={close}>
        Done <Check />
      </button>
    </Modal>
  )
}

export function Records({ settings: p, close }: { settings: Profile; close: () => void }) {
  const [mode, set] = useState(p.mode)
  const [laps, setLaps] = useState(p.laps)
  const [difficulty, setDifficulty] = useState(p.difficulty)
  return (
    <Modal title="Personal records" icon={<Trophy />} close={close}>
      <Choice
        title="Mode"
        icon={<Timer />}
        items={['Race', 'Time trial'] as const}
        value={mode}
        onChange={set}
      />
      {mode === 'Race' && (
        <>
          <Choice title="Laps" items={[1, 2, 3]} value={laps} onChange={setLaps} />
          <Choice title="Rivals" items={difficulties} value={difficulty} onChange={setDifficulty} />
        </>
      )}
      <ul className="records">
        {circuits.map((c) => {
          const best = bestFor(setupKey({ ...p, mode, laps, difficulty, track: c.id }))
          return (
            <li key={c.id}>
              <img
                width={90}
                height={48}
                src={import.meta.env.BASE_URL + 'art/' + c.id + '-card.webp'}
                alt=""
              />
              <span>
                {c.name}
                {best && (
                  <small>
                    {mode === 'Race'
                      ? 'Best ' +
                        ordinal(best.place) +
                        ' · ' +
                        best.wins +
                        (best.wins === 1 ? ' win' : ' wins')
                      : best.races + (best.races === 1 ? ' attempt' : ' attempts')}
                  </small>
                )}
                {best?.drift !== undefined && <small>Best drift · {best.drift} pts</small>}
              </span>
              <b>{best ? formatClock(best.time) : '–:––.–––'}</b>
            </li>
          )
        })}
      </ul>
      <p className="hint">Your best times are saved on this device. Finish a race to set a record.</p>
    </Modal>
  )
}
