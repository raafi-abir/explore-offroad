import * as THREE from 'three';
import { WORLD_CONFIG, type EnvironmentId } from '../config/GameConfig';
import { TerrainGenerator } from './TerrainGenerator';
import { TerrainChunk, type BuiltTerrain } from './TerrainChunk';
import {
  TerrainDeformationField,
  type DeformationQuality,
} from './TerrainDeformationField';
import { TerrainDeformationRenderer } from './TerrainDeformationRenderer';
import { TerrainCollisionManager } from './TerrainCollisionManager';
import { VegetationManager } from './VegetationManager';
import { WaterSystem } from './WaterSystem';
import { WaterVolume } from '../physics/WaterVolume';
import { createStaticAnchor, RecoveryAnchorRegistry } from '../vehicles/RecoveryAnchors';
import { WinchVisuals } from './WinchVisuals';
import { ENVIRONMENTS } from './EnvironmentManager';
import { Materials } from '../rendering/Materials';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { SurfaceManager } from '../physics/SurfaceManager';
import type { SceneManager } from '../core/SceneManager';

/**
 * Orchestrates loading, physics colliders, dynamic terrain deformation,
 * proving ramps, vegetation, water, and proper disposal when switching environments.
 */
export class WorldManager {
  public generator!: TerrainGenerator;
  public currentEnv: EnvironmentId = 'wilderness';
  public readonly deformation: TerrainDeformationField;
  public readonly deformationRenderer: TerrainDeformationRenderer;
  public readonly terrainCollision: TerrainCollisionManager;
  public readonly waterVolume = new WaterVolume();
  public readonly anchorRegistry = new RecoveryAnchorRegistry();
  public readonly winchVisuals = new WinchVisuals();
  private builtTerrain: BuiltTerrain | null = null;
  private vegetation = new VegetationManager();
  private water: WaterSystem;
  private propsGroup = new THREE.Group();

  constructor(
    private readonly sceneManager: SceneManager,
    private readonly physics: PhysicsWorld,
    private readonly surfaces: SurfaceManager,
    deformQuality: DeformationQuality = 'medium',
  ) {
    this.propsGroup.name = 'worldProps';
    this.water = new WaterSystem(WORLD_CONFIG.worldSize, WORLD_CONFIG.waterLevelWilderness);
    this.deformation = new TerrainDeformationField(deformQuality);
    this.deformationRenderer = new TerrainDeformationRenderer(this.deformation);
    this.terrainCollision = new TerrainCollisionManager(this.physics, this.deformation);
  }

  loadEnvironment(
    envId: EnvironmentId,
    vegetationScale: number,
    maxAnisotropy: number,
  ): void {
    this.unload();
    this.currentEnv = envId;

    const info = ENVIRONMENTS[envId];
    this.generator = new TerrainGenerator(envId, WORLD_CONFIG.worldSize);

    // Wire surface sampler into physics subsystem
    this.surfaces.setSampler(
      (x, y, z) => this.generator.getSurfaceAt(x, y, z),
      this.generator.waterLevel,
    );

    // Update base atmosphere fog defaults (dynamic lighting is driven by AtmosphereSystem each frame)
    this.sceneManager.setAtmosphere(info.bgHex, info.fogHex, info.fogDensity);

    // Build terrain mesh + exact matching Rapier trimesh (raycast layer)
    // and localized 24x24 m chunk heightfields (chassis collision layer)
    const segs = WORLD_CONFIG.heightFieldSegments;
    this.builtTerrain = TerrainChunk.build(this.generator, segs, maxAnisotropy);
    this.sceneManager.worldGroup.add(this.builtTerrain.mesh);
    this.sceneManager.worldGroup.add(this.builtTerrain.skirtMesh);
    this.physics.addTerrainTrimesh(this.builtTerrain.vertices, this.builtTerrain.indices, true);

    // Attach dynamic terrain deformation renderer to the base terrain mesh
    this.deformation.clear();
    this.deformationRenderer.attachBaseTerrain(this.builtTerrain, segs);
    this.sceneManager.worldGroup.add(this.deformationRenderer.group);
    this.terrainCollision.buildAll((x, z) => this.generator.getHeightAt(x, z));

    // Water system (synchronized physics volume + GLSL surface)
    this.waterVolume.configure({
      baseLevel: this.generator.waterLevel,
      enabled: info.hasWater,
      hasRiverFlow: envId === 'wilderness' && info.hasWater,
      waveScale: 1.0,
      turbidity: envId === 'wilderness' ? 0.34 : 0.12,
    });
    this.water.setLevel(this.generator.waterLevel, info.hasWater);
    this.sceneManager.worldGroup.add(this.water.mesh);

    // Reset & populate recovery anchor registry with large trees/boulders and recovery posts
    this.anchorRegistry.clear();
    this.vegetation.populate(this.generator, this.physics, vegetationScale, this.anchorRegistry);
    this.sceneManager.worldGroup.add(this.vegetation.group);

    // Add natural trailhead camp props, proving ramp, and reinforced steel recovery posts
    this.buildTrailheadProps();
    this.sceneManager.worldGroup.add(this.propsGroup);
    this.sceneManager.fxGroup.add(this.winchVisuals.group);
  }

  private buildTrailheadProps(): void {
    const woodTex = Materials.createWoodDeckTexture();
    const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.88 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3b2f23, roughness: 0.94 });
    const signMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.5 });

    if (this.currentEnv === 'wilderness') {
      // Timber articulation ramp near spawn clearing (-12, 12) for testing climb & suspension droop
      const rx = -11;
      const rz = 8;
      const ry = this.generator.getHeightAt(rx, rz);
      const rampGroup = new THREE.Group();
      const deckLen = 7.4;
      const deckW = 3.2;

      const upSlope = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.24, deckLen * 0.5), woodMat);
      upSlope.position.set(rx, ry + 0.56, rz + 1.8);
      upSlope.rotation.x = 0.28;
      upSlope.castShadow = true;
      upSlope.receiveShadow = true;
      rampGroup.add(upSlope);
      const qUp = new THREE.Quaternion().setFromEuler(upSlope.rotation);
      this.physics.addStaticBox(rx, ry + 0.56, rz + 1.8, deckW * 0.5, 0.12, deckLen * 0.25, qUp.x, qUp.y, qUp.z, qUp.w, 'ramp');

      const downSlope = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.24, deckLen * 0.5), woodMat);
      downSlope.position.set(rx, ry + 0.56, rz - 1.8);
      downSlope.rotation.x = -0.28;
      downSlope.castShadow = true;
      downSlope.receiveShadow = true;
      rampGroup.add(downSlope);
      const qDn = new THREE.Quaternion().setFromEuler(downSlope.rotation);
      this.physics.addStaticBox(rx, ry + 0.56, rz - 1.8, deckW * 0.5, 0.12, deckLen * 0.25, qDn.x, qDn.y, qDn.z, qDn.w, 'ramp');

      this.propsGroup.add(rampGroup);

      // Trailhead marker posts framing the starting route
      const markerCoords: Array<[number, number]> = [
        [-4.5, 18], [4.5, 18], [-4.5, -18], [4.5, -18], [-4.5, -50], [4.5, -50],
      ];
      for (const [mx, mz] of markerCoords) {
        const my = this.generator.getHeightAt(mx, mz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.5, 6), postMat);
        post.position.set(mx, my + 0.65, mz);
        post.castShadow = true;
        this.propsGroup.add(post);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), signMat);
        cap.position.set(mx, my + 1.28, mz);
        this.propsGroup.add(cap);
      }
    } else {
      // Mountain Expedition trail guide bollards along the switchback base
      const bollards: Array<[number, number]> = [
        [-5, 108], [5, 108], [22, 82], [32, 82], [44, 52], [-44, 2],
      ];
      for (const [bx, bz] of bollards) {
        const by = this.generator.getHeightAt(bx, bz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.6, 6), postMat);
        post.position.set(bx, by + 0.7, bz);
        post.castShadow = true;
        this.propsGroup.add(post);
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.1), signMat);
        band.position.set(bx, by + 1.35, bz);
        this.propsGroup.add(band);
      }
    }

    // Reinforced steel recovery winch posts near mud hollows, river fords & switchbacks
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.45, metalness: 0.72 });
    const collarMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42, metalness: 0.2 });
    const recoveryPosts: Array<[number, number]> = this.currentEnv === 'wilderness'
      ? [
          [-70, -10],
          [-56, -26],
          [52, -12],
          [0, -18],
          [0, -50],
          [-16, 18],
        ]
      : [
          [28, 88],
          [36, 48],
          [-38, 6],
          [18, -38],
          [-22, -82],
        ];
    for (let i = 0; i < recoveryPosts.length; i++) {
      const [px, pz] = recoveryPosts[i];
      const py = this.generator.getHeightAt(px, pz);
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 1.35, 10), steelMat);
      bollard.position.set(px, py + 0.62, pz);
      bollard.castShadow = true;
      bollard.receiveShadow = true;
      this.propsGroup.add(bollard);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.22, 10), collarMat);
      collar.position.set(px, py + 1.05, pz);
      this.propsGroup.add(collar);

      const eyeHook = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 8, 14), steelMat);
      eyeHook.position.set(px, py + 1.24, pz);
      eyeHook.rotation.x = Math.PI / 2;
      this.propsGroup.add(eyeHook);

      this.physics.addStaticCylinder(px, py + 0.62, pz, 0.67, 0.16, 0, 0, 0, 1, 'metal');
      this.anchorRegistry.addAnchor(createStaticAnchor(`post_${i}`, 'post', px, py + 1.05, pz, 1));
    }
  }

  getHeightAt(x: number, z: number): number {
    if (!this.generator) return 0;
    return this.generator.getHeightAt(x, z) + this.deformation.getHeightOffsetAt(x, z);
  }

  getBaseHeightAt(x: number, z: number): number {
    return this.generator ? this.generator.getHeightAt(x, z) : 0;
  }

  getSpawnPoint(): { x: number; y: number; z: number; yaw: number } {
    return this.generator.getSpawnPoint();
  }

  setDeformationQuality(quality: DeformationQuality): void {
    if (this.deformation.setQuality(quality)) {
      this.deformationRenderer.rebuildForQualityChange();
    }
  }

  setWetness(wetness: number): void {
    const w = Math.max(0, Math.min(1, wetness));
    if (this.builtTerrain) {
      const mat = this.builtTerrain.mesh.material as THREE.MeshStandardMaterial;
      mat.roughness = 0.94 - w * 0.4; // wet ground glistens realistically!
      const shade = 1 - w * 0.22;
      mat.color.setRGB(shade, shade, shade);
    }
    this.deformation.setWetness(w);
    this.deformationRenderer.setWetness(w);
    this.vegetation.setWetness(w);
  }

  updateDeformation(frameDt: number, cameraPos?: THREE.Vector3): void {
    this.deformation.flushQueue(frameDt);
    this.deformationRenderer.sync(cameraPos);
    this.terrainCollision.update(frameDt, 1);
  }

  setVehicleWaterWake(x: number, z: number, speedMs: number, submerged: number, turbidity: number): void {
    this.water.setVehicleWake(x, z, speedMs, submerged, turbidity);
  }

  update(elapsedSec: number): void {
    this.waterVolume.setTime(elapsedSec);
    this.water.update(elapsedSec);
  }

  unload(): void {
    this.anchorRegistry.clear();
    this.winchVisuals.hideAll();
    this.sceneManager.fxGroup.remove(this.winchVisuals.group);
    this.terrainCollision.clear();
    this.physics.clearWorldColliders();
    this.vegetation.clear();
    this.sceneManager.worldGroup.remove(this.vegetation.group);
    this.sceneManager.worldGroup.remove(this.water.mesh);

    this.deformationRenderer.clear();
    this.deformation.clear();
    this.sceneManager.worldGroup.remove(this.deformationRenderer.group);

    if (this.builtTerrain) {
      this.sceneManager.worldGroup.remove(this.builtTerrain.mesh);
      this.sceneManager.worldGroup.remove(this.builtTerrain.skirtMesh);
      this.builtTerrain.mesh.geometry.dispose();
      (this.builtTerrain.mesh.material as THREE.Material).dispose();
      this.builtTerrain.skirtMesh.geometry.dispose();
      (this.builtTerrain.skirtMesh.material as THREE.Material).dispose();
      this.builtTerrain.detailTexture.dispose();
      this.builtTerrain = null;
    }

    const propChildren = [...this.propsGroup.children];
    for (const c of propChildren) {
      this.sceneManager.disposeObject(c);
      this.propsGroup.remove(c);
    }
    this.sceneManager.worldGroup.remove(this.propsGroup);
  }

  dispose(): void {
    this.unload();
    this.winchVisuals.dispose();
    this.deformationRenderer.dispose();
    this.water.dispose();
  }
}
