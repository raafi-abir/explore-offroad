import { QUALITY_PRESETS, type QualityPreset, type QualitySettings } from '../config/GameConfig';

/**
 * Applies graphics presets (Low / Medium / High) and optionally steps quality
 * down smoothly if sustained frame times exceed budget.
 */
export class QualityManager {
  public current: QualitySettings;
  private slowTimer = 0;

  constructor(preset: QualityPreset = 'medium', autoAdjust = true) {
    this.current = {
      preset,
      autoAdjust,
      ...QUALITY_PRESETS[preset],
    };
  }

  setPreset(preset: QualityPreset, autoAdjust?: boolean): QualitySettings {
    this.current = {
      preset,
      autoAdjust: autoAdjust ?? this.current.autoAdjust,
      ...QUALITY_PRESETS[preset],
    };
    this.slowTimer = 0;
    return this.current;
  }

  /**
   * Returns true if auto-adjustment triggered a preset downgrade.
   */
  monitorPerformance(fps: number, dt: number, isSoftwareGl: boolean): QualityPreset | null {
    if (!this.current.autoAdjust || isSoftwareGl) return null;
    if (fps < 27) {
      this.slowTimer += dt;
      if (this.slowTimer > 4.5) {
        this.slowTimer = 0;
        if (this.current.preset === 'high') {
          this.setPreset('medium', true);
          return 'medium';
        }
        if (this.current.preset === 'medium') {
          this.setPreset('low', true);
          return 'low';
        }
      }
    } else {
      this.slowTimer = Math.max(0, this.slowTimer - dt * 0.6);
    }
    return null;
  }
}
