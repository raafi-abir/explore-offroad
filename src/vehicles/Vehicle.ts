import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { Drivetrain } from './Drivetrain';
import { Wheel } from './Wheel';
import type { VehicleConfig } from './VehicleConfig';
import { VehicleFactory, type VehicleVisualRig } from './VehicleFactory';
import { VehicleDamage, type SuspensionDamageModifiers, type TireDamageModifiers } from './VehicleDamage';
import { applyVisualDamageToRig, updateDamagedLightOutputs } from './VehicleDamageVisuals';
import { VehicleWaterState } from './VehicleWaterPhysics';
import { WinchSystem, type WinchEventResult } from './WinchSystem';
import { RecoveryBoardManager } from './RecoveryBoards';
import type { RecoveryAnchorRegistry } from './RecoveryAnchors';
import {
  computeTirePressureModifiers,
  createPressureModifiers,
  TIRE_PROFILES,
  VEHICLE_TIRE_SPECS,
  type TireProfile,
  type VehicleTireSpec,
} from './TireConfig';
import {
  cloneVehicleBuild,
  computeUpgradeEffects,
  createDefaultVehicleBuild,
  type ComputedUpgradeEffects,
  type VehicleBuildState,
} from './UpgradeSystem';
import {
  computeWheelSubmergedFraction,
  createWaterSample,
  WaterVolume,
} from '../physics/WaterVolume';
import type { PhysicsWorld, RayHitResult } from '../physics/PhysicsWorld';
import type { SurfaceManager } from '../physics/SurfaceManager';
import type { TerrainDeformationField, SoilSample } from '../world/TerrainDeformationField';
import { makeInteractionGroups, PHYSICS_DEFAULTS, PHYSICS_LAYERS } from '../physics/PhysicsConfig';
import type { TransmissionMode, VehicleCustomization } from '../config/GameConfig';
import type { WheelTelemetry } from '../core/GameState';

// Reusable scratch math objects (zero GC allocations per physics tick)
const _q = new THREE.Quaternion();
const _prevPos = new THREE.Vector3();
const _prevQuat = new THREE.Quaternion();
const _currPos = new THREE.Vector3();
const _currQuat = new THREE.Quaternion();
const _interpPos = new THREE.Vector3();
const _interpQuat = new THREE.Quaternion();
const _chassisUp = new THREE.Vector3();
const _chassisFwd = new THREE.Vector3();
const _chassisRight = new THREE.Vector3();
const _wheelFwd = new THREE.Vector3();
const _wheelRight = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _contactPt = new THREE.Vector3();
const _hitNormal = new THREE.Vector3();
const _relPt = new THREE.Vector3();
const _ptVel = new THREE.Vector3();
const _force = new THREE.Vector3();
const _localWheelPos = new THREE.Vector3();
const _strutDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _steerQuat = new THREE.Quaternion();
const _linVel = new THREE.Vector3();
const _angVel = new THREE.Vector3();
const _rayHit: RayHitResult = {
  hit: false,
  distance: 0,
  pointX: 0,
  pointY: 0,
  pointZ: 0,
  normalX: 0,
  normalY: 1,
  normalZ: 0,
};
const _deformSlope = { nx: 0, nz: 0 };
const _soilSample: SoilSample = { heightOffset: 0, rutDepth: 0, compaction: 0 };
const _tireDmgMods: TireDamageModifiers = { gripScale: 1, extraRollingResistance: 0, radiusScale: 1, wobbleAmp: 0 };
const _suspDmgMods: SuspensionDamageModifiers = { stiffnessScale: 1, dampingScale: 1, sagMeters: 0 };
const _probeWorld = new THREE.Vector3();
const _wheelWaterSample = createWaterSample();
const _pressureMods = createPressureModifiers();

interface UnderbodyProbe {
  x: number;
  y: number;
  z: number;
  areaScale: number;
}

/**
 * Full rigid-body off-road vehicle simulation powered by Rapier 3D.
 * Implements independent raycast spring-damper suspension, anti-roll bars,
 * combined-slip tire physics, multi-axle drivetrain, surface detection,
 * shallow-water resistance, and rollover detection.
 */
export class Vehicle {
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly wheels: Wheel[];
  public readonly drivetrain: Drivetrain;
  public readonly visual: VehicleVisualRig;
  public readonly damage: VehicleDamage;
  public readonly waterState: VehicleWaterState;
  public readonly winch: WinchSystem;
  public readonly recoveryBoards = new RecoveryBoardManager();
  public build: VehicleBuildState;
  public readonly tireSpec: VehicleTireSpec;
  public tireProfile: TireProfile;
  public upgradeEffects: ComputedUpgradeEffects;
  private lastAddedMassKg = 0;
  private readonly waterVolume: WaterVolume;

  public throttle = 0;
  public brake = 0;
  public steerRad = 0;
  public handbrake = false;
  public isRolled = false;
  public headlightsOn = false;
  public mudLevel = 0; // 0..1 visual buildup from mud driving
  private basePaintColor = new THREE.Color();
  private mudColor = new THREE.Color(0x473626);
  private tmpColor = new THREE.Color();

  private rolledTimer = 0;
  private spawnPos = new THREE.Vector3();
  private spawnYaw = 0;
  private wheelOmegas: number[];
  private prevPos = new THREE.Vector3();
  private prevQuat = new THREE.Quaternion();
  private lastPosition = new THREE.Vector3();

  public onGearShift?: (from: number, to: number) => void;
  public onRolloverChanged?: (rolled: boolean) => void;
  public onWinchEvent?: (evt: WinchEventResult) => void;

  // Underbody skidplate / bellypan / differential contact state (updated every 120 Hz step)
  public underbodyContact = false;
  public underbodyPenetration = 0;
  public underbodyDragN = 0;
  private readonly underbodyProbes: UnderbodyProbe[];

  constructor(
    public readonly config: VehicleConfig,
    private readonly physics: PhysicsWorld,
    private readonly surfaces: SurfaceManager,
    spawnX: number,
    spawnY: number,
    spawnZ: number,
    spawnYaw = 0,
    customization?: VehicleCustomization,
    private readonly terrainDeformation?: TerrainDeformationField,
    waterVolume?: WaterVolume,
    public readonly anchorRegistry?: RecoveryAnchorRegistry,
    initialBuild?: VehicleBuildState,
  ) {
    this.spawnPos.set(spawnX, spawnY, spawnZ);
    this.spawnYaw = spawnYaw;
    this.tireSpec = VEHICLE_TIRE_SPECS[config.id];
    this.build = initialBuild ? cloneVehicleBuild(initialBuild) : createDefaultVehicleBuild(config.id);
    this.tireProfile = TIRE_PROFILES[this.build.tireType];
    this.upgradeEffects = computeUpgradeEffects(config.id, this.build);
    this.waterState = new VehicleWaterState(config);
    this.winch = new WinchSystem(config);
    this.waterVolume = waterVolume ?? new WaterVolume(surfaces.getWaterLevel(), surfaces.getWaterLevel() > -100);

    const R = physics.RAPIER;
    const initQ = new THREE.Quaternion().setFromAxisAngle(_upAxis, spawnYaw);

    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(spawnX, spawnY, spawnZ)
      .setRotation({ x: initQ.x, y: initQ.y, z: initQ.z, w: initQ.w })
      .setLinearDamping(PHYSICS_DEFAULTS.linearDamping)
      .setAngularDamping(PHYSICS_DEFAULTS.angularDamping)
      .setCanSleep(false);
    this.body = physics.world.createRigidBody(bodyDesc);

    const he = config.chassisHalfExtents;
    const colDesc = R.ColliderDesc.cuboid(he.x, he.y, he.z)
      .setMassProperties(
        config.massKg,
        { x: config.centerOfMassOffset.x, y: config.centerOfMassOffset.y, z: config.centerOfMassOffset.z },
        {
          x: (config.massKg / 12) * (he.y * 2 * he.y * 2 + he.z * 2 * he.z * 2) * 1.15,
          y: (config.massKg / 12) * (he.x * 2 * he.x * 2 + he.z * 2 * he.z * 2) * 1.25,
          z: (config.massKg / 12) * (he.x * 2 * he.x * 2 + he.y * 2 * he.y * 2) * 1.15,
        },
        { x: 0, y: 0, z: 0, w: 1 },
      )
      .setFriction(PHYSICS_DEFAULTS.vehicleFriction)
      .setRestitution(PHYSICS_DEFAULTS.vehicleRestitution)
      .setCollisionGroups(
        makeInteractionGroups(
          PHYSICS_LAYERS.VEHICLE,
          PHYSICS_LAYERS.PROPS | PHYSICS_LAYERS.TERRAIN_COLLISION,
        ),
      );
    this.collider = physics.world.createCollider(colDesc, this.body);

    this.wheels = config.wheels.map((wc) => new Wheel(wc));
    this.wheelOmegas = new Array(this.wheels.length).fill(0);
    this.drivetrain = new Drivetrain(config);
    this.damage = new VehicleDamage(config, customization?.bumperStyle ?? 'standard');
    this.visual = VehicleFactory.build(config, true, customization);
    this.basePaintColor.copy(this.visual.paintMat.color);

    // Precompute 5 zero-GC underbody contact probes anchored at real vehicle groundClearance
    // (front skidplate, left/right mid belly, center bellypan, rear differential housing)
    let avgMountY = 0;
    let avgRestLen = 0;
    let avgRadius = 0;
    let totalStiff = 0;
    let frontZ = 0;
    let rearZ = 0;
    for (const wc of config.wheels) {
      avgMountY += wc.localY;
      avgRestLen += wc.restLength;
      avgRadius += wc.radius;
      totalStiff += wc.springStiffness;
      if (wc.localZ < frontZ) frontZ = wc.localZ;
      if (wc.localZ > rearZ) rearZ = wc.localZ;
    }
    const nWheels = Math.max(1, config.wheels.length);
    avgMountY /= nWheels;
    avgRestLen /= nWheels;
    avgRadius /= nWheels;
    const staticComp = (config.massKg * 9.81) / Math.max(1, totalStiff);
    const staticSpringLen = Math.max(0.05, avgRestLen - staticComp);
    const localRestGroundY = avgMountY - staticSpringLen - avgRadius;
    const probeLocalY = localRestGroundY + config.appearance.groundClearance;
    const bellyHalfW = he.x * 0.42;
    this.underbodyProbes = [
      { x: 0, y: probeLocalY + 0.03, z: frontZ * 0.85, areaScale: 1.0 },
      { x: -bellyHalfW, y: probeLocalY, z: (frontZ + rearZ) * 0.25, areaScale: 0.7 },
      { x: bellyHalfW, y: probeLocalY, z: (frontZ + rearZ) * 0.25, areaScale: 0.7 },
      { x: 0, y: probeLocalY, z: 0, areaScale: 1.2 },
      { x: 0, y: probeLocalY - 0.01, z: rearZ * 0.85, areaScale: 0.9 },
    ];

    this.prevPos.set(spawnX, spawnY, spawnZ);
    this.prevQuat.copy(initQ);
    this.lastPosition.set(spawnX, spawnY, spawnZ);
    this.applyBuild(this.build);
  }

  /**
   * Applies tire type, axle PSI, and upgrades to live physics subsystems WITHOUT
   * rebuilding geometry or resetting existing tire/body/mechanical damage.
   */
  applyBuild(nextBuild: VehicleBuildState): void {
    this.build = cloneVehicleBuild(nextBuild);
    this.tireProfile = TIRE_PROFILES[this.build.tireType];
    this.upgradeEffects = computeUpgradeEffects(this.config.id, this.build);

    for (let i = 0; i < this.wheels.length; i++) {
      const w = this.wheels[i];
      const axlePsi = this.build.axlePsi[w.config.axleIndex] ?? this.tireSpec.defaultPsi;
      w.tirePsi = Math.max(this.tireSpec.minPsi, Math.min(this.tireSpec.maxPsi, axlePsi));
    }

    this.damage.setProtectionArmor(this.upgradeEffects.armorDamageMult);
    this.waterState.setSnorkelLiftMeters(this.upgradeEffects.snorkelLiftM);
    this.winch.applyUpgradeLevel(this.upgradeEffects.winchLevel);

    if (this.lastAddedMassKg !== this.upgradeEffects.addedMassKg) {
      this.lastAddedMassKg = this.upgradeEffects.addedMassKg;
      const totalMass = this.config.massKg + this.lastAddedMassKg;
      const he = this.config.chassisHalfExtents;
      this.collider.setMassProperties(
        totalMass,
        { x: this.config.centerOfMassOffset.x, y: this.config.centerOfMassOffset.y, z: this.config.centerOfMassOffset.z },
        {
          x: (totalMass / 12) * (he.y * 2 * he.y * 2 + he.z * 2 * he.z * 2) * 1.15,
          y: (totalMass / 12) * (he.x * 2 * he.x * 2 + he.z * 2 * he.z * 2) * 1.25,
          z: (totalMass / 12) * (he.x * 2 * he.x * 2 + he.y * 2 * he.y * 2) * 1.15,
        },
        { x: 0, y: 0, z: 0, w: 1 },
      );
    }
  }

  get group(): THREE.Group {
    return this.visual.root;
  }

  setSpawn(x: number, y: number, z: number, yaw = 0): void {
    this.spawnPos.set(x, y, z);
    this.spawnYaw = yaw;
  }

  teleport(x: number, y: number, z: number, yaw = 0): void {
    const q = new THREE.Quaternion().setFromAxisAngle(_upAxis, yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.resetForces(true);
    this.body.resetTorques(true);

    this.prevPos.set(x, y, z);
    this.prevQuat.copy(q);
    this.lastPosition.set(x, y, z);
    this.drivetrain.reset();
    for (const w of this.wheels) w.reset();
    this.isRolled = false;
    this.rolledTimer = 0;
    this.underbodyContact = false;
    this.underbodyPenetration = 0;
    this.underbodyDragN = 0;
  }

  recover(terrainHeightFn?: (x: number, z: number) => number): void {
    this.winch.detach();
    const t = this.body.translation();
    const fwd = this.getForwardVector(new THREE.Vector3());
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    const groundY = terrainHeightFn ? terrainHeightFn(t.x, t.z) : Math.max(t.y, this.spawnPos.y);
    this.teleport(t.x, groundY + 1.85, t.z, yaw);
  }

  repair(): void {
    this.damage.repairAll();
    this.waterState.reset();
    this.winch.repair();
    this.recoveryBoards.retrieveAll();
    applyVisualDamageToRig(this.visual, this.damage, 0);
    this.damage.visualDirty = false;
  }

  resetToSpawn(): void {
    this.teleport(this.spawnPos.x, this.spawnPos.y, this.spawnPos.z, this.spawnYaw);
  }

  applyControls(throttle: number, brake: number, steerRad: number, handbrake: boolean): void {
    this.throttle = Math.max(0, Math.min(1, throttle));
    this.brake = Math.max(0, Math.min(1, brake));
    this.steerRad = steerRad;
    this.handbrake = handbrake;
  }

  shiftUp(): void {
    const from = this.drivetrain.transmission.gear;
    if (this.drivetrain.transmission.shiftUp()) {
      this.onGearShift?.(from, this.drivetrain.transmission.gear);
    }
  }

  shiftDown(): void {
    const from = this.drivetrain.transmission.gear;
    if (this.drivetrain.transmission.shiftDown()) {
      this.onGearShift?.(from, this.drivetrain.transmission.gear);
    }
  }

  toggleDiffLock(): boolean {
    const next = !this.drivetrain.diffLock;
    this.drivetrain.setDiffLock(next);
    return next;
  }

  getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  getQuaternion(out = new THREE.Quaternion()): THREE.Quaternion {
    const r = this.body.rotation();
    return out.set(r.x, r.y, r.z, r.w);
  }

  getLinearVelocity(out = new THREE.Vector3()): THREE.Vector3 {
    const v = this.body.linvel();
    return out.set(v.x, v.y, v.z);
  }

  getForwardVector(out = new THREE.Vector3()): THREE.Vector3 {
    this.getQuaternion(_q);
    return out.set(0, 0, -1).applyQuaternion(_q).normalize();
  }

  getForwardSpeed(): number {
    this.getQuaternion(_q);
    _chassisFwd.set(0, 0, -1).applyQuaternion(_q);
    this.getLinearVelocity(_linVel);
    return _linVel.dot(_chassisFwd);
  }

  getSpeedMs(): number {
    const v = this.body.linvel();
    return Math.hypot(v.x, v.y, v.z);
  }

  stepPhysics(dt: number, transmissionMode: TransmissionMode): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.prevPos.set(t.x, t.y, t.z);
    this.prevQuat.set(r.x, r.y, r.z, r.w);

    _currPos.set(t.x, t.y, t.z);
    _currQuat.set(r.x, r.y, r.z, r.w);
    _chassisUp.set(0, 1, 0).applyQuaternion(_currQuat);
    _chassisFwd.set(0, 0, -1).applyQuaternion(_currQuat);
    _chassisRight.set(1, 0, 0).applyQuaternion(_currQuat);

    const lv = this.body.linvel();
    const av = this.body.angvel();
    _linVel.set(lv.x, lv.y, lv.z);
    _angVel.set(av.x, av.y, av.z);

    // Track rollover detection (vehicle tilted > 70 deg for > 1.2s)
    const nowRolled = _chassisUp.y < 0.34;
    if (nowRolled) {
      this.rolledTimer += dt;
      if (this.rolledTimer > 1.1 && !this.isRolled) {
        this.isRolled = true;
        this.onRolloverChanged?.(true);
      }
    } else {
      this.rolledTimer = 0;
      if (this.isRolled) {
        this.isRolled = false;
        this.onRolloverChanged?.(false);
      }
    }

    // Reset accumulated forces & underbody state for this step
    this.body.resetForces(false);
    this.body.resetTorques(false);
    this.underbodyContact = false;
    this.underbodyPenetration = 0;
    this.underbodyDragN = 0;

    // Compute engine/transmission wheel torques
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheelOmegas[i] = this.wheels[i].omega;
    }
    const forwardSpeed = _linVel.dot(_chassisFwd);
    const engineTorqueScale =
      this.damage.getEngineTorqueScale() *
      this.waterState.getEngineFloodTorqueScale() *
      this.upgradeEffects.engineTorqueScale;
    const drivetrainEffScale = this.damage.getDrivetrainEfficiencyScale();
    const engineHeatOffsetC = this.damage.getEngineHeatOffsetC() + this.upgradeEffects.engineHeatOffsetC;
    const { torques: driveTorques, engineBrakeTorques, shifted } = this.drivetrain.computeWheelTorques(
      dt,
      this.throttle,
      this.wheelOmegas,
      forwardSpeed,
      transmissionMode,
      engineTorqueScale,
      drivetrainEffScale,
      engineHeatOffsetC,
      this.upgradeEffects.openLsBias,
      this.upgradeEffects.diffLockGain,
    );
    if (shifted) {
      this.onGearShift?.(shifted.from, shifted.to);
    }

    // Phase 1: Raycast & update spring-damper compression for every wheel
    _rayDir.copy(_chassisUp).negate();
    const wetness = this.surfaces.getWetness();
    const com = this.body.worldCom();

    // Base-terrain wheel datum accumulators (for zero-raycast underbody plane projection)
    let baseHitCount = 0;
    let sumBaseX = 0;
    let sumBaseY = 0;
    let sumBaseZ = 0;
    let sumBaseNx = 0;
    let sumBaseNy = 0;
    let sumBaseNz = 0;
    let deformableGroundedCount = 0;
    let primaryMudWeight = 0;

    const steerScale = this.damage.getSteeringScale();
    const steerBias = this.damage.getSteeringBiasRad();

    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const wc = wheel.config;
      this.damage.getTireModifiers(i, _tireDmgMods);
      this.damage.getSuspensionModifiers(i, _suspDmgMods);
      const effRadius = wc.radius * _tireDmgMods.radiusScale;

      wheel.steerAngle = wc.steerable
        ? Math.max(-0.72, Math.min(0.72, (this.steerRad * steerScale + steerBias) * (wc.steerRatio ?? 1)))
        : 0;

      // Ray starts at upper suspension mount in world space
      _rayOrigin
        .set(wc.localX, wc.localY, wc.localZ)
        .applyQuaternion(_currQuat)
        .add(_currPos);

      const maxRayDist = wc.restLength + wc.maxExtension + wc.radius;
      const hit = this.physics.castRay(
        _rayOrigin.x,
        _rayOrigin.y,
        _rayOrigin.z,
        _rayDir.x,
        _rayDir.y,
        _rayDir.z,
        maxRayDist,
        this.body,
        _rayHit,
      );

      // Ignore ceiling/extreme vertical underside hits
      const validHit = hit && _rayHit.normalY > 0.15;
      wheel.grounded = validHit;

      // Apply localized persistent terrain rut offset ONLY on base terrain collider hits
      // (preserves non-terrain colliders like ramps, rocks, logs, and skips allocation completely)
      let hitDist = _rayHit.distance;
      let hitPtY = _rayHit.pointY;
      let hitNx = _rayHit.normalX;
      let hitNy = _rayHit.normalY;
      let hitNz = _rayHit.normalZ;
      let rutDepth = 0;
      let compaction = 0;
      if (validHit && this.terrainDeformation && _rayHit.colliderTag === 'terrain') {
        baseHitCount++;
        sumBaseX += _rayHit.pointX;
        sumBaseY += _rayHit.pointY;
        sumBaseZ += _rayHit.pointZ;
        sumBaseNx += _rayHit.normalX;
        sumBaseNy += _rayHit.normalY;
        sumBaseNz += _rayHit.normalZ;

        this.terrainDeformation.getSoilSampleAt(_rayHit.pointX, _rayHit.pointZ, _soilSample);
        const deformOffset = _soilSample.heightOffset;
        rutDepth = _soilSample.rutDepth;
        compaction = _soilSample.compaction;
        if (deformOffset !== 0) {
          const rayVert = Math.max(0.5, -_rayDir.y);
          hitDist = Math.max(0.01, Math.min(maxRayDist + 0.35, hitDist - deformOffset / rayVert));
          hitPtY += deformOffset;

          // Subtle physical rut-slope tilt when one wheel drops inside a trench
          this.terrainDeformation.getNormalOffsetAt(_rayHit.pointX, _rayHit.pointZ, _deformSlope);
          hitNx += _deformSlope.nx * 0.55;
          hitNz += _deformSlope.nz * 0.55;
          const nInv = 1 / Math.hypot(hitNx, hitNy, hitNz);
          hitNx *= nInv;
          hitNy *= nInv;
          hitNz *= nInv;
        }
      }

      const wsDmg = this.damage.wheels[i];
      const effPsi = wsDmg?.blownOut
        ? 0
        : wsDmg?.punctured
          ? Math.min(wheel.tirePsi, this.tireSpec.minPsi * 0.8)
          : wheel.tirePsi;
      computeTirePressureModifiers(effPsi, this.tireSpec, wheel.surface.type, _pressureMods);

      const suspRes = wheel.suspension.update(
        validHit,
        hitDist,
        Math.max(0.22, effRadius - _pressureMods.sidewallDeflectionM),
        dt,
        _suspDmgMods.stiffnessScale * this.upgradeEffects.suspStiffnessScale * _pressureMods.springHarshnessScale,
        _suspDmgMods.dampingScale * this.upgradeEffects.suspDampingScale,
        _suspDmgMods.sagMeters,
      );
      wheel.suspensionCompressionRatio = suspRes.compressionRatio;
      wheel.rutDepth = rutDepth;
      wheel.compaction = compaction;

      // Wheel hub world center along suspension strut
      wheel.worldCenter.x = _rayOrigin.x + _rayDir.x * suspRes.springLength;
      wheel.worldCenter.y = _rayOrigin.y + _rayDir.y * suspRes.springLength;
      wheel.worldCenter.z = _rayOrigin.z + _rayDir.z * suspRes.springLength;

      // Independent per-wheel water immersion detection via WaterVolume (partial & full submersion)
      this.waterVolume.sampleAt(wheel.worldCenter.x, wheel.worldCenter.y - wc.radius, wheel.worldCenter.z, _wheelWaterSample);
      if (_wheelWaterSample.surfaceY > -900) {
        const subFrac = computeWheelSubmergedFraction(wheel.worldCenter.y, wc.radius, _wheelWaterSample.surfaceY);
        if (subFrac > 0.001) {
          wheel.inWater = true;
          wheel.waterSubmergedFraction = subFrac;
          wheel.waterDepth = Math.max(0, _wheelWaterSample.surfaceY - (wheel.worldCenter.y - wc.radius));
          wheel.waterFlowX = _wheelWaterSample.flowX;
          wheel.waterFlowZ = _wheelWaterSample.flowZ;
          wheel.waterTurbidity = _wheelWaterSample.turbidity;
        } else {
          wheel.inWater = false;
          wheel.waterSubmergedFraction = 0;
          wheel.waterDepth = 0;
          wheel.waterFlowX = 0;
          wheel.waterFlowZ = 0;
          wheel.waterTurbidity = 0;
        }
      } else {
        wheel.inWater = false;
        wheel.waterSubmergedFraction = 0;
        wheel.waterDepth = 0;
        wheel.waterFlowX = 0;
        wheel.waterFlowZ = 0;
        wheel.waterTurbidity = 0;
      }

      if (validHit) {
        wheel.contactPoint.x = _rayHit.pointX;
        wheel.contactPoint.y = hitPtY;
        wheel.contactPoint.z = _rayHit.pointZ;
        wheel.contactNormal.x = hitNx;
        wheel.contactNormal.y = hitNy;
        wheel.contactNormal.z = hitNz;
        wheel.surface = this.surfaces.getSurfaceAt(
          _rayHit.pointX,
          hitPtY,
          _rayHit.pointZ,
          _rayHit.colliderTag,
        );
        if (
          wheel.surface.type === 'mud' ||
          wheel.surface.type === 'dirt' ||
          wheel.surface.type === 'gravel' ||
          wheel.surface.type === 'grass'
        ) {
          deformableGroundedCount++;
          if (wheel.surface.type === 'mud') primaryMudWeight += 1;
          else if (wheel.surface.type === 'dirt') primaryMudWeight += 0.55;
          else primaryMudWeight += 0.25;
        }
      }
    }

    // Phase 2: Anti-roll bar force per axle pair
    const axleForces = new Array<number>(this.wheels.length).fill(0);
    const maxAxle = Math.max(...this.wheels.map((w) => w.config.axleIndex));
    for (let a = 0; a <= maxAxle; a++) {
      let li = -1;
      let ri = -1;
      for (let i = 0; i < this.wheels.length; i++) {
        if (this.wheels[i].config.axleIndex === a) {
          if (this.wheels[i].config.isLeft) li = i;
          else ri = i;
        }
      }
      if (li >= 0 && ri >= 0) {
        const lw = this.wheels[li];
        const rw = this.wheels[ri];
        if (lw.grounded && rw.grounded) {
          const diff = lw.suspension.compression - rw.suspension.compression;
          const arb = diff * this.config.antiRollStiffness * this.upgradeEffects.antiRollScale;
          axleForces[li] += arb;
          axleForces[ri] -= arb;
        }
      }
    }

    // Phase 3: Apply suspension + tire forces at real world contact positions
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const wc = wheel.config;

      // Apply drive + passive resistive (service brake + handbrake + engine brake) torque
      const driveT = driveTorques[i];
      const brakeStrength =
        this.brake * this.config.maxBrakeTorqueNm +
        (this.handbrake && wc.hasHandbrake ? this.config.handbrakeTorqueNm : 0);
      const passiveBrakeT = brakeStrength + engineBrakeTorques[i];

      if (!wheel.grounded) {
        // Free-spinning airborne wheel responds to active drive torque, then passive braking strictly toward 0
        let nextOmega = wheel.omega + (driveT / wheel.wheelInertia) * dt;
        if (passiveBrakeT > 0.1) {
          const maxDrop = (passiveBrakeT / wheel.wheelInertia) * dt;
          nextOmega = Math.abs(nextOmega) <= maxDrop ? 0 : nextOmega - Math.sign(nextOmega) * maxDrop;
        }
        nextOmega *= Math.max(0, 1 - 1.2 * dt);
        wheel.omega = Math.max(-85, Math.min(85, nextOmega));
        wheel.spinAngle += wheel.omega * dt;
        wheel.forces.fx = 0;
        wheel.forces.fy = 0;
        wheel.forces.isSliding = false;
        continue;
      }

      const normalForce = Math.max(0, wheel.suspension.force + axleForces[i]);
      _contactPt.set(wheel.contactPoint.x, wheel.contactPoint.y, wheel.contactPoint.z);
      _hitNormal.set(wheel.contactNormal.x, wheel.contactNormal.y, wheel.contactNormal.z);

      // Suspension normal force points strictly along the true ground normal on level/drivable terrain
      // so static CoM pitch or brake-dive rebound never creates phantom horizontal self-propulsion.
      // Only blend gently toward chassis-up on steep vertical rock edges (_hitNormal.y < 0.85).
      const rockEdgeBlend = Math.max(0, Math.min(0.28, (0.85 - _hitNormal.y) * 1.4));
      _force
        .copy(_hitNormal)
        .multiplyScalar(1 - rockEdgeBlend)
        .addScaledVector(_chassisUp, rockEdgeBlend)
        .normalize()
        .multiplyScalar(normalForce);

      // Apply suspension force at wheel mount horizontal offset projected to chassis height
      const suspPoint = _rayOrigin
        .set(wc.localX, wc.localY - wc.restLength * 0.25, wc.localZ)
        .applyQuaternion(_currQuat)
        .add(_currPos);

      this.body.addForceAtPoint(
        { x: _force.x, y: _force.y, z: _force.z },
        { x: suspPoint.x, y: suspPoint.y, z: suspPoint.z },
        true,
      );

      // Point velocity at contact patch: v = v_lin + omega x (contact - com)
      _relPt.set(_contactPt.x - com.x, _contactPt.y - com.y, _contactPt.z - com.z);
      _ptVel.crossVectors(_angVel, _relPt).add(_linVel);

      // Steered wheel basis projected onto contact plane
      _steerQuat.setFromAxisAngle(_chassisUp, wheel.steerAngle);
      _wheelFwd.copy(_chassisFwd).applyQuaternion(_steerQuat);
      // Project onto ground tangent plane
      _wheelFwd.addScaledVector(_hitNormal, -_wheelFwd.dot(_hitNormal)).normalize();
      _wheelRight.crossVectors(_wheelFwd, _hitNormal).normalize();

      const vLong = _ptVel.dot(_wheelFwd);
      const vLat = _ptVel.dot(_wheelRight);

      // Update wheel angular velocity with drive + unconditionally stable road traction reaction
      // + overshoot-proof passive braking (service brake + handbrake + engine brake)
      const groundTargetOmega = vLong / wc.radius;
      const wheelLockedByHandbrake = this.handbrake && wc.hasHandbrake;
      if (wheelLockedByHandbrake) {
        wheel.omega = 0; // locked handbrake wheels
      } else {
        // Step 1: active engine driving torque (strictly 0 when throttle is 0)
        let nextOmega = wheel.omega + (driveT / wheel.wheelInertia) * dt;

        // Step 2: road traction reaction torque (passive constraint pulling wheel toward groundTargetOmega).
        // Clamped so it can NEVER overshoot groundTargetOmega (eliminates low-speed stiff-inertia oscillation).
        const tractionFx = wheel.forces.fx + Math.sign(vLong) * wheel.forces.rollingResistanceForce;
        const reactionGain = Math.abs(driveT) > 40 ? 0.34 : 0.65;
        const maxRoadDelta = (Math.abs(tractionFx * wc.radius) * reactionGain / wheel.wheelInertia) * dt;
        const omegaDiff = groundTargetOmega - nextOmega;
        if (Math.abs(omegaDiff) <= maxRoadDelta) {
          nextOmega = groundTargetOmega;
        } else {
          nextOmega += Math.sign(omegaDiff) * maxRoadDelta;
        }

        // Mild clutch/rolling coupling keeps free coasting and slow rolling smooth
        if (brakeStrength < 1) {
          const coupling = Math.abs(driveT) > 40 ? 2.0 : 12.0;
          nextOmega += (groundTargetOmega - nextOmega) * Math.min(1, coupling * dt);
        }

        // Step 3: strict zero-crossing clamp for passive brakes (service brake + engine brake):
        // can decelerate wheel rotation to 0 and hold it there, NEVER reverse wheel spin!
        if (passiveBrakeT > 0.1) {
          const maxDrop = (passiveBrakeT / wheel.wheelInertia) * dt;
          if (Math.abs(nextOmega) <= maxDrop) {
            nextOmega = 0;
          } else {
            nextOmega -= Math.sign(nextOmega) * maxDrop;
          }
        }
        wheel.omega = Math.max(-75, Math.min(75, nextOmega));
      }
      wheel.spinAngle += wheel.omega * dt;

      // Enable elastic static hold only for locked/braked wheels in the true near-zero static band
      // (|vLong| < 0.25 m/s) so hard braking from speed never winds up stored spring energy.
      const holdStatic = (wheelLockedByHandbrake || (brakeStrength > 150 && Math.abs(wheel.omega) < 0.05));
      if (holdStatic && Math.abs(vLong) < 0.25) {
        wheel.staticDeflection += vLong * dt;
        const maxLongF = normalForce * wheel.surface.friction * this.config.tireLongGrip;
        const maxDefl = maxLongF / Math.max(1, 48.0 * normalForce);
        if (Math.abs(wheel.staticDeflection) > maxDefl) {
          wheel.staticDeflection = Math.sign(wheel.staticDeflection) * maxDefl;
        }
      } else {
        wheel.staticDeflection *= Math.max(0, 1 - 24 * dt);
      }

      // Compute combined-slip Pacejka tire forces coupled with soil rut depth, compaction, wetness,
      // wheel damage, surface-specific tire profile, independent wheel PSI, and recovery board boost
      this.damage.getTireModifiers(i, _tireDmgMods);
      const effRadius = wc.radius * _tireDmgMods.radiusScale;
      const wsDmg = this.damage.wheels[i];
      const effPsi = wsDmg?.blownOut
        ? 0
        : wsDmg?.punctured
          ? Math.min(wheel.tirePsi, this.tireSpec.minPsi * 0.8)
          : wheel.tirePsi;
      computeTirePressureModifiers(effPsi, this.tireSpec, wheel.surface.type, _pressureMods);
      const boardBoost = this.recoveryBoards.getTractionBoostAt(
        wheel.contactPoint.x,
        wheel.contactPoint.y,
        wheel.contactPoint.z,
      );
      wheel.tireModel.computeForces(
        normalForce,
        vLong,
        vLat,
        wheel.omega,
        effRadius,
        this.config.tireLongGrip * _tireDmgMods.gripScale * boardBoost,
        this.config.tireLatGrip * _tireDmgMods.gripScale * (boardBoost > 1 ? 1.15 : 1),
        wheel.surface,
        wheel.forces,
        holdStatic,
        wheel.staticDeflection,
        wheel.rutDepth,
        wheel.compaction,
        wetness,
        this.tireProfile,
        _pressureMods,
      );

      // Punctured / blown-out tire extra rolling resistance (smoothly ramped to 0 at standstill)
      if (_tireDmgMods.extraRollingResistance > 0 && Math.abs(vLong) > 0.001) {
        const rrExtra =
          -Math.sign(vLong) * normalForce * _tireDmgMods.extraRollingResistance * Math.min(1, Math.abs(vLong) * 12.0);
        wheel.forces.fx += rrExtra;
        wheel.forces.rollingResistanceForce += Math.abs(rrExtra);
      }

      // Submerged wheel hydrodynamic drag (ZERO drag on dry wheels!) and wet-bed traction scaling
      let viscousDragX = 0;
      let viscousDragZ = 0;
      wheel.waterDragForceN = 0;
      if (wheel.inWater && wheel.waterSubmergedFraction > 0.001) {
        // Reduce tire-ground traction smoothly with submersion depth
        const submergedGripScale = 1.0 - wheel.waterSubmergedFraction * 0.34;
        wheel.forces.fx *= submergedGripScale;
        wheel.forces.fy *= 1.0 - wheel.waterSubmergedFraction * 0.28;

        // Relative velocity between wheel and moving water current
        const rvx = _ptVel.x - wheel.waterFlowX;
        const rvz = _ptVel.z - wheel.waterFlowZ;
        const relSpd = Math.hypot(rvx, rvz);
        const frontalArea = wc.width * (wc.radius * 2 * wheel.waterSubmergedFraction);
        const mudBoost = wheel.surface.type === 'mud' ? 1.35 : 1.0;
        const dragCoeff = (PHYSICS_DEFAULTS.waterDensityDrag * 115 * frontalArea * mudBoost);
        const dragMag = dragCoeff * (relSpd + 0.15) * relSpd;
        const clampedDrag = Math.min(normalForce * 0.95 + 1400, dragMag);
        if (relSpd > 0.001) {
          viscousDragX = -(rvx / relSpd) * clampedDrag;
          viscousDragZ = -(rvz / relSpd) * clampedDrag;
          wheel.waterDragForceN = clampedDrag;
        }
      } else if (wheel.surface.sinkDrag > 0.1) {
        const speedMag = Math.hypot(_ptVel.x, _ptVel.z);
        const sinkScale =
          (boardBoost > 1 ? 0.3 : 1.0) *
          this.tireProfile.softSinkScale *
          _pressureMods.softSinkScale;
        viscousDragX = -_ptVel.x * speedMag * wheel.surface.sinkDrag * 18 * sinkScale;
        viscousDragZ = -_ptVel.z * speedMag * wheel.surface.sinkDrag * 18 * sinkScale;
      }

      // Apply longitudinal + lateral tire force slightly above contact patch (reduces unrealistic vault flips)
      _force
        .copy(_wheelFwd)
        .multiplyScalar(wheel.forces.fx)
        .addScaledVector(_wheelRight, wheel.forces.fy);
      _force.x += viscousDragX;
      _force.z += viscousDragZ;

      const forceApplyY = Math.min(_contactPt.y + wc.radius * 0.65, com.y - 0.12);
      this.body.addForceAtPoint(
        { x: _force.x, y: _force.y, z: _force.z },
        { x: _contactPt.x, y: forceApplyY, z: _contactPt.z },
        true,
      );

      // Zero-GC enqueue wheel contact sample for deferred frame-batched terrain deformation
      if (this.terrainDeformation && !wheel.inWater && normalForce > 180) {
        const slipMag = Math.abs(wheel.forces.slipRatio) + Math.abs(wheel.forces.slipAngleRad) * 0.65;
        const speedMag = Math.hypot(_ptVel.x, _ptVel.z);
        this.terrainDeformation.enqueueWheelStamp(
          wheel.contactPoint.x,
          wheel.contactPoint.z,
          _wheelFwd.x,
          _wheelFwd.z,
          wc.width,
          wc.radius,
          normalForce,
          speedMag,
          slipMag,
          wheel.surface.type,
          dt,
        );
      }
    }

    // Phase 3c: Distributed chassis buoyancy, hydrodynamic drag, angular damping & flooding exposure
    if (this.waterVolume.isEnabled()) {
      const lvW = this.body.linvel();
      const avW = this.body.angvel();
      this.waterState.stepBuoyancy(
        this.waterVolume,
        _currPos.x,
        _currPos.y,
        _currPos.z,
        _currQuat.x,
        _currQuat.y,
        _currQuat.z,
        _currQuat.w,
        lvW.x,
        lvW.y,
        lvW.z,
        avW.x,
        avW.y,
        avW.z,
        (fx, fy, fz, px, py, pz) => {
          this.body.addForceAtPoint({ x: fx, y: fy, z: fz }, { x: px, y: py, z: pz }, true);
        },
      );

      // Gentle angular damping when chassis hull is partially or fully submerged
      if (this.waterState.submergedFraction > 0.05) {
        const angDamp = Math.max(0.75, 1 - this.waterState.spec.angularDragCoeff * this.waterState.submergedFraction * dt);
        this.body.setAngvel(
          { x: avW.x * angDamp, y: avW.y * angDamp, z: avW.z * angDamp },
          true,
        );
      }

      this.waterState.stepExposure(dt, Math.hypot(lvW.x, lvW.z), this.damage);
    }

    // Phase 3d: Spring-damper winch cable forces (independent of throttle & engine stall)
    {
      const lvW = this.body.linvel();
      const avW = this.body.angvel();
      const winchEvt = this.winch.step(
        dt,
        _currPos.x,
        _currPos.y,
        _currPos.z,
        _currQuat.x,
        _currQuat.y,
        _currQuat.z,
        _currQuat.w,
        lvW.x,
        lvW.y,
        lvW.z,
        avW.x,
        avW.y,
        avW.z,
        (fx, fy, fz, px, py, pz) => {
          this.body.addForceAtPoint({ x: fx, y: fy, z: fz }, { x: px, y: py, z: pz }, true);
        },
      );
      if (winchEvt.cableBroke || winchEvt.anchorFailed || winchEvt.overheatedNow) {
        this.onWinchEvent?.(winchEvt);
      }
    }

    // Phase 3b: Underbody skidplate / bellypan / differential contact against deformed soil & center berms
    if (this.terrainDeformation && baseHitCount >= 2 && deformableGroundedCount > 0) {
      const avgX = sumBaseX / baseHitCount;
      const avgY = sumBaseY / baseHitCount;
      const avgZ = sumBaseZ / baseHitCount;
      const nLen = Math.hypot(sumBaseNx, sumBaseNy, sumBaseNz);
      const nX = nLen > 1e-4 ? sumBaseNx / nLen : 0;
      const nY = Math.max(0.45, nLen > 1e-4 ? sumBaseNy / nLen : 1);
      const nZ = nLen > 1e-4 ? sumBaseNz / nLen : 0;
      const soilSoftness = primaryMudWeight / deformableGroundedCount;
      const kBelly = this.config.massKg * 14.0;
      const cBelly = this.config.massKg * 2.2;
      const maxProbeSupport = this.config.massKg * 9.81 * 0.28;
      const muBelly = 0.26 + soilSoftness * 0.24 + wetness * 0.1;

      for (let i = 0; i < this.underbodyProbes.length; i++) {
        const probe = this.underbodyProbes[i];
        _probeWorld
          .set(probe.x, probe.y, probe.z)
          .applyQuaternion(_currQuat)
          .add(_currPos);

        const basePlaneY = avgY - (nX * (_probeWorld.x - avgX) + nZ * (_probeWorld.z - avgZ)) / nY;
        const deformY = this.terrainDeformation.getHeightOffsetAt(_probeWorld.x, _probeWorld.z);
        const surfY = basePlaneY + deformY;
        const penetration = surfY - _probeWorld.y;

        if (penetration > 0) {
          this.underbodyContact = true;
          if (penetration > this.underbodyPenetration) {
            this.underbodyPenetration = penetration;
          }

          _relPt.set(_probeWorld.x - com.x, _probeWorld.y - com.y, _probeWorld.z - com.z);
          _ptVel.crossVectors(_angVel, _relPt).add(_linVel);

          const rawSupport = (penetration * kBelly + Math.max(0, -_ptVel.y) * cBelly) * probe.areaScale;
          const fNorm = Math.min(maxProbeSupport, Math.max(0, rawSupport));

          const hSpeed = Math.hypot(_ptVel.x, _ptVel.z);
          const dragRamp = Math.min(1, hSpeed * 8.0);
          const dragMag = fNorm * muBelly * dragRamp;
          this.underbodyDragN += dragMag;

          _force.set(
            hSpeed > 1e-4 ? -(_ptVel.x / hSpeed) * dragMag : 0,
            fNorm * nY,
            hSpeed > 1e-4 ? -(_ptVel.z / hSpeed) * dragMag : 0,
          );

          const applyY = Math.min(_probeWorld.y, com.y - 0.08);
          this.body.addForceAtPoint(
            { x: _force.x, y: _force.y, z: _force.z },
            { x: _probeWorld.x, y: applyY, z: _probeWorld.z },
            true,
          );
        }
      }
    }

    // Phase 4: Aerodynamic quadratic drag
    const speedSq = _linVel.lengthSq();
    if (speedSq > 0.5) {
      const speed = Math.sqrt(speedSq);
      const dragMag = this.config.aeroDrag * speedSq;
      this.body.addForce(
        {
          x: -(_linVel.x / speed) * dragMag,
          y: -(_linVel.y / speed) * dragMag * 0.5,
          z: -(_linVel.z / speed) * dragMag,
        },
        true,
      );
    }

    this.lastPosition.copy(_currPos);
  }

  /**
   * Interpolates visual vehicle rig between previous and current physics states
   * and updates independent wheel articulation, coilover struts, brake lights & steering wheel.
   */
  syncVisual(
    alpha: number,
    showDebugLines = false,
    cockpitActive = false,
    elapsedSec = 0,
  ): void {
    const t = this.body.translation();
    const r = this.body.rotation();
    _currPos.set(t.x, t.y, t.z);
    _currQuat.set(r.x, r.y, r.z, r.w);

    _prevPos.copy(this.prevPos);
    _prevQuat.copy(this.prevQuat);

    _interpPos.lerpVectors(_prevPos, _currPos, alpha);
    _interpQuat.copy(_prevQuat).slerp(_currQuat, alpha);

    this.visual.root.position.copy(_interpPos);
    this.visual.root.quaternion.copy(_interpQuat);

    // Subtle visual engine idle/rev micro-vibration on chassis group (never moves physics body!)
    const rpmFrac = Math.max(0, Math.min(1, this.drivetrain.transmission.rpm / this.config.maxRpm));
    const vibAmp = (0.002 + this.throttle * 0.003) * (1 - Math.min(0.6, this.getSpeedMs() * 0.05));
    this.visual.chassisGroup.position.y = Math.sin(elapsedSec * (32 + rpmFrac * 42)) * vibAmp;

    // Update headlights & taillights (respecting independent cracked/dead bulb states)
    const brakingNow = this.brake > 0.08 || this.handbrake;
    updateDamagedLightOutputs(this.visual, this.damage, this.headlightsOn, brakingNow, elapsedSec);
    this.visual.reverseLightMat.emissiveIntensity = this.drivetrain.transmission.gear === -1 ? 2.4 : 0.04;

    // Event-driven visual damage sync (only re-runs when damage changes or a blown-out tire wobbles)
    let anyBlown = false;
    for (let i = 0; i < this.damage.wheels.length; i++) {
      if (this.damage.wheels[i].blownOut) {
        anyBlown = true;
        break;
      }
    }
    if (this.damage.visualDirty || anyBlown) {
      applyVisualDamageToRig(this.visual, this.damage, elapsedSec);
      this.damage.visualDirty = false;
    }

    // Subtle amber corner turn indicators blink on strong steering inputs
    const blinkOn = Math.floor(elapsedSec * 2.6) % 2 === 0;
    this.visual.leftBlinkMat.emissiveIntensity = this.steerRad > 0.22 && blinkOn ? 2.8 : 0.12;
    this.visual.rightBlinkMat.emissiveIntensity = this.steerRad < -0.22 && blinkOn ? 2.8 : 0.12;

    // Progressive mud splash tinting on lower rocker panels (washes off slightly in shallow water!)
    let drivingInMud = false;
    let drivingInWater = false;
    const speed = this.getSpeedMs();
    for (const w of this.wheels) {
      if (w.grounded && w.surface.type === 'mud' && speed > 1.2) drivingInMud = true;
      if (w.inWater && speed > 0.8) drivingInWater = true;
    }
    if (drivingInMud) {
      this.mudLevel = Math.min(1, this.mudLevel + 0.006);
    } else if (drivingInWater) {
      this.mudLevel = Math.max(0, this.mudLevel - 0.012);
    }
    this.tmpColor.copy(this.basePaintColor).lerp(this.mudColor, this.mudLevel * 0.82);
    this.visual.lowerMudMat.color.copy(this.tmpColor);
    this.visual.lowerMudMat.roughness = 0.72 + this.mudLevel * 0.24;

    if (this.visual.steeringWheel) {
      this.visual.steeringWheel.rotation.z = this.steerRad * 2.6;
    }

    // Render detailed cockpit interior ONLY when in cockpit camera view
    this.visual.cockpit.group.visible = cockpitActive;
    if (cockpitActive) {
      this.visual.cockpit.update(
        speed * 3.6,
        this.drivetrain.transmission.rpm,
        this.config.maxRpm,
        this.drivetrain.transmission.gear,
        this.throttle,
        this.brake,
      );
    }

    // Articulating wheels & coilover struts
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      const rig = this.visual.wheels[i];
      const wc = wheel.config;

      // Exact wheel hub position in chassis local space
      const wheelY = wc.localY - wheel.suspension.springLength;
      rig.pivot.position.set(wc.localX, wheelY, wc.localZ);
      rig.pivot.rotation.y = wheel.steerAngle;
      rig.spinGroup.rotation.x = -wheel.spinAngle;

      // Align coilover strut from chassis upper mount to wheel hub
      _localWheelPos.set(wc.localX * 0.92, wheelY + 0.06, wc.localZ);
      _strutDir.subVectors(_localWheelPos, rig.mountLocal);
      const len = Math.max(0.1, _strutDir.length());
      rig.strut.position.copy(rig.mountLocal).addScaledVector(_strutDir, 0.5);
      rig.strut.scale.set(1, len, 1);
      rig.strut.quaternion.setFromUnitVectors(_upAxis, _strutDir.normalize());
    }

    // Optional suspension raycast visualization
    if (this.visual.debugLines) {
      this.visual.debugLines.visible = showDebugLines;
      if (showDebugLines) {
        const posAttr = this.visual.debugLines.geometry.getAttribute('position') as THREE.BufferAttribute;
        const colAttr = this.visual.debugLines.geometry.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < this.wheels.length; i++) {
          const w = this.wheels[i];
          const wc = w.config;
          const idx = i * 2;
          posAttr.setXYZ(idx, wc.localX, wc.localY, wc.localZ);
          posAttr.setXYZ(idx + 1, wc.localX, wc.localY - w.suspension.springLength - wc.radius, wc.localZ);
          const comp = w.suspensionCompressionRatio;
          if (w.grounded) {
            colAttr.setXYZ(idx, comp, 1 - comp * 0.55, 0.15);
            colAttr.setXYZ(idx + 1, comp, 1 - comp * 0.55, 0.15);
          } else {
            colAttr.setXYZ(idx, 0.6, 0.6, 0.6);
            colAttr.setXYZ(idx + 1, 0.6, 0.6, 0.6);
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }
    }
  }

  getWheelTelemetry(): WheelTelemetry[] {
    return this.wheels.map((w) => ({
      id: w.config.id,
      grounded: w.grounded,
      compression: w.suspensionCompressionRatio,
      surface: w.surface.label,
      slipRatio: w.forces.slipRatio,
      slipAngleDeg: (w.forces.slipAngleRad * 180) / Math.PI,
      normalForce: Math.round(w.suspension.force),
      inWater: w.inWater,
      waterDepth: w.waterDepth,
      submergedFraction: w.waterSubmergedFraction,
    }));
  }

  dispose(): void {
    this.winch.detach();
    this.physics.world.removeCollider(this.collider, false);
    this.physics.world.removeRigidBody(this.body);
  }
}
