/**
 * Upgraded procedural outdoor ambience: wind, flowing stream, birdsong,
 * rain patter, distant thunder rumbles, night crickets/insects, and optional
 * gentle ambient trail music pad (muted by default).
 */
export class EnvironmentAudio {
  private output: GainNode;
  private windGain: GainNode | null = null;
  private streamGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private birdTimer = 3.5;
  private insectTimer = 2.0;
  private thunderTimer = 11.0;
  private started = false;
  private noiseBuf: AudioBuffer | null = null;

  constructor(private readonly ctx: AudioContext, destination: AudioNode) {
    this.output = ctx.createGain();
    this.output.gain.value = 0.72;
    this.output.connect(destination);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.55;
    }
    this.noiseBuf = buf;

    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 380;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.14;
    windSrc.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.output);
    windSrc.start();

    const streamSrc = this.ctx.createBufferSource();
    streamSrc.buffer = buf;
    streamSrc.loop = true;
    const streamFilter = this.ctx.createBiquadFilter();
    streamFilter.type = 'bandpass';
    streamFilter.frequency.value = 720;
    streamFilter.Q.value = 0.5;
    this.streamGain = this.ctx.createGain();
    this.streamGain.gain.value = 0;
    streamSrc.connect(streamFilter);
    streamFilter.connect(this.streamGain);
    this.streamGain.connect(this.output);
    streamSrc.start();

    // Rain patter layer (highpass pink noise)
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = buf;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1850;
    rainFilter.Q.value = 0.45;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.output);
    rainSrc.start();

    // Subtle optional ambient acoustic drone pad (music volume defaults to 0)
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0;
    const mFilter = this.ctx.createBiquadFilter();
    mFilter.type = 'lowpass';
    mFilter.frequency.value = 420;
    for (const f of [110, 164.81, 220]) {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.value = 0.08;
      o.connect(g);
      g.connect(mFilter);
      o.start();
    }
    mFilter.connect(this.musicGain);
    this.musicGain.connect(this.output);
  }

  update(
    dt: number,
    riverProximity: number,
    isWilderness: boolean,
    rainIntensity: number,
    isNight: boolean,
    ambienceVol: number,
    musicVol: number,
  ): void {
    if (!this.started || !this.windGain || !this.streamGain || !this.rainGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(((isWilderness ? 0.12 : 0.24) + rainIntensity * 0.1) * ambienceVol, now, 0.2);
    this.streamGain.gain.setTargetAtTime(riverProximity * 0.22 * ambienceVol, now, 0.2);
    this.rainGain.gain.setTargetAtTime(rainIntensity * 0.34 * ambienceVol, now, 0.15);
    this.musicGain.gain.setTargetAtTime(musicVol * 0.28, now, 0.4);

    if (ambienceVol > 0.05) {
      if (isWilderness && !isNight && rainIntensity < 0.3) {
        this.birdTimer -= dt;
        if (this.birdTimer <= 0) {
          this.birdTimer = 4.5 + Math.random() * 8;
          this.playBirdChirp(ambienceVol * 0.036);
        }
      }
      if (isNight && rainIntensity < 0.35) {
        this.insectTimer -= dt;
        if (this.insectTimer <= 0) {
          this.insectTimer = 1.6 + Math.random() * 2.8;
          this.playCricketChirp(ambienceVol * 0.022);
        }
      }
      if (rainIntensity > 0.78) {
        this.thunderTimer -= dt;
        if (this.thunderTimer <= 0) {
          this.thunderTimer = 14 + Math.random() * 16;
          this.playThunder(ambienceVol * 0.26);
        }
      }
    }
  }

  private playBirdChirp(level: number): void {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 2400 + Math.random() * 900;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.15);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(level, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.18);
    osc.connect(g);
    g.connect(this.output);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private playCricketChirp(level: number): void {
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 3950 + Math.random() * 240;
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(level, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);
    osc.connect(g);
    g.connect(this.output);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playThunder(level: number): void {
    if (!this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 115;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(level, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.output);
    src.start(now);
    src.stop(now + 3.4);
  }
}
