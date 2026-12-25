/**
 * Pure, rendering-independent spatial registry of off-road winch recovery anchors.
 * Uses 24x24 m grid bucketing so targeting queries never scan the entire world.
 * Zero Three.js or DOM imports.
 */

export type AnchorType = 'post' | 'ground_anchor' | 'tree' | 'rock' | 'vehicle';

export interface RecoveryAnchor {
  id: string;
  type: AnchorType;
  label: string;
  x: number;
  y: number;
  z: number;
  maxLoadN: number; // maximum tension before anchor fails / dislodges
  stability: number; // 0..1 structural stiffness
  movable: boolean;
  breakable: boolean;
  available: boolean;
  broken: boolean;
  stress: number; // 0..1 current tension / maxLoadN
  /** Optional reaction force callback for movable anchors (Newton's 3rd law). */
  applyReactionForce?: (fx: number, fy: number, fz: number, px: number, py: number, pz: number) => void;
}

const CELL_SIZE = 24;

function cellKey(cx: number, cz: number): number {
  // Pack signed cell indices into unique integer key
  return ((cx + 512) << 12) | (cz + 512);
}

export class RecoveryAnchorRegistry {
  private readonly anchors: RecoveryAnchor[] = [];
  private readonly grid = new Map<number, RecoveryAnchor[]>();

  clear(): void {
    this.anchors.length = 0;
    this.grid.clear();
  }

  getAll(): readonly RecoveryAnchor[] {
    return this.anchors;
  }

  getCount(): number {
    return this.anchors.length;
  }

  addAnchor(anchor: RecoveryAnchor): RecoveryAnchor {
    this.anchors.push(anchor);
    const cx = Math.floor(anchor.x / CELL_SIZE);
    const cz = Math.floor(anchor.z / CELL_SIZE);
    const key = cellKey(cx, cz);
    let bucket = this.grid.get(key);
    if (!bucket) {
      bucket = [];
      this.grid.set(key, bucket);
    }
    bucket.push(anchor);
    return anchor;
  }

  /**
   * Collects candidate anchors within `radius` meters using spatial bucketing.
   * Reuses caller-provided `out` array to avoid per-frame allocations.
   */
  queryNearby(x: number, z: number, radius: number, out: RecoveryAnchor[]): RecoveryAnchor[] {
    out.length = 0;
    const minCx = Math.floor((x - radius) / CELL_SIZE);
    const maxCx = Math.floor((x + radius) / CELL_SIZE);
    const minCz = Math.floor((z - radius) / CELL_SIZE);
    const maxCz = Math.floor((z + radius) / CELL_SIZE);
    const r2 = radius * radius;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.grid.get(cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const a = bucket[i];
          if (a.broken || !a.available) continue;
          const dx = a.x - x;
          const dz = a.z - z;
          if (dx * dx + dz * dz <= r2) {
            out.push(a);
          }
        }
      }
    }
    return out;
  }

  /**
   * Checks whether a straight cable segment between attachment point (ax, ay, az)
   * and anchor (bx, by, bz) clips through solid terrain above tolerance.
   */
  static isBlockedByTerrain(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    getTerrainHeight?: (x: number, z: number) => number,
    samples = 6,
  ): boolean {
    if (!getTerrainHeight) return false;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      const sx = ax + (bx - ax) * t;
      const sy = ay + (by - ay) * t;
      const sz = az + (bz - az) * t;
      if (getTerrainHeight(sx, sz) > sy + 0.35) {
        return true;
      }
    }
    return false;
  }

  /**
   * Selects the best valid anchor inside the aiming cone and cable range.
   */
  findBestTarget(
    attachX: number,
    attachY: number,
    attachZ: number,
    dirX: number,
    dirZ: number,
    maxRange: number,
    scratch: RecoveryAnchor[],
    getTerrainHeight?: (x: number, z: number) => number,
    minDot = 0.15,
  ): RecoveryAnchor | null {
    this.queryNearby(attachX, attachZ, maxRange, scratch);
    const dLen = Math.hypot(dirX, dirZ) || 1;
    const ndx = dirX / dLen;
    const ndz = dirZ / dLen;

    let best: RecoveryAnchor | null = null;
    let bestScore = -Infinity;

    for (let i = 0; i < scratch.length; i++) {
      const a = scratch[i];
      const vx = a.x - attachX;
      const vy = a.y - attachY;
      const vz = a.z - attachZ;
      const dist = Math.hypot(vx, vy, vz);
      if (dist < 1.2 || dist > maxRange) continue;

      const hDist = Math.hypot(vx, vz) || 1;
      const dot = (vx / hDist) * ndx + (vz / hDist) * ndz;
      if (dot < minDot) continue;

      if (RecoveryAnchorRegistry.isBlockedByTerrain(attachX, attachY, attachZ, a.x, a.y, a.z, getTerrainHeight)) {
        continue;
      }

      // Favor well-aligned anchors, strong reinforced posts/rocks, and sensible distance
      const typeBonus = a.type === 'post' ? 0.3 : a.type === 'rock' ? 0.15 : a.type === 'ground_anchor' ? 0.2 : 0;
      const score = dot * 1.4 - (dist / maxRange) * 0.65 + typeBonus;
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    return best;
  }

  /**
   * Restores all dislodged/broken anchors when reloading or resetting environment.
   */
  resetAll(): void {
    for (let i = 0; i < this.anchors.length; i++) {
      this.anchors[i].broken = false;
      this.anchors[i].available = true;
      this.anchors[i].stress = 0;
    }
  }
}

export function createStaticAnchor(
  id: string,
  type: Exclude<AnchorType, 'vehicle'>,
  x: number,
  y: number,
  z: number,
  sizeScale = 1,
): RecoveryAnchor {
  if (type === 'post') {
    return {
      id,
      type,
      label: 'Recovery Post',
      x,
      y,
      z,
      maxLoadN: 88000,
      stability: 1.0,
      movable: false,
      breakable: false,
      available: true,
      broken: false,
      stress: 0,
    };
  }
  if (type === 'ground_anchor') {
    return {
      id,
      type,
      label: 'Ground Anchor',
      x,
      y,
      z,
      maxLoadN: 48000,
      stability: 0.9,
      movable: false,
      breakable: true,
      available: true,
      broken: false,
      stress: 0,
    };
  }
  if (type === 'rock') {
    const load = Math.round(46000 + sizeScale * 18000);
    return {
      id,
      type,
      label: 'Boulder',
      x,
      y,
      z,
      maxLoadN: load,
      stability: 0.96,
      movable: false,
      breakable: false,
      available: true,
      broken: false,
      stress: 0,
    };
  }
  // Tree trunk: weaker/smaller trees can snap/uproot under heavy truck loads!
  const load = Math.round(21000 + sizeScale * 17000);
  return {
    id,
    type: 'tree',
    label: sizeScale > 1.05 ? 'Large Tree' : 'Tree',
    x,
    y,
    z,
    maxLoadN: load,
    stability: Math.min(0.88, 0.58 + sizeScale * 0.2),
    movable: false,
    breakable: true,
    available: true,
    broken: false,
    stress: 0,
  };
}
