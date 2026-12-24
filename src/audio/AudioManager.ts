import { EngineAudio } from './EngineAudio';
import { TireAudio } from './TireAudio';
import { EnvironmentAudio } from './EnvironmentAudio';
import type { AudioSettings } from '../config/GameConfig';
import type { VehicleConfig } from '../vehicles/VehicleConfig';

/**
 * Unified Web Audio manager. Lazily unlocks on first user gesture so browsers
 * never block autoplay or log AudioContext warnings.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engine: EngineAudio | null = null;
  private tire: TireAudio | null = null;
  private env: EnvironmentAudio | null = null;
  private unlocked = false;
  private pendingVehicleConfig: VehicleConfig | null = null;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.8;
    this.masterGain.connect(this.ctx.destination);

    this.engine = new EngineAudio(this.ctx, this.masterGain);
    this.tire = new TireAudio(this.ctx, this.masterGain);
    this.env = new EnvironmentAudio(this.ctx, this.masterGain);

    if (this.pendingVehicleConfig) {
      this.engine.configure(this.pendingVehicleConfig);
    }
    this.engine.start();
    this.tire.start();
    this.env.start();
    this.unlocked = true;
  }

  configureVehicle(config: VehicleConfig): void {
    this.pendingVehicleConfig = config;
    this.engine?.configure(config);
  }

  update(
    dt: number,
    settings: AudioSettings,
    rpm: number,
    maxRpm: number,
    throttle: number,
    speedMs: number,
    slipMag: number,
    surfaceProfile: string,
    inWater: boolean,
    riverProximity: number,
    isWilderness: boolean,
    isDriving: boolean,
    rainIntensity = 0,
    isNight = false,
  ): void {
    if (!this.unlocked || !this.masterGain) return;
    const targetMaster = settings.muted ? 0 : settings.masterVolume;
    this.masterGain.gain.setTargetAtTime(targetMaster, this.ctx!.currentTime, 0.05);

    const engVol = isDriving ? settings.engineVolume : settings.engineVolume * 0.22;
    this.engine?.update(rpm, maxRpm, throttle, engVol);
    this.tire?.update(speedMs, slipMag, surfaceProfile, inWater, isDriving ? settings.effectsVolume : 0);
    this.env?.update(dt, riverProximity, isWilderness, rainIntensity, isNight, settings.ambienceVolume, settings.musicVolume);
  }

  playGearShift(): void {
    this.engine?.triggerGearShift();
  }

  playImpact(intensity: number, effectsVolume: number, material = 'rock', isDamaging = false): void {
    this.tire?.playImpact(intensity, effectsVolume, material, isDamaging);
  }

  playCheckpoint(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.001, now + idx * 0.08);
      g.gain.linearRampToValueAtTime(0.14, now + idx * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.3);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.32);
    });
  }

  dispose(): void {
    this.engine?.stop();
    void this.ctx?.close();
    this.unlocked = false;
  }
}
