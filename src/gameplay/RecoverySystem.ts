import type { Vehicle } from '../vehicles/Vehicle';

/**
 * Safely uprights and repositions a rolled or stuck vehicle onto clear terrain.
 */
export class RecoverySystem {
  recoverVehicle(vehicle: Vehicle, getTerrainHeight: (x: number, z: number) => number): void {
    vehicle.recover(getTerrainHeight);
  }

  resetToPoint(vehicle: Vehicle, x: number, z: number, yaw: number, getTerrainHeight: (x: number, z: number) => number): void {
    const y = getTerrainHeight(x, z);
    vehicle.teleport(x, y + 1.5, z, yaw);
  }
}
