/**
 * Spring-damper suspension physics module:
 *   F = k * x + c * v
 * with asymmetric bump/rebound damping and compression clamping.
 */
export interface SuspensionResult {
  compression: number; // meters
  compressionRatio: number; // 0..1
  velocity: number; // m/s (positive = compressing)
  force: number; // Newtons (>= 0)
  springLength: number; // meters from mount to wheel center
}

export class Suspension {
  public compression = 0;
  public prevCompression = 0;
  public velocity = 0;
  public force = 0;
  public springLength: number;

  constructor(
    public readonly restLength: number,
    public readonly maxCompression: number,
    public readonly maxExtension: number,
    public readonly stiffness: number,
    public readonly bumpDamping: number,
    public readonly reboundDamping: number,
  ) {
    this.springLength = restLength;
  }

  reset(): void {
    this.compression = 0;
    this.prevCompression = 0;
    this.velocity = 0;
    this.force = 0;
    this.springLength = this.restLength;
  }

  update(
    hit: boolean,
    rayDistance: number,
    wheelRadius: number,
    dt: number,
    stiffnessScale = 1,
    dampingScale = 1,
    sagMeters = 0,
  ): SuspensionResult {
    this.prevCompression = this.compression;

    if (!hit) {
      // Extend smoothly towards full droop when airborne
      const maxLen = this.restLength + this.maxExtension * 0.6;
      this.springLength = Math.min(maxLen, this.springLength + 4.5 * dt);
      this.compression = 0;
      this.velocity = (this.compression - this.prevCompression) / Math.max(dt, 1e-4);
      this.force = 0;
      return {
        compression: 0,
        compressionRatio: 0,
        velocity: this.velocity,
        force: 0,
        springLength: this.springLength,
      };
    }

    const rawLength = rayDistance - wheelRadius - sagMeters;
    const minLength = Math.max(0.08, this.restLength - this.maxCompression);
    const maxLength = this.restLength + this.maxExtension;
    const clampedLength = Math.max(minLength, Math.min(maxLength, rawLength));

    this.springLength = clampedLength;
    this.compression = Math.max(0, this.restLength - clampedLength);

    // Smooth derivative slightly to prevent numerical noise on sharp rock triangles
    const rawVel = (this.compression - this.prevCompression) / Math.max(dt, 1e-4);
    this.velocity = this.velocity * 0.35 + rawVel * 0.65;

    const effStiff = this.stiffness * stiffnessScale;
    const damping = (this.velocity >= 0 ? this.bumpDamping : this.reboundDamping) * dampingScale;
    let f = effStiff * this.compression + damping * this.velocity;

    // Bump-stop progressive stiffness when near full compression
    const ratio = this.compression / Math.max(0.05, this.maxCompression);
    if (ratio > 0.85) {
      const bump = (ratio - 0.85) / 0.15;
      f += effStiff * 0.65 * bump * bump * this.compression;
    }

    // Limit extreme force spikes on hard landings
    const maxForce = this.stiffness * this.maxCompression * 3.1;
    this.force = Math.max(0, Math.min(maxForce, f));

    return {
      compression: this.compression,
      compressionRatio: Math.max(0, Math.min(1, ratio)),
      velocity: this.velocity,
      force: this.force,
      springLength: this.springLength,
    };
  }
}
