import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Cast, ExternalLink, Monitor, RefreshCw, Unplug } from 'lucide-react'
import { drawInviteQR } from '@chrisawad/multiplayer/invite'
import { television } from '../cast/sender.ts'
import { tvGraphics, type TVGraphics, type TVStats } from '../cast/performance.ts'
import { gameURL } from '../platform.ts'
import { Modal } from './Dialogs.tsx'

const page = new URL('tv.html', gameURL()).href
function Code({ code }: { code: string }) {
  const qr = useRef<HTMLCanvasElement>(null)
  const link = page + '#screen=' + code
  useEffect(() => {
    const node = qr.current
    if (node)
      void drawInviteQR(node, link, 192, 2).catch(() => {
        node.hidden = true
      })
  }, [link])
  return (
    <>
      <div className="screen-code">
        <canvas ref={qr} width="192" height="192" aria-label="Scan on the display to pair it" />
        <div>
          <small>TV code</small>
          <strong>{code}</strong>
          <small>Expires in 3 minutes</small>
        </div>
      </div>
      <p>Open this address on the TV and enter the code.</p>
      <code className="tv-address">{page}</code>
      <a href={link} className="secondary" target="_blank" rel="noopener noreferrer">
        <ExternalLink />
        Open TV view
      </a>
    </>
  )
}
const lightReason = {
  unavailable: 'WebGL 2 was unavailable on this TV.',
  failed: 'The TV couldn’t start 3D graphics.',
  lost: 'The TV lost its 3D graphics connection.',
  slow: 'The TV switched to Light to keep the race smooth.',
  remembered: 'Auto used the last smooth setting for this track.',
  software: 'Auto chose Light because 3D runs on the CPU.',
}

const graphicsHelp = {
  Auto: 'Auto balances detail and frame rate.',
  '3D': '3D stays on even if the frame rate drops.',
  Light: 'Light uses simpler graphics for a smoother race.',
}

function Picture({ stats, graphics }: { stats: TVStats; graphics: TVGraphics }) {
  const { picture } = stats
  function detail() {
    if (picture?.last3D)
      return `Auto chose Light after 3D ran at ${picture.last3D.fps} fps (${picture.last3D.height}p).`
    if (picture?.reason) return lightReason[picture.reason]
    if (graphics === 'Auto' && stats.view === '3D') return 'WebGL 2 · Automatic quality'
    return graphicsHelp[graphics]
  }
  return (
    <section className="tv-picture" aria-label="TV picture">
      <p className="tv-rates">
        TV · {stats.view} ·{' '}
        {stats.measuring ? 'Resume to measure fps' : `${stats.fps} fps · ${stats.updates} updates/s`}
      </p>
      {picture && (
        <>
          <dl>
            <div>
              <dt>Race image</dt>
              <dd>
                {picture.width} × {picture.height}
              </dd>
            </div>
            <div>
              <dt>TV app size</dt>
              <dd>
                {picture.surfaceWidth} × {picture.surfaceHeight}
              </dd>
            </div>
          </dl>
          <p className="hint">{detail()}</p>
        </>
      )}
    </section>
  )
}

export function CastButton({ compact = false }: { compact?: boolean }) {
  const [open, show] = useState(false)
  const { native, delivery, graphics, stats, error, pairing, paired, code } = useSyncExternalStore(
    television.subscribe,
    television.status,
  )
  const connected = native === 'connected' || paired
  const ready = paired || delivery === 'received'
  const icon = <Cast aria-hidden="true" />
  const close = () => {
    if (pairing) television.stop()
    if (native === 'picker') television.reset()
    show(false)
  }
  return (
    <>
      <button
        type="button"
        className={(compact ? 'icon' : 'secondary') + ' cast-tool' + (connected ? ' connected' : '')}
        aria-label={connected ? 'Manage Cast' : 'Cast'}
        title={connected ? 'Casting to TV' : 'Cast'}
        onClick={() => {
          show(true)
          void television.prepare()
        }}
      >
        {icon}
        {!compact && (connected ? 'Casting' : 'Cast')}
      </button>
      {open && (
        <Modal title={connected ? 'Casting to TV' : 'Cast to TV'} close={close} icon={icon}>
          {connected ? (
            <>
              {stats ? (
                <Picture stats={stats} graphics={graphics} />
              ) : (
                <p role="status">
                  {ready
                    ? 'Your TV is ready. Start or resume a race on this device. One player fills the TV.'
                    : delivery === 'waiting'
                      ? 'The TV connected but hasn’t confirmed the picture. Try syncing again.'
                      : delivery === 'legacy'
                        ? 'Connected to an earlier TV version. Start a race on this device.'
                        : 'Checking the picture on your TV…'}
                </p>
              )}
              {ready && (
                <div className="tv-graphics" role="group" aria-label="TV graphics">
                  <span>TV graphics</span>
                  <div className="segments">
                    {tvGraphics.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={mode === graphics}
                        onClick={() => television.setGraphics(mode)}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!stats && (
                <p className="hint">
                  {graphics !== 'Auto'
                    ? graphicsHelp[graphics]
                    : 'Controls and sound stay here. Multiplayer splits the TV between drivers.'}
                </p>
              )}
              <div className={ready ? 'tv-actions' : 'tv-actions stack'}>
                <button className="primary" onClick={close}>
                  Continue
                </button>
                {!paired && (delivery === 'waiting' || delivery === 'legacy') && (
                  <button className="secondary" onClick={television.sync}>
                    <RefreshCw /> Sync TV
                  </button>
                )}
                <button className="secondary" onClick={television.stop}>
                  <Unplug /> Stop casting
                </button>
              </div>
            </>
          ) : pairing ? (
            <>
              {code ? <Code code={code} /> : <p role="status">Creating a TV code…</p>}
              <button className="secondary" onClick={television.stop}>
                Cancel pairing
              </button>
            </>
          ) : (
            <>
              <p>
                Cast from one device. The TV shows a single view in solo races and splits the screen for up to
                four drivers in multiplayer.
              </p>
              {native === 'unavailable' ? (
                <p className="hint">
                  Google Cast is unavailable here. Pair a TV browser or use Chrome on Android or desktop.
                </p>
              ) : (
                <button
                  className="primary"
                  disabled={native !== 'ready'}
                  onClick={() => void television.connect()}
                >
                  <Cast />
                  {native === 'picker' ? 'Connecting…' : native === 'ready' ? 'Choose TV' : 'Loading Cast…'}
                </button>
              )}
              {error && (
                <p className="hint" role="alert">
                  {error}
                </p>
              )}
              <button
                className="secondary"
                disabled={native === 'picker'}
                onClick={() => void television.pair()}
              >
                <Monitor /> Pair TV browser
              </button>
              {(error || native === 'picker' || native === 'unavailable') && (
                <button className="secondary" onClick={television.reset}>
                  <RefreshCw /> Reset Cast
                </button>
              )}
              <small className="hint">
                The TV displays driver names and race data. Keep sound and controls on each device.
              </small>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
