import { useEffect, useRef, useState } from 'react'
import { Flag, Home, LogOut, Pause, Play, RotateCcw, Trophy } from 'lucide-react'
import { paints, rankCars } from '../game/drive.ts'
import { formatClock, ordinal } from '../game/math.ts'
import type { Run, Reading } from '../game/run.ts'
import type { Session } from '../online/session.ts'
import { CastButton } from './Cast.tsx'
import { Country } from './Home.tsx'

export function Finish({
  r,
  run,
  session,
  restart,
  home,
}: {
  r: Reading
  run: Run
  session?: Session
  restart: () => void
  home: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [held, hold] = useState(false)
  const { track, settings } = run
  const trial = !session && settings.mode === 'Time trial'
  const race = session?.view.race
  const host = session?.view.seat === 0
  const complete = race?.stage === 'results'
  const waiting = session && !complete
  const cars = (complete ? race.cars.slice() : [r.car, ...r.rivals]).sort(rankCars)
  const own = complete ? race.cars[session!.view.seat] : r.car
  const position = cars.indexOf(own) + 1
  const title = trial ? 'Time trial complete' : waiting ? 'Live standings' : 'Race results'
  const record = r.record
  const personal = record?.personalBest && record.saved

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    // Releasing the handbrake (Space) at the line must never activate Leave.
    dialog.querySelector('h1')?.focus({ preventScroll: true })
    return () => {
      dialog.close()
      run.holdCamera = false
    }
  }, [run])
  return (
    <dialog
      className="finish"
      ref={ref}
      aria-labelledby="finish-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!session) home()
      }}
    >
      <div className="classification">
        <header>
          <div className="finish-track">
            <Country country={track.info.country} />
            {track.info.name}
            <i />
            {trial ? 'Time trial' : settings.laps === 1 ? '1 lap' : settings.laps + ' laps'}
          </div>
          <h1 id="finish-title" tabIndex={-1} aria-live="polite">
            {title}
          </h1>
        </header>
        {trial ? (
          <div className="trial-result">
            <strong>{formatClock(r.time)}</strong>
            {record?.old && (
              <span>
                {personal ? '−' : '+'}
                {Math.abs(r.time - record.old.time).toFixed(3)}s
              </span>
            )}
          </div>
        ) : (
          <div className="roster">
            <ol aria-label="Standings">
              {cars.map((car, i) => (
                <li key={car.paint} className={car === own ? 'self' : ''}>
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  <i style={{ background: paints[car.paint] }} />
                  <strong>{car.name}</strong>
                  {car === own && <small>You</small>}
                  <span>{car.finish ? formatClock(car.finish) : complete ? 'DNF' : 'Racing'}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="finish-details">
          {own.finish > 0 && !trial && (
            <strong>
              {position === 1 ? <Trophy /> : <Flag />}
              {ordinal(position)} place
            </strong>
          )}
          {r.drift && (
            <strong>
              {r.drift.points} drift pts
              {record?.saved && r.drift.points > (record.old?.drift || 0) && ' · New high'}
            </strong>
          )}
          {personal && <strong>{trial && <Trophy />}Personal best</strong>}
          {record?.old && (
            <span>
              Previous best <b>{formatClock(record.old.time)}</b>
            </span>
          )}
          {!trial && own.laps.length > 1 && (
            <div className="lap-results">
              {own.laps.map((lap, i) => (
                <span key={i}>
                  Lap {i + 1} <b>{formatClock(lap - (own.laps[i - 1] || 0))}</b>
                </span>
              ))}
            </div>
          )}
          {trial && record?.saved && <p>Your fastest run sets the pace for the next lap.</p>}
          {record && !record.saved && <p>This browser couldn’t save the result.</p>}
          {waiting && <p>Waiting for drivers{r.remain > 0 && r.remain <= 35 && ' · ' + r.remain + 's'}</p>}
          {complete && !host && <p>Waiting for the host to return to the grid.</p>}
        </div>
        <footer>
          <button className="secondary" onClick={home}>
            {session ? (
              <>
                <LogOut /> Leave
              </>
            ) : (
              <>
                <Home /> Menu
              </>
            )}
          </button>
          {!session ? (
            <button className="primary" onClick={restart}>
              <RotateCcw /> Race again
            </button>
          ) : (
            host && (
              <button className={complete ? 'primary' : 'secondary'} onClick={() => session.command('grid')}>
                <Flag /> {complete ? 'Return to grid' : 'End race for everyone'}
              </button>
            )
          )}
        </footer>
      </div>
      <div className="finish-tools">
        <CastButton compact />
        <button
          className="icon"
          aria-label={held ? 'Resume camera' : 'Pause camera'}
          onClick={() => {
            run.holdCamera = !held
            hold(!held)
          }}
        >
          {held ? <Play /> : <Pause />}
        </button>
      </div>
    </dialog>
  )
}
