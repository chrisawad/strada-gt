import type { Car } from '../game/drive.ts'
import type { Profile } from '../game/profile.ts'
import { gtPath } from './gt.ts'

type Units = Profile['units']
const scales = {
  'km/h': { factor: 3.6, end: 320, interval: 40 },
  mph: { factor: 2.236936, end: 200, interval: 20 },
}

// Both the printed ticks and the needle use this sweep, measured clockwise from vertical.
const angle = (fraction: number) => (fraction - 0.5) * 244

export function speedReading(metersPerSecond: number, units: Units) {
  const { factor, end } = scales[units]
  const speed = Math.max(0, metersPerSecond * factor)
  return { value: Math.round(speed), angle: angle(Math.min(1, speed / end)) }
}

// Start above the 3,150 rpm launch idle with auto acceleration engaged.
const thresholds = [3500, 4100, 5000, 5700, 6300, 6750, 7150, 7520, 7830, 8100]
export function shiftLights(rpm: number) {
  let count = 0
  while (count < thresholds.length && rpm >= thresholds[count]) count++
  return count
}

function svg<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
  return el
}

function face(units: Units, engine: boolean) {
  const plate = svg('svg', { viewBox: '0 0 320 320', 'aria-hidden': 'true' })
  const { end, interval } = scales[units]
  const ticks = ['', '', '']
  for (let speed = 0; speed <= end; speed += 5) {
    const radians = (angle(speed / end) * Math.PI) / 180
    const x = Math.sin(radians)
    const y = -Math.cos(radians)
    const point = (r: number) => (160 + r * x).toFixed(2) + ' ' + (160 + r * y).toFixed(2)
    const weight = speed % interval === 0 ? 2 : speed % (interval / 2) === 0 ? 1 : 0
    ticks[weight] += 'M' + point(139) + 'L' + point([132, 127, 122][weight])
    if (weight === 2) {
      const number = svg('text', {
        x: 160 + 97 * x,
        y: 160 + 97 * y,
        dy: '.35em',
        class: speed % (interval * 2) ? 'intermediate' : '',
      })
      number.textContent = String(speed)
      plate.append(number)
    }
  }
  ticks.forEach((d, i) =>
    plate.append(
      svg('path', {
        d,
        stroke: ['#aeb9c6', '#e1e9ee', '#fff'][i],
        'stroke-width': [1.65, 2.6, 4.4][i],
      }),
    ),
  )

  plate.append(
    svg('path', {
      d: gtPath,
      transform: engine
        ? 'translate(145 116) scale(.36) skewX(-15) translate(-324 0)'
        : 'translate(138 98) scale(.52) skewX(-15) translate(-324 0)',
      fill: '#c2c9cf',
    }),
  )
  const lights = engine
    ? thresholds.map((_, i) => {
        const led = svg('rect', {
          x: 155,
          y: 87,
          width: 10,
          height: 8,
          rx: 2,
          transform: 'rotate(' + (i - 4.5) * 11 + ' 160 160)',
          color: i < 5 ? '#63ffae' : i < 8 ? '#ffce37' : '#ff462c',
        })
        plate.append(led)
        return led
      })
    : []
  return { plate, lights }
}

// The driver and receiver share the same dial. Build the printed face once per
// unit selection and update only the moving parts at the HUD's sampling rate.
export function mountSpeedometer(dial: HTMLElement, units: Units, engine: boolean) {
  const { plate, lights } = face(units, engine)
  const needle = document.createElement('div')
  needle.className = 'needle'
  const hub = document.createElement('div')
  hub.className = 'hub'
  const speed = document.createElement('span')
  speed.className = 'speed'
  const digits = document.createElement('strong')
  const unit = document.createElement('span')
  unit.className = 'unit'
  unit.textContent = units
  speed.append(digits, ' ', unit)
  dial.replaceChildren(plate, needle, hub, speed)
  const gear = document.createElement('span')
  gear.className = 'gear'
  if (engine) dial.append(gear)

  let lit = 0
  return (car: Pick<Car, 'speed' | 'gear' | 'rpm'>) => {
    const reading = speedReading(car.speed, units)
    needle.style.transform = 'rotate(' + reading.angle.toFixed(2) + 'deg)'
    if (digits.textContent !== String(reading.value)) digits.textContent = String(reading.value)
    if (!engine) return
    const current = reading.value === 0 ? 'N' : String(car.gear)
    if (gear.textContent !== current) {
      gear.textContent = current
      gear.setAttribute('aria-label', 'Gear ' + current)
    }
    const count = shiftLights(car.rpm)
    if (lit !== count) {
      while (lit < count) lights[lit++].classList.add('on')
      while (lit > count) lights[--lit].classList.remove('on')
      gear.classList.toggle('redline', count === lights.length)
    }
  }
}
