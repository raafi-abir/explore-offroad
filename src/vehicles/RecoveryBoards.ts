/**
 * Pure, rendering-independent deployable off-road traction recovery boards.
 * Limited to 2 reusable boards per vehicle; boosts wheel grip only when a wheel
 * actually rolls across a board's oriented ground footprint.
 * Zero Three.js or DOM imports.
 */

export const MAX_RECOVERY_BOARDS = 2;
export const MAX_DEPLOY_DISTANCE_M = 6.5;

export interface RecoveryBoard {
  id: number;
  deployed: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cosYaw: number;
  sinYaw: number;
  halfLength: number;
  halfWidth: number;
  gripBoost: number; // multiplier on soft soil/mud traction
}

export interface BoardDeployResult {
  ok: boolean;
  reason: '' | 'limit_reached' | 'too_far';
  board?: RecoveryBoard;
}

export class RecoveryBoardManager {
  public readonly boards: RecoveryBoard[] = [];

  constructor(public readonly maxBoards = MAX_RECOVERY_BOARDS) {
    for (let i = 0; i < maxBoards; i++) {
      this.boards.push({
        id: i,
        deployed: false,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        cosYaw: 1,
        sinYaw: 0,
        halfLength: 0.72,
        halfWidth: 0.28,
        gripBoost: 1.65,
      });
    }
  }

  getDeployedCount(): number {
    let c = 0;
    for (let i = 0; i < this.boards.length; i++) {
      if (this.boards[i].deployed) c++;
    }
    return c;
  }

  getAvailableCount(): number {
    return this.boards.length - this.getDeployedCount();
  }

  deployAt(
    vehX: number,
    vehZ: number,
    targetX: number,
    targetY: number,
    targetZ: number,
    yaw: number,
  ): BoardDeployResult {
    const dist = Math.hypot(targetX - vehX, targetZ - vehZ);
    if (dist > MAX_DEPLOY_DISTANCE_M) {
      return { ok: false, reason: 'too_far' };
    }
    const slot = this.boards.find((b) => !b.deployed);
    if (!slot) {
      return { ok: false, reason: 'limit_reached' };
    }

    slot.deployed = true;
    slot.x = targetX;
    slot.y = targetY;
    slot.z = targetZ;
    slot.yaw = yaw;
    slot.cosYaw = Math.cos(yaw);
    slot.sinYaw = Math.sin(yaw);
    return { ok: true, reason: '', board: slot };
  }

  retrieveNearest(x: number, z: number, maxDist = 12.0): boolean {
    let bestIdx = -1;
    let bestD2 = maxDist * maxDist;
    for (let i = 0; i < this.boards.length; i++) {
      const b = this.boards[i];
      if (!b.deployed) continue;
      const dx = b.x - x;
      const dz = b.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      this.boards[bestIdx].deployed = false;
      return true;
    }
    return false;
  }

  retrieveAll(): void {
    for (let i = 0; i < this.boards.length; i++) {
      this.boards[i].deployed = false;
    }
  }

  /**
   * Zero-allocation check returning traction multiplier (1.0 when not on any board).
   */
  getTractionBoostAt(wx: number, wy: number, wz: number): number {
    for (let i = 0; i < this.boards.length; i++) {
      const b = this.boards[i];
      if (!b.deployed) continue;
      if (Math.abs(wy - b.y) > 0.32) continue;

      const dx = wx - b.x;
      const dz = wz - b.z;
      // Rotate into board local frame
      const lx = dx * b.cosYaw - dz * b.sinYaw;
      const lz = dx * b.sinYaw + dz * b.cosYaw;
      if (Math.abs(lx) <= b.halfWidth && Math.abs(lz) <= b.halfLength) {
        return b.gripBoost;
      }
    }
    return 1.0;
  }
}
