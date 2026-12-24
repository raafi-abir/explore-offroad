import type { VehicleConfig } from '../vehicles/VehicleConfig';

/**
 * Procedural Web Audio engine synthesizer:
 * Combines cylinder-harmonic saw/triangle oscillators, low-pass intake rumble,
 * turbo whine layer, and gear-shift clunk transients modulated by RPM & throttle.
 */
export class EngineAudio {
  private gain: GainNode;
  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private mainGain: GainNode | null = null;
  private turboGain: GainNode | null = null;
  private started = false;
  private baseFreq = 52;
  private turboAmount = 0.12;
  private rumbleAmount = 0.5;

  constructor(private readonly ctx: AudioContext, destination: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(destination);
  }

  configure(config: VehicleConfig): void {
    this.baseFreq = config.audioProfile.baseFreq;
    this.turboAmount = config.audioProfile.turboWhine;
    this.rumbleAmount = config.audioProfile.rumble;
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 260;
    this.filter.Q.value = 2.8;

    this.mainGain = this.ctx.createGain();
    this.mainGain.gain.value = 0.18;

    this.oscMain = this.ctx.createOscillator();
    this.oscMain.type = 'sawtooth';
    this.oscMain.frequency.value = this.baseFreq;

    this.oscSub = this.ctx.createOscillator();
    this.oscSub.type = 'triangle';
    this.oscSub.frequency.value = this.baseFreq * 0.5;

    this.oscTurbo = this.ctx.createOscillator();
    this.oscTurbo.type = 'sine';
    this.oscTurbo.frequency.value = 600;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;

    this.oscMain.connect(this.filter);
    this.oscSub.connect(this.filter);
    this.filter.connect(this.mainGain);
    this.mainGain.connect(this.gain);

    this.oscTurbo.connect(this.turboGain);
    this.turboGain.connect(this.gain);

    this.oscMain.start();
    this.oscSub.start();
    this.oscTurbo.start();
  }

  update(rpm: number, maxRpm: number, throttle: number, volume: number): void {
    if (!this.started || !this.oscMain || !this.oscSub || !this.filter || !this.mainGain || !this.oscTurbo || !this.turboGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const normRpm = Math.max(0, Math.min(1.1, rpm / Math.max(1000, maxRpm)));
    const freq = this.baseFreq * (0.72 + normRpm * 3.15);

    this.oscMain.frequency.setTargetAtTime(freq, now, 0.04);
    this.oscSub.frequency.setTargetAtTime(freq * 0.5, now, 0.04);

    // Filter opens under throttle for authentic intake/exhaust bark
    const cutoff = 180 + normRpm * 920 + throttle * 640 * (1 + this.rumbleAmount * 0.4);
    this.filter.frequency.setTargetAtTime(cutoff, now, 0.05);

    const loadLevel = 0.24 + throttle * 0.42 + normRpm * 0.34;
    this.gain.gain.setTargetAtTime(loadLevel * volume * 0.42, now, 0.05);

    // Turbo spool whine on high-load rigs (especially 6x6 diesel)
    const turboFreq = 620 + normRpm * 1450;
    this.oscTurbo.frequency.setTargetAtTime(turboFreq, now, 0.08);
    this.turboGain.gain.setTargetAtTime(this.turboAmount * normRpm * (0.25 + throttle * 0.75) * 0.06, now, 0.08);
  }

  triggerGearShift(): void {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.gain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  stop(): void {
    if (!this.started) return;
    this.oscMain?.stop();
    this.oscSub?.stop();
    this.oscTurbo?.stop();
    this.started = false;
  }
}
