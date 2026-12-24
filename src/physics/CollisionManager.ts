import type { EventBus } from '../core/EventBus';

/**
 * Monitors rigid-body impact magnitudes and dispatches throttled collision events
 * for audio impacts, camera shake, and spark/dust bursts.
 */
export class CollisionManager {
  private lastImpactTime = 0;
  private prevLinearVel = { x: 0, y: 0, z: 0 };
  private initialized = false;

  constructor(private readonly events: EventBus) {}

  reset(): void {
    this.initialized = false;
    this.lastImpactTime = 0;
  }

  sampleVehicleVelocity(
    vx: number,
    vy: number,
    vz: number,
    pos: { x: number; y: number; z: number },
    nowSec: number,
    material = 'rock',
  ): number {
    if (!this.initialized) {
      this.prevLinearVel.x = vx;
      this.prevLinearVel.y = vy;
      this.prevLinearVel.z = vz;
      this.initialized = true;
      return 0;
    }

    const dvx = vx - this.prevLinearVel.x;
    const dvy = vy - this.prevLinearVel.y;
    const dvz = vz - this.prevLinearVel.z;
    const deltaSpeed = Math.hypot(dvx, dvy, dvz);

    this.prevLinearVel.x = vx;
    this.prevLinearVel.y = vy;
    this.prevLinearVel.z = vz;

    // Only emit notable hard impacts (ignores smooth gravity/suspension)
    if (deltaSpeed > 3.2 && nowSec - this.lastImpactTime > 0.14) {
      this.lastImpactTime = nowSec;
      const intensity = Math.min(1, (deltaSpeed - 3.2) / 14);
      this.events.emit('impact', {
        intensity,
        point: { x: pos.x, y: pos.y, z: pos.z },
        material,
      });
      return intensity;
    }
    return 0;
  }
}
