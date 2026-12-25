/**
 * Pure, rendering-independent water volume and depth sampling system.
 * Synchronizes analytic wave elevation and flow velocity with the GLSL water shader
 * in WaterSystem.ts so physics and visuals share one exact mathematical surface.
 * Zero Three.js or DOM imports.
 */

export interface WaterSample {
  inWater: boolean;
  surfaceY: number;
  depth: number; // positive distance below water surface at query (x, y, z)
  normalX: number;
  normalY: number;
  normalZ: number;
  flowX: number;
  flowY: number;
  flowZ: number;
  turbidity: number; // 0 = clear stream, 1 = muddy silt
}

export interface WaterRegion {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  surfaceY: number;
  flowX: number;
  flowZ: number;
  turbidity: number;
  waveScale: number;
}

export function createWaterSample(): WaterSample {
  return {
    inWater: false,
    surfaceY: -999,
    depth: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    flowX: 0,
    flowY: 0,
    flowZ: 0,
    turbidity: 0,
  };
}

/** Exact wave height matching WaterSystem.ts GLSL vertex shader. */
export function evaluateWaveOffset(x: number, z: number, timeSec: number, waveScale = 1): number {
  if (waveScale <= 0) return 0;
  return (
    (Math.sin(x * 0.25 + timeSec * 1.4) * 0.045 + Math.cos(z * 0.34 - timeSec * 1.9) * 0.035) * waveScale
  );
}

export class WaterVolume {
  private baseLevel = -999;
  private enabled = false;
  private elapsedSec = 0;
  private waveScale = 1.0;
  private defaultTurbidity = 0.28;
  private hasRiverFlow = false;
  private regions: WaterRegion[] = [];

  constructor(baseLevel = -999, enabled = false) {
    this.baseLevel = baseLevel;
    this.enabled = enabled;
  }

  configure(options: {
    baseLevel: number;
    enabled: boolean;
    hasRiverFlow?: boolean;
    waveScale?: number;
    turbidity?: number;
  }): void {
    this.baseLevel = options.baseLevel;
    this.enabled = options.enabled;
    this.hasRiverFlow = options.hasRiverFlow ?? false;
    this.waveScale = options.waveScale ?? 1.0;
    this.defaultTurbidity = options.turbidity ?? 0.28;
  }

  setBaseLevel(level: number, enabled = true): void {
    this.baseLevel = level;
    this.enabled = enabled;
  }

  getBaseLevel(): number {
    return this.baseLevel;
  }

  isEnabled(): boolean {
    return this.enabled || this.regions.length > 0;
  }

  setTime(elapsedSec: number): void {
    this.elapsedSec = elapsedSec;
  }

  getTime(): number {
    return this.elapsedSec;
  }

  setRegions(regions: WaterRegion[]): void {
    this.regions = regions;
  }

  addRegion(region: WaterRegion): void {
    this.regions.push(region);
  }

  clearRegions(): void {
    this.regions = [];
  }

  /**
   * Computes local flowing river velocity matching Wilderness meandering river curve:
   * riverCenterZ(x) = -34 + sin(x * 0.022) * 18 + cos(x * 0.048) * 6.
   */
  private sampleRiverFlow(x: number, z: number, out: WaterSample): void {
    if (!this.hasRiverFlow) {
      out.flowX = 0;
      out.flowY = 0;
      out.flowZ = 0;
      return;
    }
    const riverCenterZ = -34 + Math.sin(x * 0.022) * 18 + Math.cos(x * 0.048) * 6;
    const dist = Math.abs(z - riverCenterZ);
    if (dist > 18) {
      out.flowX = 0;
      out.flowY = 0;
      out.flowZ = 0;
      return;
    }
    const mask = Math.max(0, 1 - dist / 18);
    // Downstream tangent along +X
    const dzdx = Math.cos(x * 0.022) * 18 * 0.022 - Math.sin(x * 0.048) * 6 * 0.048;
    const invLen = 1 / Math.hypot(1, dzdx);
    const speed = 0.85 * mask;
    out.flowX = speed * invLen;
    out.flowY = 0;
    out.flowZ = speed * dzdx * invLen;
  }

  /**
   * Zero-allocation query returning surface height, normal, flow velocity, turbidity,
   * and immersion depth at world point (x, y, z).
   */
  sampleAt(x: number, y: number, z: number, out: WaterSample): WaterSample {
    let found = false;
    let bestY = -9999;
    let bestWaveScale = this.waveScale;
    let bestTurbidity = this.defaultTurbidity;
    let flowX = 0;
    let flowZ = 0;
    let fromRegion = false;

    if (this.enabled) {
      found = true;
      bestY = this.baseLevel;
    }

    for (let i = 0; i < this.regions.length; i++) {
      const r = this.regions[i];
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        if (!found || r.surfaceY > bestY) {
          found = true;
          bestY = r.surfaceY;
          bestWaveScale = r.waveScale;
          bestTurbidity = r.turbidity;
          flowX = r.flowX;
          flowZ = r.flowZ;
          fromRegion = true;
        }
      }
    }

    if (!found) {
      out.inWater = false;
      out.surfaceY = -999;
      out.depth = 0;
      out.normalX = 0;
      out.normalY = 1;
      out.normalZ = 0;
      out.flowX = 0;
      out.flowY = 0;
      out.flowZ = 0;
      out.turbidity = 0;
      return out;
    }

    const waveY = evaluateWaveOffset(x, z, this.elapsedSec, bestWaveScale);
    const surfY = bestY + waveY;

    // Analytic gradient of wave surface for water normal
    const dhdx = Math.cos(x * 0.25 + this.elapsedSec * 1.4) * (0.045 * 0.25) * bestWaveScale;
    const dhdz = -Math.sin(z * 0.34 - this.elapsedSec * 1.9) * (0.035 * 0.34) * bestWaveScale;
    const invN = 1 / Math.hypot(-dhdx, 1, -dhdz);

    out.surfaceY = surfY;
    out.normalX = -dhdx * invN;
    out.normalY = invN;
    out.normalZ = -dhdz * invN;
    out.turbidity = bestTurbidity;

    if (fromRegion) {
      out.flowX = flowX;
      out.flowY = 0;
      out.flowZ = flowZ;
    } else {
      this.sampleRiverFlow(x, z, out);
    }

    const depth = surfY - y;
    out.depth = depth > 0 ? depth : 0;
    out.inWater = depth > 0;
    return out;
  }

  /**
   * Computes local bed-to-surface water column depth using a supplied terrain height query.
   */
  sampleColumnDepth(x: number, z: number, bedHeight: number, out: WaterSample): number {
    this.sampleAt(x, bedHeight, z, out);
    return out.depth;
  }
}

/**
 * Computes submerged vertical fraction (0..1) of a wheel spanning [centerY - r, centerY + r].
 */
export function computeWheelSubmergedFraction(centerY: number, radius: number, surfaceY: number): number {
  const bottomY = centerY - radius;
  if (surfaceY <= bottomY) return 0;
  const topY = centerY + radius;
  if (surfaceY >= topY) return 1;
  return (surfaceY - bottomY) / Math.max(0.05, 2 * radius);
}

/**
 * Computes submerged fraction (0..1) of a box-like buoyancy probe cell with vertical half-height.
 */
export function computeProbeSubmergedFraction(worldY: number, halfHeight: number, surfaceY: number): number {
  const bottomY = worldY - halfHeight;
  if (surfaceY <= bottomY) return 0;
  const topY = worldY + halfHeight;
  if (surfaceY >= topY) return 1;
  return (surfaceY - bottomY) / Math.max(0.05, 2 * halfHeight);
}
