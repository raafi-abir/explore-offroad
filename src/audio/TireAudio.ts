/**
 * Procedural surface-dependent tire friction, gravel crunch, mud squish,
 * water splash, and chassis collision impact sound generator.
 */
export class TireAudio {
  private output: GainNode;
  private noiseBuffer: AudioBuffer;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private splashFilter: BiquadFilterNode | null = null;
  private splashGain: GainNode | null = null;
  private started = false;

  constructor(private readonly ctx: AudioContext, destination: AudioNode) {
    this.output = ctx.createGain();
    this.output.gain.value = 0.8;
    this.output.connect(destination);

    // 2-second white noise buffer reused across rolling/splash/impact layers
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    const rollSrc = this.ctx.createBufferSource();
    rollSrc.buffer = this.noiseBuffer;
    rollSrc.loop = true;
    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'bandpass';
    this.rollFilter.frequency.value = 520;
    this.rollFilter.Q.value = 0.8;
    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0;
    rollSrc.connect(this.rollFilter);
    this.rollFilter.connect(this.rollGain);
    this.rollGain.connect(this.output);
    rollSrc.start();

    const splashSrc = this.ctx.createBufferSource();
    splashSrc.buffer = this.noiseBuffer;
    splashSrc.loop = true;
    this.splashFilter = this.ctx.createBiquadFilter();
    this.splashFilter.type = 'highpass';
    this.splashFilter.frequency.value = 950;
    this.splashGain = this.ctx.createGain();
    this.splashGain.gain.value = 0;
    splashSrc.connect(this.splashFilter);
    this.splashFilter.connect(this.splashGain);
    this.splashGain.connect(this.output);
    splashSrc.start();
  }

  update(
    speedMs: number,
    slipMag: number,
    surfaceProfile: string,
    inWater: boolean,
    volume: number,
  ): void {
    if (!this.started || !this.rollFilter || !this.rollGain || !this.splashGain) return;
    const now = this.ctx.currentTime;

    const speedFactor = Math.min(1, speedMs / 18);
    let centerFreq = 460;
    let q = 0.7;
    let surfBoost = 0.5;
    if (surfaceProfile === 'gravel') {
      centerFreq = 1200 + speedFactor * 600;
      q = 1.2;
      surfBoost = 0.9;
    } else if (surfaceProfile === 'mud') {
      centerFreq = 260 + speedFactor * 160;
      q = 1.6;
      surfBoost = 0.8;
    } else if (surfaceProfile === 'rock') {
      centerFreq = 680 + speedFactor * 300;
      q = 0.9;
      surfBoost = 0.65;
    }

    this.rollFilter.frequency.setTargetAtTime(centerFreq, now, 0.08);
    this.rollFilter.Q.setTargetAtTime(q, now, 0.08);

    const rollVol = (speedFactor * 0.14 * surfBoost + Math.min(1, slipMag) * 0.18) * volume;
    this.rollGain.gain.setTargetAtTime(rollVol, now, 0.06);

    const waterVol = inWater ? Math.min(0.45, speedFactor * 0.42 + 0.06) * volume : 0;
    this.splashGain.gain.setTargetAtTime(waterVol, now, 0.08);
  }

  playImpact(intensity: number, volume: number, material = 'rock', isDamaging = false): void {
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.08, Math.min(1, intensity));
    const isMetal = material === 'rock' || material === 'metal' || material === 'terrain';

    // Low suspension/chassis thump
    const thump = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(105 + clamped * 52, now);
    thump.frequency.exponentialRampToValueAtTime(30, now + 0.19);
    tGain.gain.setValueAtTime(clamped * (isDamaging ? 0.44 : 0.34) * volume, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    thump.connect(tGain);
    tGain.connect(this.output);
    thump.start(now);
    thump.stop(now + 0.24);

    // Material-aware crunch / scrape burst (reuses noiseBuffer)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = isMetal ? 'bandpass' : 'lowpass';
    filter.frequency.value = isMetal ? 1100 + clamped * 1400 : 620 + clamped * 600;
    filter.Q.value = isMetal ? 1.4 : 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(clamped * (isDamaging ? 0.28 : 0.19) * volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isDamaging ? 0.22 : 0.14));
    src.connect(filter);
    filter.connect(g);
    g.connect(this.output);
    src.start(now);
    src.stop(now + (isDamaging ? 0.24 : 0.15));

    // Sharp metallic clang overtone on damaging rock/metal hits
    if (isDamaging && isMetal && clamped > 0.22) {
      const clang = this.ctx.createOscillator();
      const cGain = this.ctx.createGain();
      clang.type = 'triangle';
      clang.frequency.setValueAtTime(340 + clamped * 180, now);
      clang.frequency.exponentialRampToValueAtTime(140, now + 0.14);
      cGain.gain.setValueAtTime(clamped * 0.16 * volume, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      clang.connect(cGain);
      cGain.connect(this.output);
      clang.start(now);
      clang.stop(now + 0.17);
    }
  }
}
