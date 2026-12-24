import type { EnvironmentId } from '../config/GameConfig';
import type { SurfaceType } from '../physics/SurfaceManager';

/**
 * Deterministic seeded 2D value noise & fBM for natural terrain heightmaps.
 */
function hash2(ix: number, iz: number, seed: number): number {
  let n = ix * 374761393 + iz * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function noise2D(x: number, z: number, seed = 101): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function fbm2D(x: number, z: number, octaves = 4, seed = 101): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += noise2D(x * freq, z * freq, seed + i * 37) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / norm;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothRange(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface TerrainSample {
  height: number;
  surface: SurfaceType;
  trailFactor: number; // 0..1 proximity to dirt track
  mudFactor: number;
  riverFactor: number;
}

/**
 * Generates deterministic heightmaps and surface classifications for:
 *   - Green Wilderness (rolling forest hills, dirt loop, mud trail, shallow fordable river, mogul clearing)
 *   - Mountain Expedition (alpine valley, switchback climb, steep gravel pass, cliffs, summit ridge)
 */
export class TerrainGenerator {
  public readonly environmentId: EnvironmentId;
  public readonly worldSize: number;
  public readonly waterLevel: number;

  constructor(environmentId: EnvironmentId, worldSize = 384) {
    this.environmentId = environmentId;
    this.worldSize = worldSize;
    this.waterLevel = environmentId === 'wilderness' ? 0.62 : -20.0;
  }

  /**
   * Returns distance to the meandering river centerline in Green Wilderness.
   */
  public getRiverDist(x: number, z: number): number {
    if (this.environmentId !== 'wilderness') return 999;
    const riverCenterZ = -34 + Math.sin(x * 0.022) * 18 + Math.cos(x * 0.048) * 6;
    return Math.abs(z - riverCenterZ);
  }

  /**
   * Returns proximity (0..1) to the authored off-road driving trail.
   */
  public getTrailDist(x: number, z: number): number {
    if (this.environmentId === 'wilderness') {
      // Main loop: winds north through moguls, across the shallow river ford, into the muddy hollow, up the pine ridge, and back to camp
      const angle = Math.atan2(z + 24, x);
      const loopRadiusX = 76 + Math.sin(angle * 3) * 16;
      const loopRadiusZ = 78 + Math.cos(angle * 2) * 14;
      const nx = x / loopRadiusX;
      const nz = (z + 24) / loopRadiusZ;
      const distToLoop = Math.abs(Math.hypot(nx, nz) - 1) * 76;

      // Central north-south trail straight from spawn clearing (0, 26) across ford (0, -34) to north hill
      const distToCenter = Math.abs(x - Math.sin(z * 0.04) * 7);
      const inCenterZ = z > -98 && z < 55 ? 0 : Math.min(Math.abs(z - 55), Math.abs(z + 98));
      const dCenter = Math.hypot(distToCenter, inCenterZ);

      return Math.min(distToLoop, dCenter);
    } else {
      // Mountain Expedition: dramatic switchback climb from valley base (0, 128) up to summit plateau (-18, -112)
      const progress = clamp01((128 - z) / 240);
      const switchX = Math.sin(progress * Math.PI * 3.1) * 58 * (1 - progress * 0.35);
      return Math.abs(x - switchX);
    }
  }

  public getHeightAt(x: number, z: number): number {
    return this.sampleAt(x, z).height;
  }

  public getSurfaceAt(x: number, _y: number, z: number): SurfaceType {
    return this.sampleAt(x, z).surface;
  }

  public sampleAt(x: number, z: number): TerrainSample {
    const half = this.worldSize * 0.5;
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    // Natural surrounding mountain rim keeps players inside world without artificial walls
    const rimFactor = smoothRange(half - 58, half - 4, edgeDist);

    if (this.environmentId === 'wilderness') {
      const base = (fbm2D(x * 0.0085 + 12, z * 0.0085 - 7, 4, 211) - 0.42) * 14.5;
      const micro = (fbm2D(x * 0.045, z * 0.045, 3, 521) - 0.5) * 1.45;
      const ridge = Math.pow(fbm2D(x * 0.011 - 4, z * 0.011 + 8, 3, 811), 2.1) * 18.0;

      let h = Math.max(1.2, 2.4 + base + micro + ridge * smoothRange(38, 120, Math.hypot(x, z + 20)));

      // Flat sunlit spawn clearing around (0, 26)
      const dSpawn = Math.hypot(x, z - 26);
      const spawnFlat = 1 - smoothRange(10, 28, dSpawn);
      h = h * (1 - spawnFlat) + 2.8 * spawnFlat;

      // Subtle suspension test moguls just ahead of spawn at (16, 4) -> (-16, 4)
      if (Math.abs(x - 16) < 7 && Math.abs(z - 2) < 18) {
        const mogulMask = (1 - smoothRange(3.5, 7, Math.abs(x - 16))) * (1 - smoothRange(13, 18, Math.abs(z - 2)));
        const bump = Math.sin(z * 1.05 + (x > 16 ? 0.8 : -0.8)) * 0.48 + 0.14;
        h += bump * mogulMask;
      }

      // Shallow meandering river carved through valley
      const riverDist = this.getRiverDist(x, z);
      const riverMask = 1 - smoothRange(6.5, 16.5, riverDist);
      if (riverMask > 0) {
        // Gentle fordable riverbed right around x=0 so players can cross cleanly
        const fordBed = 0.02;
        h = h * (1 - riverMask) + fordBed * riverMask;
      }

      // Trail grading: smooths extreme bumps slightly along main track
      const trailDist = this.getTrailDist(x, z);
      const trailFactor = 1 - smoothRange(3.2, 7.6, trailDist);

      // Muddy trail hollow in the west loop near (-74, -18)
      const dMud1 = Math.hypot(x + 70, z + 10);
      const dMud2 = Math.hypot(x + 56, z - 26);
      const dMud3 = Math.hypot(x - 52, z - 12);
      const mudFactor = Math.max(
        1 - smoothRange(9, 21, dMud1),
        1 - smoothRange(8, 17, dMud2),
        1 - smoothRange(7, 15, dMud3),
      );
      h -= mudFactor * 0.55;

      // Surrounding forested ridge rim
      h += rimFactor * (22 + fbm2D(x * 0.025, z * 0.025, 3, 991) * 18);

      // Determine physical surface material at this coordinate
      let surface: SurfaceType = 'grass';
      if (h < this.waterLevel - 0.05) {
        surface = 'water';
      } else if (mudFactor > 0.36 || (riverDist < 12.5 && h < this.waterLevel + 0.65)) {
        surface = 'mud';
      } else if (trailFactor > 0.42) {
        surface = 'dirt';
      } else if (h > 14.5) {
        surface = 'rock';
      } else if (h > 10.5 && micro > 0.25) {
        surface = 'gravel';
      }

      return {
        height: h,
        surface,
        trailFactor,
        mudFactor,
        riverFactor: riverMask,
      };
    } else {
      // Mountain Expedition environment
      const progress = clamp01((128 - z) / 245);
      const baseSlope = progress * 34.0;
      const massifs = Math.pow(fbm2D(x * 0.011 + 21, z * 0.011 + 3, 5, 317), 1.65) * 38.0;
      const crags = (fbm2D(x * 0.042, z * 0.042, 3, 613) - 0.5) * 4.2;

      // Trail cuts a drivable shelf across steep slopes
      const trailDist = this.getTrailDist(x, z);
      const trailFactor = 1 - smoothRange(3.8, 9.5, trailDist);

      // Shelf baseline along the switchback climb
      const roadHeight = 2.5 + baseSlope + Math.sin(progress * Math.PI * 2.2) * 2.2;
      const rawMountain = 2.5 + baseSlope + (massifs - 11.0) * smoothRange(10, 48, trailDist) + crags;
      let h = rawMountain * (1 - trailFactor * 0.88) + roadHeight * (trailFactor * 0.88);

      // Flat base camp plateau near (0, 118)
      const dCamp = Math.hypot(x, z - 118);
      const campFlat = 1 - smoothRange(12, 26, dCamp);
      h = h * (1 - campFlat) + 3.2 * campFlat;

      // Summit lookout plateau near (-18, -112)
      const dSummit = Math.hypot(x + 18, z + 112);
      const summitFlat = 1 - smoothRange(10, 24, dSummit);
      h = h * (1 - summitFlat) + 36.2 * summitFlat;

      // High dramatic perimeter cliffs
      h += rimFactor * (34 + fbm2D(x * 0.022, z * 0.022, 4, 773) * 24);

      let surface: SurfaceType = 'rock';
      if (trailFactor > 0.45) {
        surface = progress > 0.58 ? 'gravel' : 'dirt';
      } else if (h < 10.5 && crags < 0.6) {
        surface = 'grass';
      } else if (h > 22) {
        surface = 'rock';
      } else {
        surface = 'gravel';
      }

      return {
        height: h,
        surface,
        trailFactor,
        mudFactor: 0,
        riverFactor: 0,
      };
    }
  }

  public getNormalAt(x: number, z: number, out = { x: 0, y: 1, z: 0 }): { x: number; y: number; z: number } {
    const eps = 0.6;
    const hL = this.getHeightAt(x - eps, z);
    const hR = this.getHeightAt(x + eps, z);
    const hD = this.getHeightAt(x, z - eps);
    const hU = this.getHeightAt(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const inv = 1 / Math.hypot(nx, ny, nz);
    out.x = nx * inv;
    out.y = ny * inv;
    out.z = nz * inv;
    return out;
  }

  public getSpawnPoint(): { x: number; y: number; z: number; yaw: number } {
    if (this.environmentId === 'wilderness') {
      const y = this.getHeightAt(0, 26);
      return { x: 0, y: y + 1.45, z: 26, yaw: 0 };
    }
    const y = this.getHeightAt(0, 118);
    return { x: 0, y: y + 1.45, z: 118, yaw: 0 };
  }
}
