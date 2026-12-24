import {
  DEFORM_CHUNKS_PER_SIDE,
  DEFORM_CHUNK_SIZE,
  DEFORM_WORLD_SIZE,
  type TerrainDeformationField,
} from './TerrainDeformationField';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type RAPIER from '@dimforge/rapier3d-compat';

interface CollisionChunkEntry {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  segments: number;
  lastVersion: number;
  lastMaxDepth: number;
}

/**
 * Maintains localized 24x24 m Rapier heightfield colliders on the TERRAIN_COLLISION
 * layer so vehicle chassis rigid bodies (underbody, bumpers, rockers, roof) physically
 * collide against excavated terrain instead of the un-excavated base trimesh.
 *
 * Performance:
 * - Untouched chunks use lightweight 10x10 heightfields matching the base terrain grid (2.4 m spacing).
 * - Deformed chunks upgrade to 16x16 (1.5 m spacing) lazily on demand, batched outside the 120 Hz
 *   physics step (at most `maxRebuildsPerFrame` chunk swaps per frame).
 */
export class TerrainCollisionManager {
  private readonly chunks = new Map<number, CollisionChunkEntry>();
  private readonly dirtyQueue = new Set<number>();
  private baseHeightFn: ((x: number, z: number) => number) | null = null;
  private readonly baseSegments = 10; // exact match with 10x10 base quads per 24 m chunk
  private readonly deformedSegments = 16; // 1.5 m collision spacing inside active deformed chunks
  private readonly baseHeightsBuf = new Float32Array((10 + 1) * (10 + 1));
  private readonly deformHeightsBuf = new Float32Array((16 + 1) * (16 + 1));
  private rebuildCooldown = 0;

  // Diagnostics for F3 overlay
  public totalRebuilds = 0;
  public lastRebuildMs = 0;
  public deformedCollisionChunks = 0;

  constructor(
    private readonly physics: PhysicsWorld,
    private readonly deformation: TerrainDeformationField,
  ) {}

  get activeChunkCount(): number {
    return this.chunks.size;
  }

  /**
   * Builds the initial 16x16 grid of lightweight untouched Rapier chunk heightfields.
   */
  buildAll(baseHeightFn: (x: number, z: number) => number): void {
    this.clear();
    this.baseHeightFn = baseHeightFn;

    const half = DEFORM_WORLD_SIZE * 0.5;
    for (let cz = 0; cz < DEFORM_CHUNKS_PER_SIDE; cz++) {
      for (let cx = 0; cx < DEFORM_CHUNKS_PER_SIDE; cx++) {
        this.rebuildChunk(cx, cz, this.baseSegments, false);
      }
    }
    void half;
  }

  /**
   * Marks any deformation chunk whose height changed meaningfully (> 1.5 cm or recovery shift)
   * and rebuilds at most `maxRebuildsPerFrame` chunk colliders per render frame.
   */
  update(frameDt: number, maxRebuildsPerFrame = 1): void {
    if (!this.baseHeightFn) return;

    this.rebuildCooldown -= frameDt;
    if (this.rebuildCooldown > 0) return;

    // Collect newly changed deformation chunks
    for (const data of this.deformation.getChunks()) {
      if (!data.hasDeformation) continue;
      const entry = this.chunks.get(data.key);
      if (!entry) continue;
      const depthDelta = Math.abs(data.maxDepthSample - entry.lastMaxDepth);
      if (data.version !== entry.lastVersion && (depthDelta >= 0.015 || entry.segments < this.deformedSegments || data.version - entry.lastVersion >= 8)) {
        this.dirtyQueue.add(data.key);
      }
    }

    if (this.dirtyQueue.size === 0) return;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let rebuilt = 0;
    for (const key of this.dirtyQueue) {
      if (rebuilt >= maxRebuildsPerFrame) break;
      this.dirtyQueue.delete(key);

      const cx = key % DEFORM_CHUNKS_PER_SIDE;
      const cz = Math.floor(key / DEFORM_CHUNKS_PER_SIDE);
      this.rebuildChunk(cx, cz, this.deformedSegments, true);
      rebuilt++;
      this.totalRebuilds++;
    }

    if (rebuilt > 0) {
      this.rebuildCooldown = 0.08; // cap rebuild cadence to ~12 Hz max for low-end CPUs
      if (typeof performance !== 'undefined') {
        this.lastRebuildMs = performance.now() - t0;
      }
    }
  }

  /**
   * Synchronously flushes all pending dirty chunk collider rebuilds (used in tests or teleport).
   */
  flushAll(): void {
    if (!this.baseHeightFn) return;
    for (const data of this.deformation.getChunks()) {
      if (!data.hasDeformation) continue;
      const entry = this.chunks.get(data.key);
      if (!entry || entry.lastVersion !== data.version) {
        this.dirtyQueue.add(data.key);
      }
    }
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let count = 0;
    for (const key of this.dirtyQueue) {
      const cx = key % DEFORM_CHUNKS_PER_SIDE;
      const cz = Math.floor(key / DEFORM_CHUNKS_PER_SIDE);
      this.rebuildChunk(cx, cz, this.deformedSegments, true);
      count++;
      this.totalRebuilds++;
    }
    this.dirtyQueue.clear();
    if (count > 0 && typeof performance !== 'undefined') {
      this.lastRebuildMs = performance.now() - t0;
    }
  }

  private rebuildChunk(cx: number, cz: number, segments: number, includeDeform: boolean): void {
    if (!this.baseHeightFn) return;
    const key = cz * DEFORM_CHUNKS_PER_SIDE + cx;
    const half = DEFORM_WORLD_SIZE * 0.5;
    const minX = -half + cx * DEFORM_CHUNK_SIZE;
    const minZ = -half + cz * DEFORM_CHUNK_SIZE;
    const centerX = minX + DEFORM_CHUNK_SIZE * 0.5;
    const centerZ = minZ + DEFORM_CHUNK_SIZE * 0.5;
    const step = DEFORM_CHUNK_SIZE / segments;
    const stride = segments + 1;

    const buf = segments === this.baseSegments ? this.baseHeightsBuf : this.deformHeightsBuf;

    // Rapier JS (@dimforge/rapier3d-compat 0.21) heightfield(nrows, ncols, heights, scale)
    // stores heights in column-major order where `row` maps to Z and `col` maps to X:
    //   index = iz + ix * (segments + 1)
    // Verified via asymmetric raycast test: h[1 + 3 * stride] places the pit at (x=+6, z=-6).
    for (let ix = 0; ix <= segments; ix++) {
      const wx = minX + ix * step;
      const colOffset = ix * stride;
      for (let iz = 0; iz <= segments; iz++) {
        const wz = minZ + iz * step;
        let h = this.baseHeightFn(wx, wz);
        if (includeDeform) {
          h += this.deformation.getHeightOffsetAt(wx, wz);
        }
        buf[colOffset + iz] = h;
      }
    }

    const old = this.chunks.get(key);
    if (old) {
      if (old.segments === this.deformedSegments) this.deformedCollisionChunks--;
      this.physics.removeTerrainChunkHeightfield(old);
    }

    // Pass a dedicated copy for Rapier WASM ownership safety
    const { body, collider } = this.physics.addTerrainChunkHeightfield(
      centerX,
      centerZ,
      DEFORM_CHUNK_SIZE,
      segments,
      buf.slice(),
    );

    const data = this.deformation.getChunk(cx, cz);
    this.chunks.set(key, {
      body,
      collider,
      segments,
      lastVersion: data?.version ?? 0,
      lastMaxDepth: data?.maxDepthSample ?? 0,
    });
    if (segments === this.deformedSegments) {
      this.deformedCollisionChunks++;
    }
  }

  clear(): void {
    for (const entry of this.chunks.values()) {
      this.physics.removeTerrainChunkHeightfield(entry);
    }
    this.chunks.clear();
    this.dirtyQueue.clear();
    this.deformedCollisionChunks = 0;
    this.totalRebuilds = 0;
    this.lastRebuildMs = 0;
    this.rebuildCooldown = 0;
  }
}
