import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { ImpactInfo } from '../vehicles/VehicleDamage';

const _invQuat = new THREE.Quaternion();
const _dvWorld = new THREE.Vector3();
const _dvLocal = new THREE.Vector3();

/**
 * Monitors rigid-body impact magnitudes and directions, computes physical impulses
 * in chassis-local space, and dispatches throttled collision events for vehicle damage,
 * audio impacts, camera shake, and spark/dust bursts.
 */
export class CollisionManager {
  private lastImpactTime = 0;
  private prevLinearVel = { x: 0, y: 0, z: 0 };
  private initialized = false;
  public lastImpactInfo: ImpactInfo | null = null;

  constructor(private readonly events: EventBus) {}

  reset(): void {
    this.initialized = false;
    this.lastImpactTime = 0;
    this.lastImpactInfo = null;
  }

  sampleVehicleVelocity(
    vx: number,
    vy: number,
    vz: number,
    pos: { x: number; y: number; z: number },
    nowSec: number,
    material = 'rock',
    vehicleQuat?: { x: number; y: number; z: number; w: number },
    vehicleMassKg = 2000,
    chassisHalfExtents = { x: 0.96, y: 0.52, z: 2.38 },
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

    // Only emit notable hard impacts (ignores smooth gravity/suspension bumps)
    if (deltaSpeed > 3.2 && nowSec - this.lastImpactTime > 0.14) {
      this.lastImpactTime = nowSec;
      const intensity = Math.min(1, (deltaSpeed - 3.2) / 14);
      const impulseNs = vehicleMassKg * deltaSpeed;

      // Transform world Δv into chassis-local frame so impact direction matches struck panel!
      _dvWorld.set(dvx, dvy, dvz).normalize();
      if (vehicleQuat) {
        _invQuat.set(vehicleQuat.x, vehicleQuat.y, vehicleQuat.z, vehicleQuat.w).invert();
        _dvLocal.copy(_dvWorld).applyQuaternion(_invQuat);
      } else {
        _dvLocal.copy(_dvWorld);
      }

      // Approximate contact point on opposite face of chassis bounding box
      const localPosX = Math.max(-chassisHalfExtents.x, Math.min(chassisHalfExtents.x, -_dvLocal.x * chassisHalfExtents.x * 1.15));
      const localPosY = Math.max(-chassisHalfExtents.y, Math.min(chassisHalfExtents.y, -_dvLocal.y * chassisHalfExtents.y * 1.15));
      const localPosZ = Math.max(-chassisHalfExtents.z, Math.min(chassisHalfExtents.z, -_dvLocal.z * chassisHalfExtents.z * 1.15));

      // World contact point offset slightly outward from chassis center for sparks/debris
      const worldContactX = pos.x - _dvWorld.x * (chassisHalfExtents.x * 0.9);
      const worldContactY = pos.y - _dvWorld.y * (chassisHalfExtents.y * 0.8);
      const worldContactZ = pos.z - _dvWorld.z * (chassisHalfExtents.z * 0.55);

      const info: ImpactInfo = {
        deltaSpeed,
        impulseNs,
        localDirX: _dvLocal.x,
        localDirY: _dvLocal.y,
        localDirZ: _dvLocal.z,
        localPosX,
        localPosY,
        localPosZ,
        material,
        worldPointX: worldContactX,
        worldPointY: worldContactY,
        worldPointZ: worldContactZ,
      };
      this.lastImpactInfo = info;

      this.events.emit('impact', {
        intensity,
        point: { x: worldContactX, y: worldContactY, z: worldContactZ },
        material,
        deltaSpeed,
        impulseNs,
        localDir: { x: _dvLocal.x, y: _dvLocal.y, z: _dvLocal.z },
        localPos: { x: localPosX, y: localPosY, z: localPosZ },
      });
      return intensity;
    }
    return 0;
  }
}
