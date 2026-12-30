import { clamp, random } from './math.ts'
import { hz, type Car } from './drive.ts'
import { snowGust, type SnowSection } from './frost.ts'
import { thunderKinds, type Storm } from './storm.ts'

type ThunderClips = Partial<Record<(typeof thunderKinds)[number], AudioBuffer>>

// A periodic combustion pulse follows the actual crank
// rate, with filtered intake noise, tyre hiss and a separate exhaust voice.
export class Sound {
  private audio?: AudioContext
  private master?: GainNode
  private motors: { osc: OscillatorNode; amp: GainNode }[] = []
  private bands: { filter: BiquadFilterNode; amp: GainNode }[] = []
  private horn?: GainNode
  private lastHit = 0
  private shift = false
  private enabled = true
  private thunder?: ThunderClips
  private rumble?: { source: AudioBufferSourceNode; started: number }
  private lastThunder = -1
  start(enabled: boolean) {
    this.enabled = enabled
    if (!enabled) {
      this.quiet()
      return
    }
    if (this.audio) {
      void this.audio.resume().catch(() => {})
      return
    }
    try {
      const ctx = new AudioContext()
      this.audio = ctx
      const master = ctx.createGain()
      this.master = master
      master.gain.value = 0
      const comp = ctx.createDynamicsCompressor()
      comp.threshold.value = -13
      comp.ratio.value = 5
      master.connect(comp).connect(ctx.destination)
      // A pair of resonant diaphragms share an envelope. Keep them on the
      // same master bus as the motor so mute, pause and detach also mute taps.
      const horn = (this.horn = ctx.createGain())
      horn.gain.value = 0
      horn.connect(master)
      const voice = ctx.createPeriodicWave(
        new Float32Array(9),
        new Float32Array([0, 0.95, 0.78, 0.48, 0.17, 0.28, 0.12, 0.11, 0.04]),
      )
      for (const hz of [410, 508]) {
        const bell = ctx.createOscillator()
        bell.frequency.value = hz
        bell.setPeriodicWave(voice)
        bell.connect(horn)
        bell.start()
      }
      const rand = random(8823)
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator(),
          amp = ctx.createGain()
        const real = new Float32Array(41),
          imag = new Float32Array(41)
        for (let k = 1; k < 41; k++) {
          const weight = (k === 4 || k === 8 ? 1 : k % 2 === 0 ? 0.34 : 0.15) * Math.pow(0.923, k)
          const phase = rand() * Math.PI * 2
          real[k] = Math.cos(phase) * weight
          imag[k] = Math.sin(phase) * weight
        }
        osc.setPeriodicWave(ctx.createPeriodicWave(real, imag))
        amp.gain.value = 0
        osc.connect(amp).connect(master)
        osc.start()
        this.motors.push({ osc, amp })
      }
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = rand() * 2 - 1
      for (const [freq, q] of [
        [390, 0.63],
        [1430, 12],
        [115, 0.87],
        [320, 0.86],
        [2450, 1.5],
        [4230, 0.56],
        [2200, 1.3],
      ]) {
        const source = ctx.createBufferSource()
        source.buffer = noise
        source.loop = true
        const filter = ctx.createBiquadFilter()
        filter.type = 'bandpass'
        filter.frequency.value = freq
        filter.Q.value = q
        const amp = ctx.createGain()
        amp.gain.value = 0
        source.connect(filter).connect(amp).connect(master)
        source.start(0, rand())
        this.bands.push({ amp, filter })
      }
    } catch {
      /* Silent play stays available. */
    }
  }
  // Only wet races need these files. Decode during the countdown and keep
  // the buffers across restarts. A missing clip must not silence the engine.
  private stormSound(ctx: AudioContext, output: GainNode, storm?: Storm) {
    if (!this.thunder) {
      const clips: ThunderClips = {}
      this.thunder = clips
      for (const kind of thunderKinds) {
        void fetch(import.meta.env.BASE_URL + 'audio/thunder-' + kind + '.mp3')
          .then((response) => response.arrayBuffer())
          .then((bytes) => ctx.decodeAudioData(bytes))
          .then((buffer) => {
            clips[kind] = buffer
          })
          .catch(() => {})
      }
    }
    if (!storm || storm.id === this.lastThunder) return
    const { age, strike } = storm
    const buffer = this.thunder[strike.sample]
    if (!buffer || age < strike.delay) return
    // Use race time instead of a wall-clock timeout. Pausing between the
    // discharge and the clap also pauses the sound's travel time.
    this.lastThunder = storm.id
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = strike.rate
    const gain = ctx.createGain()
    // Bring up the tail after the initial crack has passed.
    const started = ctx.currentTime
    gain.gain.setValueAtTime(2.35 * strike.level, started)
    gain.gain.setTargetAtTime(3.45 * strike.level, started + 0.28, 0.36)
    source.connect(gain)
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner()
      pan.pan.value = strike.offset
      gain.connect(pan).connect(output)
    } else gain.connect(output)
    this.rumble = { source, started }
    source.onended = () => {
      if (source === this.rumble?.source) this.rumble = undefined
    }
    source.start()
  }
  tick(
    c: Car,
    throttle: number,
    other: Car[],
    running: boolean,
    horn = 0,
    wet = false,
    storm?: Storm,
    snow?: SnowSection,
  ) {
    const ctx = this.audio
    if (!running) this.lastThunder = -1
    if (!ctx || !this.enabled || !this.master) return
    const t = ctx.currentTime
    const set = (p: AudioParam, v: number, tau = 0.055) => p.setTargetAtTime(v, t, tau)
    set(this.master.gain, 0.42)
    if (wet) this.stormSound(ctx, this.master, storm)
    if (this.horn) set(this.horn.gain, clamp(horn) * 0.44, horn ? 0.009 : 0.04)
    const injecting = running && c.boosting
    if (injecting) throttle = 1
    const revs = running ? c.rpm : 1300 + throttle * 3450 + Math.sin(t * 9) * 127
    const load = c.shift > 0 ? 0.32 : 0.66 + 0.34 * throttle
    let closest: Car | undefined,
      d = 65
    for (const car of other) {
      const distance = Math.hypot(c.s - car.s, c.x - car.x)
      if (distance < d && !car.finish) {
        closest = car
        d = distance
      }
    }
    // Leave room for the low roll under a full-throttle engine. The same
    // smoothing as gear changes brings it back in without a volume jump.
    const duck = this.rumble ? 0.52 * clamp((this.rumble.started + 2.8 - t) / 1.95) : 0
    this.motors.forEach(({ osc, amp }, i) => {
      const base = i === 2 && closest ? closest.rpm : revs
      set(osc.frequency, (base / 120) * [1, 1.994, 1.37][i], 0.028)
      const volume = i === 2 ? 0.32 * clamp(1 - d / 56) ** 2 : load * (i === 1 ? 0.31 : 0.62)
      set(amp.gain, volume * (1 - duck))
    })
    const [wind, skid, bump, intake, road, rain, jet] = this.bands
    // Short pressure hiss with a softer release. Shares the engine's mute bus.
    set(jet.amp.gain, injecting ? 0.32 : 0, injecting ? 0.018 : 0.085)
    if (injecting) set(jet.filter.frequency, 1320 + c.speed * 19 + revs * 0.12)
    // Broadband patter at rest, building to the hiss of water under load.
    set(rain.amp.gain, wet ? 0.085 + 0.14 * clamp(c.speed / 53) + 0.012 * Math.sin(t * 1.73) : 0)
    set(rain.filter.frequency, 3980 - 19 * c.speed + 260 * Math.sin(t * 0.83), 0.13)
    const gust = snow ? snowGust(c.s, c.ticks / hz, snow) : 0
    set(wind.amp.gain, (c.speed / 72) ** 2 * 0.42 + (snow ? 0.084 + 0.22 * gust : 0))
    set(wind.filter.frequency, 220 + 5.3 * c.speed + 248 * gust)
    set(skid.amp.gain, c.skid * (snow ? 0.34 : wet ? 0.42 : 0.84), 0.035)
    set(
      skid.filter.frequency,
      (snow ? 528 + snow.ice * 630 : 1010) + Math.abs(c.steer) * 325 + Math.sin(t * 46) * 55,
    )
    set(intake.amp.gain, throttle * 0.22)
    set(intake.filter.frequency, 130 + revs * 0.127)
    if (snow) {
      // Amplitude-modulate the tire noise by distance so the crunch slows
      // with the wheels. On ice it turns into a much thinner, steady hiss.
      const crunch = 0.76 + 0.22 * Math.sin(c.s * 2.7) + 0.19 * Math.sin(c.s * 7.29)
      const powder = clamp(Math.abs(c.x - snow.line) / 5)
      set(road.filter.frequency, 870 + 780 * snow.ice + 170 * crunch, 0.02)
      set(road.amp.gain, clamp(c.speed / 16) * (0.23 + 0.15 * powder) * (1 - 0.67 * snow.ice) * crunch, 0.012)
    } else {
      set(road.filter.frequency, 2450)
      set(road.amp.gain, (c.speed / 72) * (wet ? 0.34 : 0.104))
    }
    if (c.hit > this.lastHit + 0.14 || (c.shift > 0 && !this.shift)) {
      bump.amp.gain.cancelScheduledValues(t)
      bump.amp.gain.setValueAtTime(c.hit > 0.08 ? c.hit * 2.9 : 0.37, t)
      bump.amp.gain.exponentialRampToValueAtTime(0.001, t + 0.32)
    }
    this.lastHit = c.hit
    this.shift = c.shift > 0
  }
  beep(high: boolean) {
    const ctx = this.audio
    if (!ctx || !this.master || !this.enabled) return
    const t = ctx.currentTime,
      osc = ctx.createOscillator(),
      gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = high ? 1040 : 520
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(0.38, t + 0.013)
    gain.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.45 : 0.21))
    osc.connect(gain).connect(this.master)
    osc.start(t)
    osc.stop(t + 0.49)
  }
  quiet() {
    if (this.audio) {
      this.rumble?.source.stop(this.audio.currentTime + 0.09)
      this.rumble = undefined
      this.master?.gain.setTargetAtTime(0, this.audio.currentTime, 0.026)
      this.horn?.gain.setTargetAtTime(0, this.audio.currentTime, 0.012)
      for (const { amp } of this.bands) amp.gain.setTargetAtTime(0, this.audio.currentTime, 0.012)
    }
  }
  dispose() {
    if (this.audio) void this.audio.close().catch(() => {})
    this.audio = undefined
    this.rumble = this.thunder = undefined
    this.lastThunder = -1
    this.horn = this.master = undefined
    this.motors = []
    this.bands = []
  }
}
