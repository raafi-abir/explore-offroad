import type { VehicleConfig } from './VehicleConfig';
import { RecoveryAnchorRegistry, type RecoveryAnchor } from './RecoveryAnchors';

/**
 * Pure, deterministic winch & spring-damper cable physics simulation.
 * Zero Three.js or DOM imports; zero heap allocations inside stepPhysics().
 */

export type WinchEnd = 'front' | 'rear';
export type WinchStatus =
  | 'idle'
  | 'attached'
  | 'retracting'
  | 'extending'
  | 'overheated'
  | 'broken'
  | 'anchor_failed';

export interface WinchConfig {
  maxPullForceN: number; // peak powered pulling capacity
  cableMaxLength: number; // meters
  cableBreakStrengthN: number; // tension threshold causing cable snap
  reelSpeedMs: number; // powered extend/retract speed (m/s)
  cableStiffness: number; // spring constant when taut (N/m)
  cableDamping: number; // axial velocity damping along cable (N*s/m)
  motorHeatRate: number; // heat accumulation per second at full load
  motorCoolRate: number; // passive cooling per second
  frontAttachLocal: { x: number; y: number; z: number };
  rearAttachLocal: { x: number; y: number; z: number };
}

export function buildWinchConfig(config: VehicleConfig): WinchConfig {
  const hz = config.chassisHalfExtents.z;
  const hy = config.chassisHalfExtents.y;
  if (config.id === 'truck6x6') {
    return {
      maxPullForceN: 48000,
      cableMaxLength: 34,
      cableBreakStrengthN: 64000,
      reelSpeedMs: 2.0,
      cableStiffness: 62000,
      cableDamping: 5200,
      motorHeatRate: 0.055,
      motorCoolRate: 0.05,
      frontAttachLocal: { x: 0, y: -hy * 0.22, z: -hz - 0.16 },
      rearAttachLocal: { x: 0, y: -hy * 0.2, z: hz + 0.16 },
    };
  }
  if (config.id === 'suv') {
    return {
      maxPullForceN: 22500,
      cableMaxLength: 24,
      cableBreakStrengthN: 31500,
      reelSpeedMs: 2.55,
      cableStiffness: 38000,
      cableDamping: 3200,
      motorHeatRate: 0.085,
      motorCoolRate: 0.072,
      frontAttachLocal: { x: 0, y: -hy * 0.24, z: -hz - 0.14 },
      rearAttachLocal: { x: 0, y: -hy * 0.22, z: hz + 0.14 },
    };
  }
  // Ranger 4x4 pickup
  return {
    maxPullForceN: 26000,
    cableMaxLength: 26,
    cableBreakStrengthN: 36000,
    reelSpeedMs: 2.3,
    cableStiffness: 42000,
    cableDamping: 3600,
    motorHeatRate: 0.078,
    motorCoolRate: 0.064,
    frontAttachLocal: { x: 0, y: -hy * 0.24, z: -hz - 0.15 },
    rearAttachLocal: { x: 0, y: -hy * 0.22, z: hz + 0.15 },
  };
}

export interface WinchEventResult {
  cableBroke: boolean;
  anchorFailed: boolean;
  overheatedNow: boolean;
  tensionN: number;
  appliedForceN: number;
}

export interface AttachResult {
  ok: boolean;
  reason: '' | 'broken' | 'unavailable' | 'out_of_range' | 'too_close' | 'blocked';
  distance: number;
}

export class WinchSystem {
  public readonly config: WinchConfig;
  private readonly baseConfig: WinchConfig;
  public upgradeLevel = 0;

  public activeEnd: WinchEnd = 'front';
  public anchor: RecoveryAnchor | null = null;
  public attached = false;
  public cableLength = 0; // current unstretched cable pay-out length (m)
  public actualDistance = 0; // current world distance between attach point & anchor
  public tensionN = 0; // axial cable tension (0 when slack)
  public appliedForceN = 0;
  public motorTemp = 0; // 0..1 thermal overload tracker
  public overheated = false;
  public cableCondition = 1; // 0..1 (reaches 0 on break)
  public cableBroken = false;
  public motorCondition = 1; // 0..1
  public status: WinchStatus = 'idle';

  // World-space cached attachment coordinates (updated every step, zero GC)
  public attachWorldX = 0;
  public attachWorldY = 0;
  public attachWorldZ = 0;

  // Last cable force vector (world space)
  public lastForceX = 0;
  public lastForceY = 0;
  public lastForceZ = 0;

  // Powered command (-1 = retract, 0 = hold, +1 = extend)
  public reelCommand = 0;

  // Optional custom local offset (used for testing off-center torque)
  private customAttachLocal: { x: number; y: number; z: number } | null = null;
  private overloadDuration = 0;
  private cooldownTimer = 0;
  private failMessageTimer = 0;

  constructor(private readonly vehicleConfig: VehicleConfig) {
    this.baseConfig = buildWinchConfig(vehicleConfig);
    this.config = {
      ...this.baseConfig,
      frontAttachLocal: { ...this.baseConfig.frontAttachLocal },
      rearAttachLocal: { ...this.baseConfig.rearAttachLocal },
    };
  }

  applyUpgradeLevel(level: number): void {
    const lv = Math.max(0, Math.min(3, Math.floor(Number.isFinite(level) ? level : 0)));
    this.upgradeLevel = lv;
    const isTruck = this.vehicleConfig.id === 'truck6x6';
    const pullStep = isTruck ? 0.12 : 0.14;
    const speedStep = isTruck ? 0.08 : 0.1;
    const lenStep = isTruck ? 2.5 : 2.0;
    this.config.maxPullForceN = Math.round(this.baseConfig.maxPullForceN * (1 + lv * pullStep));
    this.config.cableBreakStrengthN = Math.round(this.baseConfig.cableBreakStrengthN * (1 + lv * (pullStep * 0.92)));
    this.config.reelSpeedMs = Number((this.baseConfig.reelSpeedMs * (1 + lv * speedStep)).toFixed(2));
    this.config.cableMaxLength = this.baseConfig.cableMaxLength + lv * lenStep;
  }

  setCustomAttachOffset(offset: { x: number; y: number; z: number } | null): void {
    this.customAttachLocal = offset;
  }

  getAttachLocal(): { x: number; y: number; z: number } {
    if (this.customAttachLocal) return this.customAttachLocal;
    return this.activeEnd === 'front' ? this.config.frontAttachLocal : this.config.rearAttachLocal;
  }

  computeWorldAttachPoint(
    posX: number,
    posY: number,
    posZ: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
  ): void {
    const loc = this.getAttachLocal();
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

    this.attachWorldX = posX + (1 - (qyy + qzz)) * loc.x + (qxy - qwz) * loc.y + (qxz + qwy) * loc.z;
    this.attachWorldY = posY + (qxy + qwz) * loc.x + (1 - (qxx + qzz)) * loc.y + (qyz - qwx) * loc.z;
    this.attachWorldZ = posZ + (qxz - qwy) * loc.x + (qyz + qwx) * loc.y + (1 - (qxx + qyy)) * loc.z;
  }

  attach(
    target: RecoveryAnchor,
    posX: number,
    posY: number,
    posZ: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    getTerrainHeight?: (x: number, z: number) => number,
  ): AttachResult {
    if (this.cableBroken) {
      return { ok: false, reason: 'broken', distance: 0 };
    }
    if (!target.available || target.broken) {
      return { ok: false, reason: 'unavailable', distance: 0 };
    }

    this.computeWorldAttachPoint(posX, posY, posZ, qx, qy, qz, qw);
    const dx = target.x - this.attachWorldX;
    const dy = target.y - this.attachWorldY;
    const dz = target.z - this.attachWorldZ;
    const dist = Math.hypot(dx, dy, dz);

    if (dist < 1.2) {
      return { ok: false, reason: 'too_close', distance: dist };
    }
    if (dist > this.config.cableMaxLength) {
      return { ok: false, reason: 'out_of_range', distance: dist };
    }
    if (RecoveryAnchorRegistry.isBlockedByTerrain(this.attachWorldX, this.attachWorldY, this.attachWorldZ, target.x, target.y, target.z, getTerrainHeight)) {
      return { ok: false, reason: 'blocked', distance: dist };
    }

    this.anchor = target;
    this.attached = true;
    this.cableLength = Math.min(this.config.cableMaxLength, dist);
    this.actualDistance = dist;
    this.tensionN = 0;
    this.appliedForceN = 0;
    this.reelCommand = 0;
    this.status = this.overheated ? 'overheated' : 'attached';
    this.failMessageTimer = 0;
    return { ok: true, reason: '', distance: dist };
  }

  detach(statusOverride: WinchStatus = 'idle'): void {
    if (this.anchor) {
      this.anchor.stress = 0;
    }
    this.anchor = null;
    this.attached = false;
    this.cableLength = 0;
    this.actualDistance = 0;
    this.tensionN = 0;
    this.appliedForceN = 0;
    this.lastForceX = 0;
    this.lastForceY = 0;
    this.lastForceZ = 0;
    this.reelCommand = 0;
    this.overloadDuration = 0;
    this.status = this.cableBroken ? 'broken' : statusOverride;
    if (statusOverride === 'anchor_failed') {
      this.failMessageTimer = 2.6;
    }
  }

  stop(): void {
    this.reelCommand = 0;
  }

  repair(): void {
    this.cableBroken = false;
    this.cableCondition = 1;
    this.motorCondition = 1;
    this.motorTemp = 0;
    this.overheated = false;
    this.overloadDuration = 0;
    this.cooldownTimer = 0;
    if (!this.attached) {
      this.status = 'idle';
    }
  }

  /**
   * Fixed-timestep 120 Hz winch cable solver.
   * Zero allocations. Applies tension force ONLY when stretched beyond cableLength.
   */
  step(
    dt: number,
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
  ): WinchEventResult {
    const res: WinchEventResult = _stepOut;
    res.cableBroke = false;
    res.anchorFailed = false;
    res.overheatedNow = false;
    res.tensionN = 0;
    res.appliedForceN = 0;

    // Passive motor cooling
    const cooling = this.reelCommand === 0 || this.overheated ? this.config.motorCoolRate : this.config.motorCoolRate * 0.3;
    this.motorTemp = Math.max(0, this.motorTemp - cooling * dt);
    if (this.overheated) {
      this.cooldownTimer -= dt;
      if (this.motorTemp <= 0.42 && this.cooldownTimer <= 0) {
        this.overheated = false;
      }
    }
    if (this.failMessageTimer > 0) {
      this.failMessageTimer -= dt;
      if (this.failMessageTimer <= 0 && !this.attached && !this.cableBroken) {
        this.status = 'idle';
      }
    }

    if (!this.attached || !this.anchor) {
      this.tensionN = 0;
      this.appliedForceN = 0;
      this.lastForceX = 0;
      this.lastForceY = 0;
      this.lastForceZ = 0;
      return res;
    }

    if (this.anchor.broken || !this.anchor.available) {
      this.detach('anchor_failed');
      res.anchorFailed = true;
      return res;
    }

    this.computeWorldAttachPoint(posX, posY, posZ, qx, qy, qz, qw);

    const dx = this.anchor.x - this.attachWorldX;
    const dy = this.anchor.y - this.attachWorldY;
    const dz = this.anchor.z - this.attachWorldZ;
    const dist = Math.hypot(dx, dy, dz);
    this.actualDistance = dist;

    if (dist < 0.4) {
      this.tensionN = 0;
      this.appliedForceN = 0;
      return res;
    }

    const dirX = dx / dist;
    const dirY = dy / dist;
    const dirZ = dz / dist;

    // Powered reel extend / retract (independent of throttle; blocked while overheated)
    const motorCap = this.config.maxPullForceN * (0.65 + 0.35 * this.motorCondition);
    let cmd = this.overheated ? 0 : this.reelCommand;
    if (cmd < 0 && this.cableLength <= 1.25) cmd = 0;
    if (cmd > 0 && this.cableLength >= this.config.cableMaxLength) cmd = 0;

    // Realistic winch drum stall: motor stops shortening cable when passive stretch already hits rated pull capacity
    const preStretch = dist - this.cableLength;
    const drumStalled = cmd < 0 && preStretch * this.config.cableStiffness >= motorCap;

    if (cmd !== 0) {
      if (!drumStalled) {
        const loadSlow = cmd < 0 ? Math.max(0.28, 1 - (this.tensionN / Math.max(1, motorCap)) * 0.65) : 1.0;
        this.cableLength = Math.max(
          1.25,
          Math.min(this.config.cableMaxLength, this.cableLength + cmd * this.config.reelSpeedMs * loadSlow * dt),
        );
      }
      this.status = cmd < 0 ? 'retracting' : 'extending';
    } else {
      this.status = this.overheated ? 'overheated' : 'attached';
    }

    // Stretch strictly >= 0 (slack cable produces ZERO pushing force!)
    const stretch = dist - this.cableLength;
    if (stretch <= 0.0005) {
      this.tensionN = 0;
      this.appliedForceN = 0;
      this.lastForceX = 0;
      this.lastForceY = 0;
      this.lastForceZ = 0;
      this.anchor.stress = 0;
      this.overloadDuration = Math.max(0, this.overloadDuration - dt * 2);
      return res;
    }

    // Attachment point world velocity (v + omega x r)
    const rx = this.attachWorldX - posX;
    const ry = this.attachWorldY - posY;
    const rz = this.attachWorldZ - posZ;
    const pvx = linVx + (angVy * rz - angVz * ry);
    const pvy = linVy + (angVz * rx - angVx * rz);
    const pvz = linVz + (angVx * ry - angVy * rx);

    // Rate of distance change: positive when moving AWAY from anchor (stretching)
    const relAlong = -(pvx * dirX + pvy * dirY + pvz * dirZ);

    // Spring-damper cable tension
    const rawSpring = stretch * this.config.cableStiffness;
    const rawDamp = relAlong * this.config.cableDamping;
    let tension = Math.max(0, rawSpring + rawDamp);

    // Cap powered motor tension softly at motorCap while still allowing external shock loads to snap the cable
    if (cmd < 0 && relAlong <= 0.25 && tension > motorCap) {
      tension = motorCap;
    }

    // Motor heat when actively pulling hard
    if (cmd < 0 && tension > motorCap * 0.45) {
      const heatLoad = tension / Math.max(1, motorCap);
      this.motorTemp = Math.min(1, this.motorTemp + this.config.motorHeatRate * heatLoad * dt);
      if (this.motorTemp >= 1.0 && !this.overheated) {
        this.overheated = true;
        this.cooldownTimer = 3.2;
        this.motorCondition = Math.max(0.25, this.motorCondition - 0.12);
        this.status = 'overheated';
        res.overheatedNow = true;
      }
    }

    // Check anchor failure (weak trees/ground anchors can dislodge below cable break strength!)
    this.anchor.stress = Math.min(1, tension / Math.max(1, this.anchor.maxLoadN));
    if (this.anchor.breakable && tension > this.anchor.maxLoadN) {
      this.anchor.broken = true;
      this.anchor.available = false;
      this.detach('anchor_failed');
      res.anchorFailed = true;
      return res;
    }

    // Check cable breaking strength (brief spike tolerance via overloadDuration prevents twitchy snaps)
    if (tension > this.config.cableBreakStrengthN) {
      this.overloadDuration += dt * (tension / this.config.cableBreakStrengthN);
      this.cableCondition = Math.max(0, this.cableCondition - dt * 0.9);
      if (this.overloadDuration > 0.06 || tension > this.config.cableBreakStrengthN * 1.18) {
        this.cableBroken = true;
        this.cableCondition = 0;
        this.detach('broken');
        res.cableBroke = true;
        return res;
      }
    } else {
      this.overloadDuration = Math.max(0, this.overloadDuration - dt * 1.5);
    }

    // Clamp applied force strictly to cable breaking ceiling for simulation stability
    const clampedTension = Math.min(tension, this.config.cableBreakStrengthN * 1.05);
    const fx = dirX * clampedTension;
    const fy = dirY * clampedTension;
    const fz = dirZ * clampedTension;

    this.tensionN = clampedTension;
    this.appliedForceN = clampedTension;
    this.lastForceX = fx;
    this.lastForceY = fy;
    this.lastForceZ = fz;

    // Apply pulling force at actual vehicle attachment point (creates realistic pitch/yaw torque!)
    applyForceAtPoint(fx, fy, fz, this.attachWorldX, this.attachWorldY, this.attachWorldZ);

    // Newton's third law: equal and opposite force on movable anchors (e.g., another vehicle)
    if (this.anchor.movable && this.anchor.applyReactionForce) {
      this.anchor.applyReactionForce(-fx, -fy, -fz, this.anchor.x, this.anchor.y, this.anchor.z);
    }

    res.tensionN = clampedTension;
    res.appliedForceN = clampedTension;
    return res;
  }
}

const _stepOut: WinchEventResult = {
  cableBroke: false,
  anchorFailed: false,
  overheatedNow: false,
  tensionN: 0,
  appliedForceN: 0,
};
