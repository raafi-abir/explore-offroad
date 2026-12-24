import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS_CONFIG } from '../config/GameConfig';
import { makeInteractionGroups, PHYSICS_DEFAULTS, PHYSICS_LAYERS } from './PhysicsConfig';

export interface RayHitResult {
  hit: boolean;
  distance: number;
  pointX: number;
  pointY: number;
  pointZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  colliderTag?: string;
}

/**
 * Wraps Rapier 3D WASM world lifecycle, heightfield collision geometry,
 * static obstacles, and raycast queries used by wheel suspension.
 */
export class PhysicsWorld {
  private rapier!: typeof RAPIER;
  public world!: RAPIER.World;
  private initialized = false;
  private worldColliders: RAPIER.Collider[] = [];
  private worldBodies: RAPIER.RigidBody[] = [];
  private colliderTags = new Map<number, string>();
  private reusableRay!: RAPIER.Ray;

  async init(): Promise<void> {
    if (this.initialized) return;
    await RAPIER.init();
    this.rapier = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: PHYSICS_DEFAULTS.gravity, z: 0 });
    this.world.timestep = PHYSICS_CONFIG.fixedTimeStep;
    this.world.numSolverIterations = PHYSICS_CONFIG.solverIterations;
    this.reusableRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.initialized = true;
  }

  get RAPIER(): typeof RAPIER {
    return this.rapier;
  }

  clearWorldColliders(): void {
    for (const c of this.worldColliders) {
      this.colliderTags.delete(c.handle);
      this.world.removeCollider(c, false);
    }
    this.worldColliders = [];
    for (const b of this.worldBodies) {
      this.world.removeRigidBody(b);
    }
    this.worldBodies = [];
  }

  /**
   * Builds a Rapier heightfield matching a world-centered terrain grid.
   * Heights must be ordered column-major: `heights[iz + ix * (segments + 1)]`.
   */
  addTerrainHeightfield(segments: number, worldSize: number, heights: Float32Array): RAPIER.Collider {
    // In Rapier JS (@dimforge/rapier3d-compat 0.21) heightfield(nrows, ncols, heights, scale):
    // vertex (row=iz, col=ix) is at index `iz + ix * (nrows + 1)`.
    const bodyDesc = this.rapier.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(bodyDesc);
    const scale = { x: worldSize, y: 1.0, z: worldSize };
    const colDesc = this.rapier.ColliderDesc.heightfield(segments, segments, heights, scale)
      .setFriction(PHYSICS_DEFAULTS.terrainFriction)
      .setRestitution(PHYSICS_DEFAULTS.terrainRestitution);
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    this.colliderTags.set(collider.handle, 'terrain');
    return collider;
  }

  /**
   * Adds a localized terrain collision chunk heightfield on TERRAIN_COLLISION layer
   * so vehicle chassis rigid bodies collide with real excavated terrain geometry.
   * Heights must be ordered column-major: `heights[row + col * (segments + 1)]`.
   */
  addTerrainChunkHeightfield(
    centerX: number,
    centerZ: number,
    chunkSize: number,
    segments: number,
    heights: Float32Array,
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(centerX, 0, centerZ);
    const body = this.world.createRigidBody(bodyDesc);
    const scale = { x: chunkSize, y: 1.0, z: chunkSize };
    const colDesc = this.rapier.ColliderDesc.heightfield(segments, segments, heights, scale)
      .setFriction(PHYSICS_DEFAULTS.terrainFriction)
      .setRestitution(PHYSICS_DEFAULTS.terrainRestitution)
      .setCollisionGroups(makeInteractionGroups(PHYSICS_LAYERS.TERRAIN_COLLISION, PHYSICS_LAYERS.VEHICLE));
    const collider = this.world.createCollider(colDesc, body);
    this.colliderTags.set(collider.handle, 'terrain_chunk');
    return { body, collider };
  }

  removeTerrainChunkHeightfield(entry: { body: RAPIER.RigidBody; collider: RAPIER.Collider }): void {
    this.colliderTags.delete(entry.collider.handle);
    this.world.removeCollider(entry.collider, false);
    this.world.removeRigidBody(entry.body);
  }

  /**
   * Alternative trimesh collider for guaranteed 1:1 visual/physics terrain alignment
   * across every triangle diagonal. When `useLayeredGroups` is true, chassis rigid bodies
   * bypass this un-excavated mesh and collide with live-updated chunk heightfields instead.
   */
  addTerrainTrimesh(vertices: Float32Array, indices: Uint32Array, useLayeredGroups = false): RAPIER.Collider {
    const body = this.world.createRigidBody(this.rapier.RigidBodyDesc.fixed());
    const colDesc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setFriction(PHYSICS_DEFAULTS.terrainFriction)
      .setRestitution(PHYSICS_DEFAULTS.terrainRestitution);
    if (useLayeredGroups) {
      colDesc.setCollisionGroups(
        makeInteractionGroups(PHYSICS_LAYERS.TERRAIN, PHYSICS_LAYERS.RAY),
      );
    }
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    this.colliderTags.set(collider.handle, 'terrain');
    return collider;
  }

  addStaticBox(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    qx = 0,
    qy = 0,
    qz = 0,
    qw = 1,
    tag = 'ramp',
  ): RAPIER.Collider {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed()
      .setTranslation(x, y, z)
      .setRotation({ x: qx, y: qy, z: qz, w: qw });
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(hx, hy, hz)
      .setFriction(1.0)
      .setRestitution(0.05)
      .setCollisionGroups(
        makeInteractionGroups(
          PHYSICS_LAYERS.PROPS,
          PHYSICS_LAYERS.VEHICLE | PHYSICS_LAYERS.RAY,
        ),
      );
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    this.colliderTags.set(collider.handle, tag);
    return collider;
  }

  addStaticSphere(x: number, y: number, z: number, radius: number, tag = 'rock'): RAPIER.Collider {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(x, y, z);
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.ball(radius)
      .setFriction(0.95)
      .setRestitution(0.08)
      .setCollisionGroups(
        makeInteractionGroups(
          PHYSICS_LAYERS.PROPS,
          PHYSICS_LAYERS.VEHICLE | PHYSICS_LAYERS.RAY,
        ),
      );
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    this.colliderTags.set(collider.handle, tag);
    return collider;
  }

  addStaticCylinder(
    x: number,
    y: number,
    z: number,
    halfHeight: number,
    radius: number,
    qx = 0,
    qy = 0,
    qz = 0,
    qw = 1,
    tag = 'wood',
  ): RAPIER.Collider {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed()
      .setTranslation(x, y, z)
      .setRotation({ x: qx, y: qy, z: qz, w: qw });
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = this.rapier.ColliderDesc.cylinder(halfHeight, radius)
      .setFriction(0.85)
      .setRestitution(0.08)
      .setCollisionGroups(
        makeInteractionGroups(
          PHYSICS_LAYERS.PROPS,
          PHYSICS_LAYERS.VEHICLE | PHYSICS_LAYERS.RAY,
        ),
      );
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    this.colliderTags.set(collider.handle, tag);
    return collider;
  }

  castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    excludeBody: RAPIER.RigidBody | undefined,
    out: RayHitResult,
  ): boolean {
    this.reusableRay.origin.x = ox;
    this.reusableRay.origin.y = oy;
    this.reusableRay.origin.z = oz;
    this.reusableRay.dir.x = dx;
    this.reusableRay.dir.y = dy;
    this.reusableRay.dir.z = dz;

    const hit = this.world.castRayAndGetNormal(
      this.reusableRay,
      maxDist,
      true,
      undefined,
      makeInteractionGroups(
        PHYSICS_LAYERS.RAY,
        PHYSICS_LAYERS.TERRAIN | PHYSICS_LAYERS.PROPS,
      ),
      undefined,
      excludeBody,
    );

    if (!hit) {
      out.hit = false;
      return false;
    }

    const d = hit.timeOfImpact;
    out.hit = true;
    out.distance = d;
    out.pointX = ox + dx * d;
    out.pointY = oy + dy * d;
    out.pointZ = oz + dz * d;
    out.normalX = hit.normal.x;
    out.normalY = hit.normal.y;
    out.normalZ = hit.normal.z;
    out.colliderTag = this.colliderTags.get(hit.collider.handle);
    return true;
  }

  step(): void {
    this.world.step();
  }

  dispose(): void {
    this.clearWorldColliders();
    if (this.world) {
      this.world.free();
    }
    this.initialized = false;
  }
}
