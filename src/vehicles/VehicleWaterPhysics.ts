import type { VehicleConfig } from './VehicleConfig';
import type { VehicleDamage } from './VehicleDamage';
import {
  computeProbeSubmergedFraction,
  createWaterSample,
  type WaterSample,
  type WaterVolume,
} from '../physics/WaterVolume';

/**
 * Pure, deterministic buoyancy, hydrodynamic drag, engine flooding, and electrical
 * exposure solver. Uses preallocated per-vehicle buoyancy sampling points and zero
 * heap allocations inside the 120 Hz physics loop.
 */

export const WATER_DENSITY_KG_M3 = 1000;
const GRAVITY = 9.81;

export interface BuoyancyPointConfig {
  localX: number;
  localY: number;
  localZ: number;
  halfHeight: number;
  volumeM3: number; // share of sealed hull displacement volume at this sample point
  dragAreaM2: number;
}

export interface VehicleWaterSpec {
  /** Engine air intake location in chassis local space (m) */
  intakeLocalX: number;
  intakeLocalY: number;
  intakeLocalZ: number;
  /** Electrical fuse/ECU height in chassis local space (m) */
  electricalLocalY: number;
  /** Transmission/differential breather height in chassis local space (m) */
  drivetrainLocalY: number;
  /** Total sealed displacement volume (m^3) - intentionally < mass/rho so off-road rigs settle onto riverbeds */
  totalHullVolumeM3: number;
  /** Distributed buoyancy sampling points */
  points: BuoyancyPointConfig[];
  /** Linear damping scale inside water per fully submerged chassis */
  linearDragCoeff: number;
  /** Angular damping coefficient inside water */
  angularDragCoeff: number;
}

export function buildVehicleWaterSpec(config: VehicleConfig): VehicleWaterSpec {
  const hx = config.chassisHalfExtents.x;
  const hy = config.chassisHalfExtents.y;
  const hz = config.chassisHalfExtents.z;
  const isTruck = config.id === 'truck6x6';
  const isSuv = config.id === 'suv';

  // Target realistic buoyant fraction (~52–64% of dry weight when fully submerged)
  // Heavy Titan 6x6 sits lower/steadier; lighter Atlas SUV feels slightly more buoyant
  const targetBuoyancyRatio = isTruck ? 0.54 : isSuv ? 0.64 : 0.59;
  const totalHullVolumeM3 = (config.massKg * targetBuoyancyRatio) / WATER_DENSITY_KG_M3;

  // 8 distributed hull sample points (4 lower + 4 upper corners) -> natural pitch/roll/heave
  // Expedition 6x6 gets high snorkel intake; pickup & SUV have realistic hood-top intake height
  const intakeLocalY = isTruck ? hy + 0.42 : isSuv ? hy + 0.14 : hy + 0.16;
  const electricalLocalY = isTruck ? hy + 0.12 : hy * 0.35;
  const drivetrainLocalY = -hy * 0.35;

  const xs = [-hx * 0.72, hx * 0.72];
  const zs = [-hz * 0.76, hz * 0.76];
  const points: BuoyancyPointConfig[] = [];
  const lowerShare = (totalHullVolumeM3 * 0.68) / 4;
  const upperShare = (totalHullVolumeM3 * 0.32) / 4;
  const dragArea = (hx * hy * 2.1) / 4;

  for (let zi = 0; zi < 2; zi++) {
    for (let xi = 0; xi < 2; xi++) {
      // Lower hull cell (frame, sills, floorpan)
      points.push({
        localX: xs[xi],
        localY: -hy * 0.55,
        localZ: zs[zi],
        halfHeight: hy * 0.45,
        volumeM3: lowerShare,
        dragAreaM2: dragArea * 1.1,
      });
      // Upper hull cell (engine bay, cab lower doors)
      points.push({
        localX: xs[xi],
        localY: hy * 0.32,
        localZ: zs[zi],
        halfHeight: hy * 0.48,
        volumeM3: upperShare,
        dragAreaM2: dragArea * 0.85,
      });
    }
  }

  return {
    intakeLocalX: isTruck ? hx * 0.78 : hx * 0.42,
    intakeLocalY,
    intakeLocalZ: -hz * 0.62,
    electricalLocalY,
    drivetrainLocalY,
    totalHullVolumeM3,
    points,
    linearDragCoeff: isTruck ? 0.52 : 0.46,
    angularDragCoeff: isTruck ? 3.2 : 2.8,
  };
}

export interface BuoyancyForceOutput {
  totalBuoyancyN: number;
  totalDragN: number;
  submergedFraction: number;
  submergedPoints: number;
  maxDepth: number;
  avgDepth: number;
  intakeDepth: number;
  flowSpeed: number;
  turbidity: number;
}

export interface ExposureUpdateResult {
  newlyStalled: boolean;
  warningLevel: number; // 0 = safe, 1 = wading, 2 = flooding warning, 3 = critical/stalled
}

/**
 * Per-vehicle stateful water interaction controller:
 * tracks engine flooding, electrical exposure, drivetrain breather exposure,
 * hydrolock stalling, and cached diagnostics.
 */
export class VehicleWaterState {
  public readonly spec: VehicleWaterSpec;
  public readonly sample: WaterSample = createWaterSample();
  public readonly pointSubmerged: Float32Array;

  // Persistent exposure accumulators (0..1)
  public engineExposure = 0; // rises when intake is submerged or heavily splashed
  public electricalExposure = 0; // rises during sustained deep hull immersion
  public drivetrainExposure = 0; // rises slowly when differential/transmission stays submerged
  public engineStalled = false; // hydrolock / severe flooding stall

  // Cached per-step telemetry
  public submergedFraction = 0;
  public submergedPoints = 0;
  public maxDepth = 0;
  public avgDepth = 0;
  public intakeDepth = 0;
  public totalBuoyancyN = 0;
  public totalDragN = 0;
  public flowSpeed = 0;
  public turbidity = 0;
  public bowWaveStrength = 0; // 0..1 visual wake/bow-wave intensity

  // Scratch vectors (zero GC)
  private readonly _pFx: Float32Array;
  private readonly _pFy: Float32Array;
  private readonly _pFz: Float32Array;
  private readonly _pWx: Float32Array;
  private readonly _pWy: Float32Array;
  private readonly _pWz: Float32Array;
  private readonly baseIntakeLocalY: number;

  constructor(public readonly config: VehicleConfig) {
    this.spec = buildVehicleWaterSpec(config);
    this.baseIntakeLocalY = this.spec.intakeLocalY;
    const n = this.spec.points.length;
    this.pointSubmerged = new Float32Array(n);
    this._pFx = new Float32Array(n);
    this._pFy = new Float32Array(n);
    this._pFz = new Float32Array(n);
    this._pWx = new Float32Array(n);
    this._pWy = new Float32Array(n);
    this._pWz = new Float32Array(n);
  }

  setSnorkelLiftMeters(liftM: number): void {
    const safe = Math.max(0, Math.min(0.85, Number.isFinite(liftM) ? liftM : 0));
    this.spec.intakeLocalY = this.baseIntakeLocalY + safe;
  }

  reset(): void {
    this.engineExposure = 0;
    this.electricalExposure = 0;
    this.drivetrainExposure = 0;
    this.engineStalled = false;
    this.submergedFraction = 0;
    this.submergedPoints = 0;
    this.maxDepth = 0;
    this.avgDepth = 0;
    this.intakeDepth = 0;
    this.totalBuoyancyN = 0;
    this.totalDragN = 0;
    this.flowSpeed = 0;
    this.turbidity = 0;
    this.bowWaveStrength = 0;
    this.pointSubmerged.fill(0);
  }

  /**
   * Computes distributed buoyancy forces & hydrodynamic drag in world space
   * for all preallocated hull points. Invokes callback `applyForce(fx, fy, fz, wx, wy, wz)`.
   */
  stepBuoyancy(
    water: WaterVolume,
    posX: number,
    posY: number,
    posZ: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    linVx: number,
    linVy: number,
    linVz: number,
    angVx: number,
    angVy: number,
    angVz: number,
    applyForceAtPoint: (fx: number, fy: number, fz: number, px: number, py: number, pz: number) => void,
  ): void {
    const pts = this.spec.points;
    const n = pts.length;

    if (!water.isEnabled()) {
      this.submergedFraction = 0;
      this.submergedPoints = 0;
      this.maxDepth = 0;
      this.avgDepth = 0;
      this.intakeDepth = 0;
      this.totalBuoyancyN = 0;
      this.totalDragN = 0;
      this.flowSpeed = 0;
      this.turbidity = 0;
      this.bowWaveStrength = 0;
      return;
    }

    // Quaternion rotation helper (avoid allocating THREE.Vector3 inside pure module)
    const tx = 2 * qx;
    const ty = 2 * qy;
    const tz = 2 * qz;
    const qxx = tx * qx;
    const qyy = ty * qy;
    const qzz = tz * qz;
    const qxy = tx * qy;
    const qxz = tx * qz;
    const qyz = ty * qz;
    const qwx = qw * tx;
    const qwy = qw * ty;
    const qwz = qw * tz;

    const r00 = 1 - (qyy + qzz);
    const r01 = qxy - qwz;
    const r02 = qxz + qwy;
    const r10 = qxy + qwz;
    const r11 = 1 - (qxx + qzz);
    const r12 = qyz - qwx;
    const r20 = qxz - qwy;
    const r21 = qyz + qwx;
    const r22 = 1 - (qxx + qyy);

    const maxPointUpN = this.config.massKg * GRAVITY * 0.45; // hard clamp prevents sudden pop impulses
    let sumVol = 0;
    let sumDepth = 0;
    let maxD = 0;
    let subPts = 0;
    let totalUp = 0;
    let totalDrag = 0;
    let maxFlow = 0;
    let maxTurb = 0;

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const rx = r00 * p.localX + r01 * p.localY + r02 * p.localZ;
      const ry = r10 * p.localX + r11 * p.localY + r12 * p.localZ;
      const rz = r20 * p.localX + r21 * p.localY + r22 * p.localZ;

      const wx = posX + rx;
      const wy = posY + ry;
      const wz = posZ + rz;

      water.sampleAt(wx, wy, wz, this.sample);
      const frac = this.sample.surfaceY > -900
        ? computeProbeSubmergedFraction(wy, p.halfHeight, this.sample.surfaceY)
        : 0;
      this.pointSubmerged[i] = frac;

      if (frac <= 0.001) {
        this._pFx[i] = 0;
        this._pFy[i] = 0;
        this._pFz[i] = 0;
        continue;
      }

      subPts++;
      const depthAtBottom = Math.max(0, this.sample.surfaceY - (wy - p.halfHeight));
      if (depthAtBottom > maxD) maxD = depthAtBottom;
      sumDepth += depthAtBottom;
      sumVol += p.volumeM3 * frac;
      const fSpd = Math.hypot(this.sample.flowX, this.sample.flowZ);
      if (fSpd > maxFlow) maxFlow = fSpd;
      if (this.sample.turbidity > maxTurb) maxTurb = this.sample.turbidity;

      // Archimedes upward buoyancy force F_b = rho * g * V_sub
      const buoyN = Math.min(maxPointUpN, WATER_DENSITY_KG_M3 * GRAVITY * p.volumeM3 * frac);
      totalUp += buoyN;

      // Point velocity relative to moving water (vPoint = linVel + angVel x r)
      const pvx = linVx + (angVy * rz - angVz * ry) - this.sample.flowX;
      const pvy = linVy + (angVz * rx - angVx * rz) - this.sample.flowY;
      const pvz = linVz + (angVx * ry - angVy * rx) - this.sample.flowZ;
      const relSpd = Math.hypot(pvx, pvy, pvz);

      // Quadratic + light linear hydrodynamic drag (stable at low and high entry speeds)
      const dragScale = this.spec.linearDragCoeff * WATER_DENSITY_KG_M3 * p.dragAreaM2 * frac * 0.28;
      const kDrag = (dragScale * Math.min(8, relSpd) + dragScale * 0.65);
      const maxDrag = maxPointUpN * 1.1;
      let dfx = -pvx * kDrag;
      let dfy = -pvy * kDrag * 1.65; // slightly stronger vertical heave damping prevents bouncing
      let dfz = -pvz * kDrag;
      const dMag = Math.hypot(dfx, dfy, dfz);
      if (dMag > maxDrag) {
        const s = maxDrag / dMag;
        dfx *= s;
        dfy *= s;
        dfz *= s;
      }
      totalDrag += Math.min(dMag, maxDrag);

      this._pFx[i] = dfx;
      this._pFy[i] = buoyN + dfy;
      this._pFz[i] = dfz;
      this._pWx[i] = wx;
      this._pWy[i] = wy;
      this._pWz[i] = wz;
    }

    // Apply all submerged buoyancy & drag forces
    for (let i = 0; i < n; i++) {
      if (this.pointSubmerged[i] > 0.001) {
        applyForceAtPoint(this._pFx[i], this._pFy[i], this._pFz[i], this._pWx[i], this._pWy[i], this._pWz[i]);
      }
    }

    // Sample engine intake world position
    const irx = r00 * this.spec.intakeLocalX + r01 * this.spec.intakeLocalY + r02 * this.spec.intakeLocalZ;
    const iry = r10 * this.spec.intakeLocalX + r11 * this.spec.intakeLocalY + r12 * this.spec.intakeLocalZ;
    const irz = r20 * this.spec.intakeLocalX + r21 * this.spec.intakeLocalY + r22 * this.spec.intakeLocalZ;
    water.sampleAt(posX + irx, posY + iry, posZ + irz, this.sample);
    this.intakeDepth = this.sample.surfaceY > -900 ? this.sample.surfaceY - (posY + iry) : -999;

    this.submergedFraction = Math.min(1, sumVol / Math.max(0.05, this.spec.totalHullVolumeM3));
    this.submergedPoints = subPts;
    this.maxDepth = maxD;
    this.avgDepth = subPts > 0 ? sumDepth / subPts : 0;
    this.totalBuoyancyN = totalUp;
    this.totalDragN = totalDrag;
    this.flowSpeed = maxFlow;
    this.turbidity = maxTurb;

    const speedH = Math.hypot(linVx, linVz);
    this.bowWaveStrength = subPts > 0 ? Math.min(1, this.submergedFraction * (0.28 + speedH * 0.2)) : 0;
  }

  /**
   * Updates engine flooding, electrical exposure, drivetrain breather exposure,
   * and integrates severe flooding directly with VehicleDamage.
   * Safe shallow puddles never damage or stall the vehicle.
   */
  stepExposure(dt: number, speedMs: number, damage: VehicleDamage): ExposureUpdateResult {
    let newlyStalled = false;
    const intakeD = this.intakeDepth;

    // 1. Engine air intake exposure
    if (intakeD > 0) {
      // Actual water over the intake — rapid flooding risk scaled by depth & speed bow wave
      const speedSplash = Math.min(0.6, speedMs * 0.06);
      const rate = 0.09 + Math.min(0.55, intakeD * 0.42) + speedSplash * 0.14;
      this.engineExposure = Math.min(1, this.engineExposure + rate * dt);
    } else if (intakeD > -0.22 && speedMs > 5.0 && this.submergedFraction > 0.2) {
      // Only high-speed splashing right below intake causes mild gradual intake misting
      const splashRate = ((intakeD + 0.22) / 0.22) * Math.min(1, (speedMs - 5.0) / 8.0) * 0.06;
      this.engineExposure = Math.min(0.58, this.engineExposure + splashRate * dt);
    } else if (!this.engineStalled) {
      // Natural drying when safely out of deep water
      this.engineExposure = Math.max(0, this.engineExposure - 0.032 * dt);
    }

    // Progressive engine damage once flooding passes safe margin (never from brief shallow puddle)
    if (this.engineExposure > 0.45 && intakeD > -0.05) {
      const wearFactor = 1.0 + (1 - damage.mechanical.engine) * 0.45; // already worn engines flood faster
      const dmgRate = (this.engineExposure - 0.42) * 0.11 * wearFactor;
      const prev = damage.mechanical.engine;
      damage.mechanical.engine = Math.max(0, prev - dmgRate * dt);
      if (damage.mechanical.engine < prev) {
        damage.visualDirty = true;
      }
    }

    // Hydrolock / severe flooding stall
    if (!this.engineStalled && (this.engineExposure >= 0.92 || damage.mechanical.engine <= 0.02)) {
      if (this.engineExposure >= 0.92) {
        this.engineStalled = true;
        newlyStalled = true;
        damage.mechanical.engine = Math.max(0.05, damage.mechanical.engine - 0.18);
        damage.visualDirty = true;
      }
    }

    // 2. Electrical bay / headlights exposure (only when deep enough to soak lower engine bay/lights)
    if (this.submergedFraction > 0.42 && this.maxDepth > 0.55) {
      const elecRate = (this.submergedFraction - 0.42) * 0.095;
      this.electricalExposure = Math.min(1, this.electricalExposure + elecRate * dt);
      if (this.electricalExposure > 0.5) {
        damage.mechanical.electrical = Math.max(0, damage.mechanical.electrical - (this.electricalExposure - 0.45) * 0.055 * dt);
        damage.visualDirty = true;
      }
    } else {
      this.electricalExposure = Math.max(0, this.electricalExposure - 0.025 * dt);
    }

    // 3. Transmission & drivetrain breather exposure (very slow; tolerates normal crossings)
    if (this.submergedFraction > 0.55 && this.maxDepth > 0.65) {
      const drvRate = (this.submergedFraction - 0.5) * 0.05;
      this.drivetrainExposure = Math.min(1, this.drivetrainExposure + drvRate * dt);
      if (this.drivetrainExposure > 0.65) {
        damage.mechanical.drivetrain = Math.max(0, damage.mechanical.drivetrain - 0.02 * dt);
        damage.mechanical.transmission = Math.max(0, damage.mechanical.transmission - 0.018 * dt);
      }
    } else {
      this.drivetrainExposure = Math.max(0, this.drivetrainExposure - 0.02 * dt);
    }

    let warningLevel = 0;
    if (this.engineStalled) warningLevel = 3;
    else if (this.engineExposure > 0.35 || intakeD > 0) warningLevel = 2;
    else if (this.submergedFraction > 0.12) warningLevel = 1;

    return { newlyStalled, warningLevel };
  }

  /** Scale factor applied to engine torque when wading/flooded (0 when hydrolocked). */
  getEngineFloodTorqueScale(): number {
    if (this.engineStalled) return 0;
    if (this.engineExposure <= 0.35) return 1.0;
    const t = Math.min(1, (this.engineExposure - 0.35) / 0.57);
    return Math.max(0.25, 1.0 - t * 0.65);
  }
}
