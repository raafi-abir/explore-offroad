import type { SurfaceType } from '../physics/SurfaceManager';

export type DeformationQuality = 'low' | 'medium' | 'high';

export interface DeformationQualityConfig {
  /** Number of grid cells per chunk side (exact multiple of base terrain quads per chunk = 10) */
  cellsPerChunk: number;
  /** World-space spacing between adjacent vertices inside a deformed chunk (meters) */
  cellSize: number;
  /** Maximum active GPU chunk meshes kept resident before recycling farthest meshes (sim data always persists) */
  maxRenderChunks: number;
  /** Max wheel stamps processed per render frame */
  maxStampsPerFlush: number;
}

/**
 * World is 384x384 m with 160x160 base terrain segments (2.4 m/quad).
 * Using 16x16 chunks of 24 m x 24 m aligns EVERY chunk edge directly to a base terrain row/column
 * (24 m = 10 base quads), and every quality cell count (40, 60, 80) is an exact multiple of 10!
 */
export const DEFORM_WORLD_SIZE = 384;
export const DEFORM_CHUNK_SIZE = 24;
export const DEFORM_CHUNKS_PER_SIDE = 16; // 16 * 24 = 384

export const DEFORMATION_QUALITY_CONFIGS: Record<DeformationQuality, DeformationQualityConfig> = {
  low: {
    cellsPerChunk: 40, // 0.60 m spacing, 1681 verts/chunk
    cellSize: DEFORM_CHUNK_SIZE / 40,
    maxRenderChunks: 28,
    maxStampsPerFlush: 32,
  },
  medium: {
    cellsPerChunk: 60, // 0.40 m spacing, 3721 verts/chunk
    cellSize: DEFORM_CHUNK_SIZE / 60,
    maxRenderChunks: 64,
    maxStampsPerFlush: 48,
  },
  high: {
    cellsPerChunk: 80, // 0.30 m spacing, 6561 verts/chunk
    cellSize: DEFORM_CHUNK_SIZE / 80,
    maxRenderChunks: 112,
    maxStampsPerFlush: 64,
  },
};

export interface SurfaceDeformProfile {
  id: number;
  /** Maximum rut depression depth (m, positive magnitude) dry */
  maxDepth: number;
  /** Extra max depth multiplier when ground wetness = 1.0 */
  wetDepthBonus: number;
  /** Base excavation rate per wheel load/travel unit */
  softness: number;
  /** Extra sensitivity to longitudinal/lateral tire slip */
  slipFactor: number;
  /** Sidewall displaced berm height ratio (0 = pure compaction, >0 = mud/dirt ridge push-up) */
  bermRatio: number;
  /** Width multiplier on tire contact patch footprint */
  radiusScale: number;
  /** Max static sink under stationary loaded wheel (m) */
  staticMaxDepth: number;
  /** Static creep rate when wheel is stationary under load */
  staticRate: number;
  /** Slow natural recovery rate (1/sec, 0 = fully persistent) */
  recoveryRate: number;
  /** Visual darkening factor inside compacted ruts (0..1) */
  darkenStrength: number;
  /** Extra roughness shift inside compacted rut (negative = wetter/shinier mud) */
  wetSheen: number;
}

export const SURFACE_TO_ID: Record<SurfaceType, number> = {
  dirt: 1,
  mud: 2,
  grass: 3,
  gravel: 4,
  rock: 5,
  water: 6,
  ramp: 7,
};

export const ID_TO_SURFACE: Record<number, SurfaceType> = {
  0: 'dirt',
  1: 'dirt',
  2: 'mud',
  3: 'grass',
  4: 'gravel',
  5: 'rock',
  6: 'water',
  7: 'ramp',
};

export const SURFACE_DEFORM_PROFILES: Record<SurfaceType, SurfaceDeformProfile> = {
  mud: {
    id: 2,
    maxDepth: 0.28,
    wetDepthBonus: 0.32,
    softness: 1.05,
    slipFactor: 1.35,
    bermRatio: 0.42,
    radiusScale: 1.48,
    staticMaxDepth: 0.058,
    staticRate: 0.032,
    recoveryRate: 0.0, // persistent mud ruts
    darkenStrength: 0.46,
    wetSheen: 0.85,
  },
  dirt: {
    id: 1,
    maxDepth: 0.145,
    wetDepthBonus: 0.42,
    softness: 0.56,
    slipFactor: 0.95,
    bermRatio: 0.28,
    radiusScale: 1.28,
    staticMaxDepth: 0.014,
    staticRate: 0.008,
    recoveryRate: 0.0, // persistent soft dirt ruts
    darkenStrength: 0.34,
    wetSheen: 0.32,
  },
  gravel: {
    id: 4,
    maxDepth: 0.048,
    wetDepthBonus: 0.15,
    softness: 0.28,
    slipFactor: 0.72,
    bermRatio: 0.34,
    radiusScale: 1.22,
    staticMaxDepth: 0.003,
    staticRate: 0.002,
    recoveryRate: 0.0005, // very slow settling
    darkenStrength: 0.20,
    wetSheen: 0.08,
  },
  grass: {
    id: 3,
    maxDepth: 0.045,
    wetDepthBonus: 0.45,
    softness: 0.32,
    slipFactor: 0.85,
    bermRatio: 0.12,
    radiusScale: 1.24,
    staticMaxDepth: 0.005,
    staticRate: 0.004,
    recoveryRate: 0.0008, // grass slowly springs slightly back over long time
    darkenStrength: 0.28,
    wetSheen: 0.10,
  },
  rock: {
    id: 5,
    maxDepth: 0,
    wetDepthBonus: 0,
    softness: 0,
    slipFactor: 0,
    bermRatio: 0,
    radiusScale: 1.0,
    staticMaxDepth: 0,
    staticRate: 0,
    recoveryRate: 0,
    darkenStrength: 0,
    wetSheen: 0,
  },
  water: {
    id: 6,
    maxDepth: 0,
    wetDepthBonus: 0,
    softness: 0,
    slipFactor: 0,
    bermRatio: 0,
    radiusScale: 1.0,
    staticMaxDepth: 0,
    staticRate: 0,
    recoveryRate: 0,
    darkenStrength: 0,
    wetSheen: 0,
  },
  ramp: {
    id: 7,
    maxDepth: 0,
    wetDepthBonus: 0,
    softness: 0,
    slipFactor: 0,
    bermRatio: 0,
    radiusScale: 1.0,
    staticMaxDepth: 0,
    staticRate: 0,
    recoveryRate: 0,
    darkenStrength: 0,
    wetSheen: 0,
  },
};

export interface DirtyRect {
  minIx: number;
  maxIx: number;
  minIz: number;
  maxIz: number;
}

export interface DeformChunkData {
  cx: number;
  cz: number;
  key: number;
  cells: number; // segments per side
  stride: number; // vertices per side = cells + 1
  worldMinX: number;
  worldMinZ: number;
  /** Signed vertical offset: negative = rut trench, positive = raised displaced berm (m) */
  heightOffset: Float32Array;
  /** Pure positive rut depth magnitude (0..maxDepth) */
  rutDepth: Float32Array;
  /** 0..1 compaction / grass flattening / surface disturbance */
  compaction: Float32Array;
  /** Dominant surface type ID for tinting & wet sheen */
  surfaceId: Uint8Array;
  /** Tracks whether chunk has any non-zero deformation yet */
  hasDeformation: boolean;
  /** Dirty vertex rect awaiting GPU buffer upload */
  dirty: boolean;
  dirtyRect: DirtyRect;
  /** Tracks monotonically increasing version for renderer sync */
  version: number;
  /** Last elapsed time this chunk was touched (for LRU render cache if needed) */
  lastTouchedTime: number;
  /** Last known maximum rut depth in this chunk (for stats/diagnostics) */
  maxDepthSample: number;
}

export interface WheelStampInput {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  width: number;
  radius: number;
  normalForceN: number;
  wheelSpeedMs: number;
  slipMag: number;
  surface: SurfaceType;
  dt: number;
}

// Pre-allocated flat ring buffer stride: 11 floats per stamp (zero GC in 120 Hz physics loop!)
const STAMP_STRIDE = 11;
const STAMP_QUEUE_CAPACITY = 256;

/**
 * Pure simulation height-offset field for persistent dynamic terrain deformation.
 * Zero Three.js or DOM dependencies so it executes seamlessly inside both the game
 * runtime and headless Node/Rapier tests.
 */
export class TerrainDeformationField {
  public quality: DeformationQuality;
  public config: DeformationQualityConfig;
  public readonly worldSize = DEFORM_WORLD_SIZE;
  public readonly halfWorld = DEFORM_WORLD_SIZE * 0.5;
  public readonly chunkSize = DEFORM_CHUNK_SIZE;
  public readonly chunksPerSide = DEFORM_CHUNKS_PER_SIDE;

  private chunks = new Map<number, DeformChunkData>();
  private wetness = 0;
  private elapsedSec = 0;

  // Zero-GC ring queue filled from 120 Hz physics and drained once per frame
  private stampQueue = new Float32Array(STAMP_QUEUE_CAPACITY * STAMP_STRIDE);
  private qHead = 0;
  private qTail = 0;
  private qCount = 0;

  // Listeners notified when a new chunk activates or changes
  public onChunkActivated?: (chunk: DeformChunkData) => void;

  // Diagnostic metrics
  public lastFlushMs = 0;
  public lastStampsProcessed = 0;
  public totalStampsApplied = 0;
  public lastDeformAmount = 0;
  public maxObservedDepth = 0;

  constructor(quality: DeformationQuality = 'medium') {
    this.quality = quality;
    this.config = DEFORMATION_QUALITY_CONFIGS[quality];
  }

  get activeChunkCount(): number {
    return this.chunks.size;
  }

  getChunks(): IterableIterator<DeformChunkData> {
    return this.chunks.values();
  }

  getChunk(cx: number, cz: number): DeformChunkData | undefined {
    if (cx < 0 || cz < 0 || cx >= this.chunksPerSide || cz >= this.chunksPerSide) return undefined;
    return this.chunks.get(cz * this.chunksPerSide + cx);
  }

  getChunkKey(cx: number, cz: number): number {
    return cz * this.chunksPerSide + cx;
  }

  setWetness(wetness: number): void {
    this.wetness = wetness < 0 ? 0 : wetness > 1 ? 1 : wetness;
  }

  getWetness(): number {
    return this.wetness;
  }

  setQuality(quality: DeformationQuality): boolean {
    if (this.quality === quality) return false;
    this.quality = quality;
    this.config = DEFORMATION_QUALITY_CONFIGS[quality];
    const targetCells = this.config.cellsPerChunk;
    for (const [key, old] of this.chunks) {
      if (old.cells === targetCells) continue;
      this.chunks.set(key, this.resampleChunk(old, targetCells));
    }
    return true;
  }

  private resampleChunk(old: DeformChunkData, newCells: number): DeformChunkData {
    const newStride = newCells + 1;
    const count = newStride * newStride;
    const heightOffset = new Float32Array(count);
    const rutDepth = new Float32Array(count);
    const compaction = new Float32Array(count);
    const surfaceId = new Uint8Array(count);

    const oldCells = old.cells;
    const oldStride = old.stride;
    const ratio = oldCells / newCells;

    for (let iz = 0; iz <= newCells; iz++) {
      const fz = (iz / newCells) * oldCells;
      const iz0 = Math.min(oldCells - 1, Math.floor(fz));
      const tz = fz - iz0;
      const r0 = iz0 * oldStride;
      const r1 = r0 + oldStride;

      for (let ix = 0; ix <= newCells; ix++) {
        const fx = (ix / newCells) * oldCells;
        const ix0 = Math.min(oldCells - 1, Math.floor(fx));
        const tx = fx - ix0;

        const aH = old.heightOffset[r0 + ix0] + (old.heightOffset[r0 + ix0 + 1] - old.heightOffset[r0 + ix0]) * tx;
        const bH = old.heightOffset[r1 + ix0] + (old.heightOffset[r1 + ix0 + 1] - old.heightOffset[r1 + ix0]) * tx;
        let outH = aH + (bH - aH) * tz;

        const aD = old.rutDepth[r0 + ix0] + (old.rutDepth[r0 + ix0 + 1] - old.rutDepth[r0 + ix0]) * tx;
        const bD = old.rutDepth[r1 + ix0] + (old.rutDepth[r1 + ix0 + 1] - old.rutDepth[r1 + ix0]) * tx;
        let outD = aD + (bD - aD) * tz;

        const aC = old.compaction[r0 + ix0] + (old.compaction[r0 + ix0 + 1] - old.compaction[r0 + ix0]) * tx;
        const bC = old.compaction[r1 + ix0] + (old.compaction[r1 + ix0 + 1] - old.compaction[r1 + ix0]) * tx;
        let outC = aC + (bC - aC) * tz;

        // Preserve sharp wheel rut peaks when switching between chunk resolutions
        const win = Math.max(1, Math.ceil(ratio * 0.75));
        const xMin = Math.max(0, Math.floor(fx) - win + 1);
        const xMax = Math.min(oldCells, Math.ceil(fx) + win - 1);
        const zMin = Math.max(0, Math.floor(fz) - win + 1);
        const zMax = Math.min(oldCells, Math.ceil(fz) + win - 1);
        let peakD = outD;
        let peakH = outH;
        let peakC = outC;
        for (let sz = zMin; sz <= zMax; sz++) {
          const sr = sz * oldStride;
          for (let sx = xMin; sx <= xMax; sx++) {
            const si = sr + sx;
            if (old.rutDepth[si] > peakD) peakD = old.rutDepth[si];
            if (Math.abs(old.heightOffset[si]) > Math.abs(peakH)) peakH = old.heightOffset[si];
            if (old.compaction[si] > peakC) peakC = old.compaction[si];
          }
        }
        const preserveW = ratio >= 1 ? 0.85 : 0.72;
        outD = outD * (1 - preserveW) + peakD * preserveW;
        outH = outH * (1 - preserveW) + peakH * preserveW;
        outC = outC * (1 - preserveW) + peakC * preserveW;

        const idx = iz * newStride + ix;
        heightOffset[idx] = outH;
        rutDepth[idx] = outD;
        compaction[idx] = outC;
        const nearX = Math.min(oldCells, Math.round(fx));
        const nearZ = Math.min(oldCells, Math.round(fz));
        surfaceId[idx] = old.surfaceId[nearZ * oldStride + nearX];
      }
    }

    return {
      cx: old.cx,
      cz: old.cz,
      key: old.key,
      cells: newCells,
      stride: newStride,
      worldMinX: old.worldMinX,
      worldMinZ: old.worldMinZ,
      heightOffset,
      rutDepth,
      compaction,
      surfaceId,
      hasDeformation: old.hasDeformation,
      dirty: true,
      dirtyRect: { minIx: 0, maxIx: newCells, minIz: 0, maxIz: newCells },
      version: old.version + 1,
      lastTouchedTime: old.lastTouchedTime,
      maxDepthSample: old.maxDepthSample,
    };
  }

  clear(): void {
    this.chunks.clear();
    this.qHead = 0;
    this.qTail = 0;
    this.qCount = 0;
    this.lastFlushMs = 0;
    this.lastStampsProcessed = 0;
    this.totalStampsApplied = 0;
    this.lastDeformAmount = 0;
    this.maxObservedDepth = 0;
  }

  clearQueue(): void {
    this.qHead = 0;
    this.qTail = 0;
    this.qCount = 0;
  }

  /**
   * Called from 120 Hz physics loop. Performs zero allocations and returns immediately
   * if the surface cannot deform (rock/water/ramp) or load is negligible.
   */
  enqueueWheelStamp(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    width: number,
    radius: number,
    normalForceN: number,
    wheelSpeedMs: number,
    slipMag: number,
    surface: SurfaceType,
    dt: number,
  ): void {
    if (normalForceN < 180) return;
    const profile = SURFACE_DEFORM_PROFILES[surface];
    if (!profile || profile.maxDepth <= 0) return;

    // Out-of-bounds safety
    if (x < -this.halfWorld + 0.5 || x > this.halfWorld - 0.5 || z < -this.halfWorld + 0.5 || z > this.halfWorld - 0.5) {
      return;
    }

    // Ring buffer overwrite oldest if saturated
    if (this.qCount >= STAMP_QUEUE_CAPACITY) {
      this.qTail = (this.qTail + 1) % STAMP_QUEUE_CAPACITY;
      this.qCount--;
    }

    const base = this.qHead * STAMP_STRIDE;
    const q = this.stampQueue;
    q[base] = x;
    q[base + 1] = z;
    q[base + 2] = dirX;
    q[base + 3] = dirZ;
    q[base + 4] = width;
    q[base + 5] = radius;
    q[base + 6] = normalForceN;
    q[base + 7] = wheelSpeedMs;
    q[base + 8] = slipMag;
    q[base + 9] = profile.id;
    q[base + 10] = dt;

    this.qHead = (this.qHead + 1) % STAMP_QUEUE_CAPACITY;
    this.qCount++;
  }

  /**
   * Drains queued wheel stamps into sparse chunk arrays and updates dirty rects.
   * Called once per rendered frame (never blocks the 120 Hz physics loop).
   */
  flushQueue(frameDt = 0.016, maxStamps = this.config.maxStampsPerFlush): number {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.elapsedSec += frameDt;
    const q = this.stampQueue;

    // Drain up to maxStamps, or if backlog builds up keep newest by coalescing
    let processed = 0;
    let peakDeform = 0;
    const limit = Math.min(this.qCount, maxStamps);

    while (processed < limit) {
      const base = this.qTail * STAMP_STRIDE;
      this.qTail = (this.qTail + 1) % STAMP_QUEUE_CAPACITY;
      this.qCount--;

      const surf = ID_TO_SURFACE[q[base + 9] | 0] ?? 'dirt';
      const amt = this.applyStamp({
        x: q[base],
        z: q[base + 1],
        dirX: q[base + 2],
        dirZ: q[base + 3],
        width: q[base + 4],
        radius: q[base + 5],
        normalForceN: q[base + 6],
        wheelSpeedMs: q[base + 7],
        slipMag: q[base + 8],
        surface: surf,
        dt: q[base + 10],
      });
      if (amt > peakDeform) peakDeform = amt;
      processed++;
    }

    // Keep queue bounded if paused or slow GPU
    if (this.qCount > STAMP_QUEUE_CAPACITY * 0.75) {
      const drop = this.qCount - Math.floor(STAMP_QUEUE_CAPACITY * 0.5);
      this.qTail = (this.qTail + drop) % STAMP_QUEUE_CAPACITY;
      this.qCount -= drop;
    }

    this.lastStampsProcessed = processed;
    this.totalStampsApplied += processed;
    this.lastDeformAmount = peakDeform;
    if (typeof performance !== 'undefined') {
      this.lastFlushMs = performance.now() - t0;
    }
    return processed;
  }

  /**
   * Immediately applies one physical wheel deformation stamp across all overlapping chunks.
   * Returns the maximum vertical height delta applied (m) for particle/audio coupling.
   */
  applyStamp(stamp: WheelStampInput): number {
    const profile = SURFACE_DEFORM_PROFILES[stamp.surface];
    if (!profile || profile.maxDepth <= 0) return 0;
    if (stamp.normalForceN < 180 || stamp.dt <= 0) return 0;

    // Normalize wheel heading direction
    const dLen = Math.hypot(stamp.dirX, stamp.dirZ);
    const fx = dLen > 1e-4 ? stamp.dirX / dLen : 0;
    const fz = dLen > 1e-4 ? stamp.dirZ / dLen : -1;
    // Right vector in XZ plane
    const rx = -fz;
    const rz = fx;

    // Tire contact footprint (slightly widened by soft-soil displacement)
    const halfWidth = Math.max(0.24, stamp.width * 0.55) * profile.radiusScale;
    const halfLength = Math.max(0.28, stamp.radius * 0.62) * Math.min(1.3, profile.radiusScale);
    // Outer radius includes displaced mud/dirt berm shoulder ring
    const outerWidth = halfWidth * 2.15;
    const outerLength = halfLength * 1.45;
    const worldRadius = Math.max(outerWidth, outerLength) + 0.1;

    // Compute load factor scaled against a typical SUV corner (~6000 N); heavy Titan 6x6 (~9500-14000 N/wheel) sinks noticeably deeper
    const loadNorm = Math.min(2.4, stamp.normalForceN / 5200);
    const wetScale = 1 + profile.wetDepthBonus * this.wetness;
    const maxDepth = profile.maxDepth * wetScale * (0.76 + 0.24 * Math.min(1.6, loadNorm));
    const clampedSlip = Math.min(3.5, Math.abs(stamp.slipMag));

    // Distinguish rolling/spinning excavation vs stationary static load settling
    const isMoving = stamp.wheelSpeedMs > 0.18 || clampedSlip > 0.15;
    let deltaBudget: number;
    if (isMoving) {
      const travelFactor = Math.min(2.6, 0.35 + stamp.wheelSpeedMs * 0.18);
      const slipBoost = 1 + clampedSlip * profile.slipFactor * 1.25;
      deltaBudget = profile.softness * loadNorm * travelFactor * slipBoost * stamp.dt * 0.72;
    } else {
      // Stationary wheel under load gently settles up to staticMaxDepth (capped cleanly)
      deltaBudget = profile.staticRate * loadNorm * wetScale * stamp.dt;
    }
    if (deltaBudget <= 1e-6) return 0;

    // Determine all chunks touched by the outer berm footprint
    const minCx = Math.max(0, Math.floor((stamp.x - worldRadius + this.halfWorld) / this.chunkSize));
    const maxCx = Math.min(this.chunksPerSide - 1, Math.floor((stamp.x + worldRadius + this.halfWorld) / this.chunkSize));
    const minCz = Math.max(0, Math.floor((stamp.z - worldRadius + this.halfWorld) / this.chunkSize));
    const maxCz = Math.min(this.chunksPerSide - 1, Math.floor((stamp.z + worldRadius + this.halfWorld) / this.chunkSize));

    let maxDelta = 0;

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const chunk = this.getOrCreateChunk(cx, cz);
        chunk.lastTouchedTime = this.elapsedSec;

        const cells = chunk.cells;
        const stride = chunk.stride;
        const cellSize = this.chunkSize / cells;

        const minIx = Math.max(0, Math.floor((stamp.x - worldRadius - chunk.worldMinX) / cellSize));
        const maxIx = Math.min(cells, Math.ceil((stamp.x + worldRadius - chunk.worldMinX) / cellSize));
        const minIz = Math.max(0, Math.floor((stamp.z - worldRadius - chunk.worldMinZ) / cellSize));
        const maxIz = Math.min(cells, Math.ceil((stamp.z + worldRadius - chunk.worldMinZ) / cellSize));

        let modified = false;

        for (let iz = minIz; iz <= maxIz; iz++) {
          const wz = chunk.worldMinZ + iz * cellSize;
          const dz = wz - stamp.z;
          const rowOff = iz * stride;

          for (let ix = minIx; ix <= maxIx; ix++) {
            const wx = chunk.worldMinX + ix * cellSize;
            const dx = wx - stamp.x;

            // Transform into wheel-local coordinates (u = lateral across tire, v = longitudinal along travel)
            const u = Math.abs(dx * rx + dz * rz);
            const v = Math.abs(dx * fx + dz * fz);
            if (u > outerWidth || v > outerLength) continue;

            const idx = rowOff + ix;
            const nu = u / halfWidth;
            const nv = v / halfLength;
            const longFalloff = nv >= 1.45 ? 0 : nv <= 0.65 ? 1 : 1 - smoothstep01((nv - 0.65) / 0.8);
            if (longFalloff <= 0) continue;

            if (nu < 1.05) {
              // Inside tire tread footprint -> compact & excavate rut downward
              const treadShape = 1 - smoothstep01(Math.max(0, (nu - 0.48) / 0.57));
              const shape = treadShape * longFalloff;
              if (shape <= 0.002) continue;

              const currentDepth = chunk.rutDepth[idx];
              const targetCap = isMoving ? maxDepth : Math.min(maxDepth, profile.staticMaxDepth * Math.min(1.6, loadNorm));
              if (currentDepth >= targetCap) {
                // Still allow compaction/disturbance update for visual tire scuff
                const nextComp = Math.min(1, chunk.compaction[idx] + shape * 0.25 * stamp.dt * 8);
                if (nextComp !== chunk.compaction[idx]) {
                  chunk.compaction[idx] = nextComp;
                  chunk.surfaceId[idx] = profile.id;
                  modified = true;
                }
                continue;
              }

              // Progressive soil compaction resistance: first pass cuts deep, repeat passes deepen with diminishing rate
              const remainingFrac = 1 - currentDepth / Math.max(0.01, targetCap);
              const cut = Math.min(targetCap - currentDepth, deltaBudget * shape * (0.28 + 0.72 * remainingFrac));
              if (cut <= 1e-6) continue;

              const newDepth = currentDepth + cut;
              chunk.rutDepth[idx] = newDepth;
              // Subtract from heightOffset (if a berm existed here from an earlier pass, rut presses it down first!)
              const newOffset = Math.max(-maxDepth, chunk.heightOffset[idx] - cut);
              chunk.heightOffset[idx] = newOffset;

              const compGain = (cut / Math.max(0.03, maxDepth * 0.45)) + (clampedSlip * 0.04 * shape * stamp.dt * 12);
              chunk.compaction[idx] = Math.min(1, chunk.compaction[idx] + compGain);
              chunk.surfaceId[idx] = profile.id;

              if (newDepth > chunk.maxDepthSample) chunk.maxDepthSample = newDepth;
              if (newDepth > this.maxObservedDepth) this.maxObservedDepth = newDepth;
              if (cut > maxDelta) maxDelta = cut;
              modified = true;
            } else if (profile.bermRatio > 0 && isMoving) {
              // Sidewall berm ridge -> displaced mud/dirt piles gently outward (mass conservation!)
              const bT = (nu - 1.05) / 1.1; // 0..1 across berm zone
              if (bT >= 1) continue;
              const bermBell = Math.sin(bT * Math.PI);
              const shape = bermBell * bermBell * longFalloff;
              if (shape <= 0.005) continue;

              const maxBerm = maxDepth * profile.bermRatio * (0.85 + Math.min(0.65, clampedSlip * 0.25));
              const currentH = chunk.heightOffset[idx];
              if (currentH >= maxBerm) continue;

              const push = Math.min(
                maxBerm - currentH,
                deltaBudget * profile.bermRatio * (0.9 + clampedSlip * 0.4) * shape * 0.85,
              );
              if (push <= 1e-6) continue;

              chunk.heightOffset[idx] = currentH + push;
              chunk.compaction[idx] = Math.min(1, chunk.compaction[idx] + push * 2.2);
              if (chunk.surfaceId[idx] === 0) chunk.surfaceId[idx] = profile.id;
              modified = true;
            }
          }
        }

        if (modified) {
          chunk.hasDeformation = true;
          chunk.version++;
          if (!chunk.dirty) {
            chunk.dirty = true;
            chunk.dirtyRect.minIx = minIx;
            chunk.dirtyRect.maxIx = maxIx;
            chunk.dirtyRect.minIz = minIz;
            chunk.dirtyRect.maxIz = maxIz;
          } else {
            if (minIx < chunk.dirtyRect.minIx) chunk.dirtyRect.minIx = minIx;
            if (maxIx > chunk.dirtyRect.maxIx) chunk.dirtyRect.maxIx = maxIx;
            if (minIz < chunk.dirtyRect.minIz) chunk.dirtyRect.minIz = minIz;
            if (maxIz > chunk.dirtyRect.maxIz) chunk.dirtyRect.maxIz = maxIz;
          }
        }
      }
    }

    return maxDelta;
  }

  private getOrCreateChunk(cx: number, cz: number): DeformChunkData {
    const key = cz * this.chunksPerSide + cx;
    let chunk = this.chunks.get(key);
    if (chunk) return chunk;

    const cells = this.config.cellsPerChunk;
    const stride = cells + 1;
    const count = stride * stride;

    chunk = {
      cx,
      cz,
      key,
      cells,
      stride,
      worldMinX: -this.halfWorld + cx * this.chunkSize,
      worldMinZ: -this.halfWorld + cz * this.chunkSize,
      heightOffset: new Float32Array(count),
      rutDepth: new Float32Array(count),
      compaction: new Float32Array(count),
      surfaceId: new Uint8Array(count),
      hasDeformation: false,
      dirty: false,
      dirtyRect: { minIx: 0, maxIx: cells, minIz: 0, maxIz: cells },
      version: 0,
      lastTouchedTime: this.elapsedSec,
      maxDepthSample: 0,
    };

    this.chunks.set(key, chunk);
    this.onChunkActivated?.(chunk);
    return chunk;
  }

  /**
   * Bilinearly samples the exact deformed height offset (m) at world position (wx, wz).
   * Returns 0 immediately if the chunk has never been touched — O(1) lookup, zero allocations.
   */
  getHeightOffsetAt(wx: number, wz: number): number {
    const fx = (wx + this.halfWorld) / this.chunkSize;
    const fz = (wz + this.halfWorld) / this.chunkSize;
    const cx = Math.floor(fx);
    const cz = Math.floor(fz);
    if (cx < 0 || cz < 0 || cx >= this.chunksPerSide || cz >= this.chunksPerSide) return 0;

    const chunk = this.chunks.get(cz * this.chunksPerSide + cx);
    if (!chunk || !chunk.hasDeformation) return 0;

    const cells = chunk.cells;
    const stride = chunk.stride;
    const cellSize = this.chunkSize / cells;

    const lx = Math.max(0, Math.min(cells, (wx - chunk.worldMinX) / cellSize));
    const lz = Math.max(0, Math.min(cells, (wz - chunk.worldMinZ) / cellSize));
    const ix0 = Math.min(cells - 1, Math.floor(lx));
    const iz0 = Math.min(cells - 1, Math.floor(lz));
    const tx = lx - ix0;
    const tz = lz - iz0;

    const h = chunk.heightOffset;
    const row0 = iz0 * stride;
    const row1 = row0 + stride;
    const h00 = h[row0 + ix0];
    const h10 = h[row0 + ix0 + 1];
    const h01 = h[row1 + ix0];
    const h11 = h[row1 + ix0 + 1];

    const a = h00 + (h10 - h00) * tx;
    const b = h01 + (h11 - h01) * tx;
    return a + (b - a) * tz;
  }

  /**
   * Bilinearly samples pure rut depth magnitude (0..maxDepth) at world (wx, wz).
   */
  getRutDepthAt(wx: number, wz: number): number {
    const cx = Math.floor((wx + this.halfWorld) / this.chunkSize);
    const cz = Math.floor((wz + this.halfWorld) / this.chunkSize);
    if (cx < 0 || cz < 0 || cx >= this.chunksPerSide || cz >= this.chunksPerSide) return 0;

    const chunk = this.chunks.get(cz * this.chunksPerSide + cx);
    if (!chunk || !chunk.hasDeformation) return 0;

    const cells = chunk.cells;
    const stride = chunk.stride;
    const cellSize = this.chunkSize / cells;
    const lx = Math.max(0, Math.min(cells, (wx - chunk.worldMinX) / cellSize));
    const lz = Math.max(0, Math.min(cells, (wz - chunk.worldMinZ) / cellSize));
    const ix0 = Math.min(cells - 1, Math.floor(lx));
    const iz0 = Math.min(cells - 1, Math.floor(lz));
    const tx = lx - ix0;
    const tz = lz - iz0;

    const d = chunk.rutDepth;
    const row0 = iz0 * stride;
    const row1 = row0 + stride;
    const a = d[row0 + ix0] + (d[row0 + ix0 + 1] - d[row0 + ix0]) * tx;
    const b = d[row1 + ix0] + (d[row1 + ix0 + 1] - d[row1 + ix0]) * tx;
    return a + (b - a) * tz;
  }

  /**
   * Computes local surface slope gradient contribution from ruts/berms so vehicles tilt naturally
   * when one tire drops into a trench while another rides the shoulder.
   */
  getNormalOffsetAt(wx: number, wz: number, out = { nx: 0, nz: 0 }): { nx: number; nz: number } {
    const eps = this.config.cellSize * 0.9;
    const hL = this.getHeightOffsetAt(wx - eps, wz);
    const hR = this.getHeightOffsetAt(wx + eps, wz);
    const hD = this.getHeightOffsetAt(wx, wz - eps);
    const hU = this.getHeightOffsetAt(wx, wz + eps);
    out.nx = (hL - hR) / (2 * eps);
    out.nz = (hD - hU) / (2 * eps);
    return out;
  }

  /**
   * Exact grid-vertex height lookup that seamlessly spans adjacent active chunks so
   * edge vertices & normals match across chunk boundaries down to float precision.
   */
  sampleVertexOffsetSeamless(wx: number, wz: number): number {
    return this.getHeightOffsetAt(wx, wz);
  }
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}
