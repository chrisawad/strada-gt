import { cloneCar, stepField, unpackInput, type Car } from '../game/drive.ts'
import { getTrack } from '../game/tracks.ts'
import { coast, inputEnd, inputWindow, maxBatch, packetSize, type Pedals, type RaceState } from './rules.ts'

// One instance per heat. The local tape is indexed by absolute simulation
// tick. It survives an in-flight snapshot or a seat number change. Only
// controls accepted in host order ever become part of the official field.
export class RacePrediction {
  private tape: number[] = []
  private sent = 0
  private lastRetry = 0
  private snapshot?: RaceState
  private scored = 0

  update(
    race: RaceState,
    seat: number,
    target: number,
    bits: number,
    coastUntil: number,
    send: (packet: Pedals) => void,
    score?: (car: Car) => void,
  ) {
    const car = race.cars[seat]
    const accepted = inputEnd(race, seat)
    if (this.snapshot !== race) {
      this.snapshot = race
      this.sent = accepted
      this.lastRetry = target
    } else if (this.sent - accepted >= inputWindow / 2 && target - this.lastRetry >= inputWindow / 2) {
      // A packet can be rejected if the driver's clock runs ahead of the
      // host. Fill that gap before the other cars start coasting this seat.
      this.sent = accepted
      this.lastRetry = target
    }
    // A stalled driver can already have coasted through these ticks. Do
    // not apply a new pedal press retroactively when the tab comes back.
    while (this.tape.length < accepted) this.tape.push(coast)
    while (!car.finish && this.tape.length < target)
      this.tape.push(this.tape.length < coastUntil ? coast : bits)
    this.sent = Math.max(this.sent, accepted)
    // Bound catch-up work after a long suspension. A fresh snapshot above
    // resends unconfirmed controls, and the host discards any shared prefix.
    for (let batch = 0; !car.finish && this.sent + packetSize <= target && batch < 4; batch++) {
      const from = this.sent
      this.sent = Math.min(target, from + maxBatch)
      send({ type: 'pedals', heat: race.heat, seat, from, inputs: this.tape.slice(from, this.sent) })
    }

    // Rebuild the short unconfirmed tail as a *field*. Steering and impacts
    // are visible immediately, even before our own packet is echoed.
    const cars = race.cars.map(cloneCar)
    const first = cars.find((c) => !c.finish)?.ticks ?? target
    const end = Math.min(target, first + inputWindow + maxBatch)
    const assists = race.drivers.map((d) => d.assist)
    const track = getTrack(race.track)
    for (let tick = first; tick < end; tick++) {
      const offset = tick - first
      const inputs = race.pending.map((queue, i) => {
        const known = queue[offset]
        if (known !== undefined) return unpackInput(known)
        if (i === seat) return unpackInput(this.tape[tick] ?? coast)
        // Extrapolate another driver's last control for at most 200 ms.
        const last = offset - queue.length < 12 ? (queue.at(-1) ?? race.last[i]) : coast
        return unpackInput(last)
      })
      stepField(cars, inputs, track, race.laps, assists)
      if (score && cars[seat].ticks > this.scored) {
        this.scored = cars[seat].ticks
        score(cars[seat])
      }
    }
    cars.forEach((predicted, i) => {
      const official = race.cars[i]
      // A predicted crossing cannot open results, and a delayed release
      // packet must never spend and then refill someone else's NOS gauge.
      if (predicted.finish && !official.finish) {
        predicted.finish = 0
        predicted.laps.pop()
      }
      if (i !== seat) {
        predicted.nos = official.nos
        predicted.boosting = official.boosting
      }
    })
    return cars
  }
}
