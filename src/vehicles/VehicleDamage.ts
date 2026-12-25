import type { VehicleConfig } from './VehicleConfig';

/**
 * Pure, deterministic vehicle damage, component health, and repair simulation.
 * Zero Three.js or DOM dependencies so it executes identically in the live game
 * runtime and headless Node/Rapier verification tests.
 */

export type BodyZoneId =
  | 'frontBumper'
  | 'rearBumper'
  | 'hood'
  | 'roof'
  | 'frontLeftFender'
  | 'frontRightFender'
  | 'rearLeftFender'
  | 'rearRightFender'
  | 'leftDoor'
  | 'rightDoor'
  | 'leftSide'
  | 'rightSide'
  | 'leftMirror'
  | 'rightMirror'
  | 'headlightLeft'
  | 'headlightRight'
  | 'taillightLeft'
  | 'taillightRight';

export const BODY_ZONE_IDS: BodyZoneId[] = [
  'frontBumper',
  'rearBumper',
  'hood',
  'roof',
  'frontLeftFender',
  'frontRightFender',
  'rearLeftFender',
  'rearRightFender',
  'leftDoor',
  'rightDoor',
  'leftSide',
  'rightSide',
  'leftMirror',
  'rightMirror',
  'headlightLeft',
  'headlightRight',
  'taillightLeft',
  'taillightRight',
];

export interface WheelDamageState {
  id: string;
  tireHealth: number; // 0..1
  suspensionHealth: number; // 0..1
  punctured: boolean; // true when tireHealth < 0.35
  blownOut: boolean; // true when tireHealth <= 0.02
}

export interface MechanicalDamageState {
  engine: number; // 0..1
  transmission: number; // 0..1
  drivetrain: number; // 0..1
  steering: number; // 0..1
  electrical: number; // 0..1 (affected by sustained deep-water immersion)
  steeringBiasRad: number; // persistent pull from front-side steering damage
}

export interface ImpactInfo {
  /** Change in chassis linear velocity magnitude (m/s) */
  deltaSpeed: number;
  /** Physical impulse magnitude (N·s), usually massKg * deltaSpeed */
  impulseNs: number;
  /** Unit impact direction pointing FROM obstacle INTO chassis, in chassis local space (-Z = forward, +X = right, +Y = up) */
  localDirX: number;
  localDirY: number;
  localDirZ: number;
  /** Approximate contact point in chassis local space (m) */
  localPosX: number;
  localPosY: number;
  localPosZ: number;
  /** Material type of struck surface/object */
  material: string;
  /** World contact position for sparks/debris/audio */
  worldPointX: number;
  worldPointY: number;
  worldPointZ: number;
}

export interface DamageEventResult {
  applied: boolean;
  totalDamageDelta: number;
  severity: number; // 0..1 normalized event severity
  isMetalImpact: boolean;
  newlyDamagedParts: string[];
  hitZone: BodyZoneId | 'underbody';
  visualDirty: boolean;
}

export interface TireDamageModifiers {
  gripScale: number;
  extraRollingResistance: number;
  radiusScale: number;
  wobbleAmp: number;
}

export interface SuspensionDamageModifiers {
  stiffnessScale: number;
  dampingScale: number;
  sagMeters: number;
}

export interface DamageSnapshot {
  body: Record<BodyZoneId, number>;
  mechanical: MechanicalDamageState;
  wheels: WheelDamageState[];
  totalImpacts: number;
  overallCondition: number; // 0..1
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const MATERIAL_HARDNESS: Record<string, number> = {
  rock: 1.22,
  metal: 1.35,
  ramp: 0.72,
  wood: 0.78,
  terrain: 0.65,
  dirt: 0.55,
  gravel: 0.68,
  mud: 0.25,
  grass: 0.35,
  water: 0.0,
};

export class VehicleDamage {
  public readonly body: Record<BodyZoneId, number>;
  public readonly mechanical: MechanicalDamageState;
  public readonly wheels: WheelDamageState[];

  public visualDirty = false;
  public totalImpacts = 0;
  public lastCalcMs = 0;
  public lastDamageDelta = 0;

  private readonly halfX: number;
  private readonly halfY: number;
  private readonly halfZ: number;
  private readonly massScale: number;
  private readonly bumperArmor: number;
  private protectionArmor = 1.0;

  constructor(public readonly config: VehicleConfig, bumperStyle: 'standard' | 'bullbar' | 'heavy' = 'standard') {
    this.halfX = config.chassisHalfExtents.x;
    this.halfY = config.chassisHalfExtents.y;
    this.halfZ = config.chassisHalfExtents.z;

    // Heavier vehicles absorb moderate bumps slightly better due to structural frame mass
    this.massScale = Math.max(0.76, Math.min(1.12, 2100 / Math.max(1000, config.massKg)));
    this.bumperArmor = bumperStyle === 'heavy' ? 0.68 : bumperStyle === 'bullbar' ? 0.82 : 1.0;

    this.body = {
      frontBumper: 1,
      rearBumper: 1,
      hood: 1,
      roof: 1,
      frontLeftFender: 1,
      frontRightFender: 1,
      rearLeftFender: 1,
      rearRightFender: 1,
      leftDoor: 1,
      rightDoor: 1,
      leftSide: 1,
      rightSide: 1,
      leftMirror: 1,
      rightMirror: 1,
      headlightLeft: 1,
      headlightRight: 1,
      taillightLeft: 1,
      taillightRight: 1,
    };

    this.mechanical = {
      engine: 1,
      transmission: 1,
      drivetrain: 1,
      steering: 1,
      electrical: 1,
      steeringBiasRad: 0,
    };

    this.wheels = config.wheels.map((wc) => ({
      id: wc.id,
      tireHealth: 1,
      suspensionHealth: 1,
      punctured: false,
      blownOut: false,
    }));
  }

  /**
   * Deterministically applies collision damage based on physical impact velocity,
   * impulse, direction, contact position, material hardness, and vehicle mass.
   */
  applyImpact(impact: ImpactInfo): DamageEventResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const matHard = MATERIAL_HARDNESS[impact.material] ?? 0.9;
    const isMetalImpact =
      impact.material === 'rock' || impact.material === 'metal' || impact.material === 'terrain' || impact.material === 'ramp';

    // Threshold ignores normal suspension bumps, light rock scrapes, and water splashes
    const minSpeed = matHard < 0.4 ? 10.5 : 3.4;
    const impulseSpeed = impact.impulseNs / Math.max(500, this.config.massKg);
    const effectiveSpeed = Math.max(impact.deltaSpeed, impulseSpeed);

    if (matHard <= 0 || effectiveSpeed < minSpeed) {
      return {
        applied: false,
        totalDamageDelta: 0,
        severity: 0,
        isMetalImpact: false,
        newlyDamagedParts: [],
        hitZone: 'frontBumper',
        visualDirty: false,
      };
    }

    // Nonlinear energy scaling: low-speed bumps scratch lightly, high-speed hits crush & deform strongly
    const over = effectiveSpeed - minSpeed;
    const rawEnergy = Math.min(1.35, (over * over) / 210 + over / 36);
    const baseDmg = rawEnergy * matHard * this.massScale * this.protectionArmor;

    if (baseDmg < 0.008) {
      return {
        applied: false,
        totalDamageDelta: 0,
        severity: 0,
        isMetalImpact,
        newlyDamagedParts: [],
        hitZone: 'frontBumper',
        visualDirty: false,
      };
    }

    const newlyDamaged: string[] = [];
    let totalDelta = 0;

    const hitBody = (zone: BodyZoneId, amount: number, armor = 1.0): void => {
      if (amount <= 0.002) return;
      const prev = this.body[zone];
      // Already crumpled zones transmit slightly less extra cosmetic delta but still degrade to 0
      const mult = armor * (prev > 0.35 ? 1.0 : 0.85);
      const next = clamp01(prev - amount * mult);
      const d = prev - next;
      if (d > 0.001) {
        this.body[zone] = next;
        totalDelta += d;
        if (prev > 0.65 && next <= 0.65) newlyDamaged.push(zone);
        else if (prev > 0.15 && next <= 0.15) newlyDamaged.push(zone);
      }
    };

    const hitMech = (key: 'engine' | 'transmission' | 'drivetrain' | 'steering', amount: number): void => {
      if (amount <= 0.002) return;
      const prev = this.mechanical[key];
      const next = clamp01(prev - amount);
      const d = prev - next;
      if (d > 0.001) {
        this.mechanical[key] = next;
        totalDelta += d;
        if (prev > 0.7 && next <= 0.7) newlyDamaged.push(key);
        else if (prev > 0.3 && next <= 0.3) newlyDamaged.push(key);
      }
    };

    // Normalized contact position inside chassis bounds
    const nx = Math.max(-1.2, Math.min(1.2, impact.localPosX / Math.max(0.2, this.halfX)));
    const ny = Math.max(-1.2, Math.min(1.2, impact.localPosY / Math.max(0.2, this.halfY)));
    const nz = Math.max(-1.2, Math.min(1.2, impact.localPosZ / Math.max(0.2, this.halfZ)));

    // Direction magnitudes (local -Z = front, +Z = rear, -X = left, +X = right, +Y = top/roof, -Y = bottom)
    const dirLen = Math.hypot(impact.localDirX, impact.localDirY, impact.localDirZ) || 1;
    const dx = impact.localDirX / dirLen;
    const dy = impact.localDirY / dirLen;
    const dz = impact.localDirZ / dirLen;

    const frontScore = Math.max(0, dz) * 0.65 + (nz < -0.35 ? 0.5 : 0);
    const rearScore = Math.max(0, -dz) * 0.65 + (nz > 0.35 ? 0.5 : 0);
    const leftScore = Math.max(0, dx) * 0.65 + (nx < -0.35 ? 0.5 : 0);
    const rightScore = Math.max(0, -dx) * 0.65 + (nx > 0.35 ? 0.5 : 0);
    const roofScore = Math.max(0, -dy) * 0.65 + (ny > 0.55 ? 0.55 : 0);
    const underScore = Math.max(0, dy) * 0.65 + (ny < -0.55 ? 0.55 : 0);

    let hitZone: BodyZoneId | 'underbody' = 'frontBumper';
    const isStrong = effectiveSpeed > 7.2;

    if (roofScore >= 0.72 && roofScore >= Math.max(frontScore, rearScore)) {
      // Rollover / roof impact
      hitZone = 'roof';
      hitBody('roof', baseDmg * 1.15);
      if (nx <= 0.15) hitBody('leftMirror', baseDmg * 0.9);
      if (nx >= -0.15) hitBody('rightMirror', baseDmg * 0.9);
      if (isStrong) hitBody('hood', baseDmg * 0.4);
      if (effectiveSpeed > 10.5) hitMech('engine', baseDmg * 0.28);
    } else if (underScore >= 0.72 && underScore >= Math.max(frontScore, rearScore, leftScore, rightScore)) {
      // Hard landing / underside boulder slam
      hitZone = 'underbody';
      if (effectiveSpeed > 6.8) {
        hitMech('transmission', baseDmg * 0.55);
        hitMech('drivetrain', baseDmg * 0.45);
      }
      // Distribute shock to closest wheels/suspension
      this.applyWheelShock(impact.localPosX, impact.localPosZ, baseDmg * 0.42, 0.22, newlyDamaged);
      totalDelta += baseDmg * 0.05;
    } else if (frontScore >= rearScore && frontScore >= Math.max(leftScore, rightScore)) {
      // Frontal impact
      hitZone = 'frontBumper';
      hitBody('frontBumper', baseDmg * 1.15, this.bumperArmor);
      hitBody('hood', baseDmg * 0.78, this.bumperArmor * 0.95 + 0.05);

      const leftBias = nx < 0.25 ? 1.0 : 0.35;
      const rightBias = nx > -0.25 ? 1.0 : 0.35;
      hitBody('frontLeftFender', baseDmg * 0.55 * leftBias);
      hitBody('frontRightFender', baseDmg * 0.55 * rightBias);
      if (nx < 0.3) hitBody('headlightLeft', baseDmg * 0.95 * leftBias, this.bumperArmor);
      if (nx > -0.3) hitBody('headlightRight', baseDmg * 0.95 * rightBias, this.bumperArmor);

      // Engine, steering & front suspension only degrade significantly once bumper absorbs or hit is strong
      const bumperCushion = 0.62 + (1 - this.body.frontBumper) * 0.65;
      if (effectiveSpeed > 6.2 || this.body.frontBumper < 0.5) {
        hitMech('engine', baseDmg * 0.52 * bumperCushion);
        hitMech('steering', baseDmg * 0.48 * bumperCushion);
        // Persistent deterministic pull toward the struck side
        const pullSign = nx < -0.1 ? -1 : nx > 0.1 ? 1 : dx >= 0 ? 1 : -1;
        this.mechanical.steeringBiasRad = Math.max(
          -0.14,
          Math.min(0.14, this.mechanical.steeringBiasRad + pullSign * baseDmg * 0.045 * bumperCushion),
        );
      }
      if (effectiveSpeed > 7.8) {
        hitMech('transmission', baseDmg * 0.24 * bumperCushion);
      }
      this.applyWheelShock(impact.localPosX, -this.halfZ * 0.75, baseDmg * 0.55, 0.55, newlyDamaged);
    } else if (rearScore >= Math.max(leftScore, rightScore)) {
      // Rear impact
      hitZone = 'rearBumper';
      hitBody('rearBumper', baseDmg * 1.15);
      const leftBias = nx < 0.25 ? 1.0 : 0.35;
      const rightBias = nx > -0.25 ? 1.0 : 0.35;
      hitBody('rearLeftFender', baseDmg * 0.55 * leftBias);
      hitBody('rearRightFender', baseDmg * 0.55 * rightBias);
      if (nx < 0.3) hitBody('taillightLeft', baseDmg * 0.92 * leftBias);
      if (nx > -0.3) hitBody('taillightRight', baseDmg * 0.92 * rightBias);
      if (effectiveSpeed > 7.2) {
        hitMech('drivetrain', baseDmg * 0.44);
        hitMech('transmission', baseDmg * 0.26);
      }
      this.applyWheelShock(impact.localPosX, this.halfZ * 0.75, baseDmg * 0.48, 0.48, newlyDamaged);
    } else if (leftScore >= rightScore) {
      // Left side impact
      const isFront = nz < 0;
      hitZone = isFront ? 'frontLeftFender' : 'leftDoor';
      hitBody('leftDoor', baseDmg * 0.95);
      hitBody('leftSide', baseDmg * 0.85);
      if (isFront) {
        hitBody('frontLeftFender', baseDmg * 0.95);
        hitBody('leftMirror', baseDmg * 1.2);
        hitBody('headlightLeft', baseDmg * 0.4);
      } else {
        hitBody('rearLeftFender', baseDmg * 0.9);
        hitBody('taillightLeft', baseDmg * 0.35);
      }
      if (isStrong && isFront) {
        hitMech('steering', baseDmg * 0.52);
        this.mechanical.steeringBiasRad = Math.max(-0.14, this.mechanical.steeringBiasRad - baseDmg * 0.055);
      }
      this.applyWheelShock(-this.halfX, impact.localPosZ, baseDmg * 0.72, 0.72, newlyDamaged);
    } else {
      // Right side impact
      const isFront = nz < 0;
      hitZone = isFront ? 'frontRightFender' : 'rightDoor';
      hitBody('rightDoor', baseDmg * 0.95);
      hitBody('rightSide', baseDmg * 0.85);
      if (isFront) {
        hitBody('frontRightFender', baseDmg * 0.95);
        hitBody('rightMirror', baseDmg * 1.2);
        hitBody('headlightRight', baseDmg * 0.4);
      } else {
        hitBody('rearRightFender', baseDmg * 0.9);
        hitBody('taillightRight', baseDmg * 0.35);
      }
      if (isStrong && isFront) {
        hitMech('steering', baseDmg * 0.52);
        this.mechanical.steeringBiasRad = Math.min(0.14, this.mechanical.steeringBiasRad + baseDmg * 0.055);
      }
      this.applyWheelShock(this.halfX, impact.localPosZ, baseDmg * 0.72, 0.72, newlyDamaged);
    }

    if (totalDelta > 0.001) {
      this.totalImpacts++;
      this.visualDirty = true;
    }
    this.lastDamageDelta = totalDelta;
    if (typeof performance !== 'undefined') {
      this.lastCalcMs = performance.now() - t0;
    }

    return {
      applied: totalDelta > 0.001,
      totalDamageDelta: totalDelta,
      severity: Math.min(1, baseDmg * 1.4),
      isMetalImpact,
      newlyDamagedParts: newlyDamaged,
      hitZone,
      visualDirty: this.visualDirty,
    };
  }

  /**
   * Direct wheel-localized impact damage (supports 4-wheel and 6-wheel configurations equally).
   */
  public applyWheelShock(
    localX: number,
    localZ: number,
    suspAmount: number,
    tireRatio: number,
    newlyDamaged?: string[],
  ): void {
    const wheelsCfg = this.config.wheels;
    for (let i = 0; i < wheelsCfg.length; i++) {
      const wc = wheelsCfg[i];
      const dist = Math.hypot(wc.localX - localX, wc.localZ - localZ);
      const falloff = Math.max(0, 1 - dist / 2.25);
      if (falloff <= 0.05) continue;

      const ws = this.wheels[i];
      const sPrev = ws.suspensionHealth;
      ws.suspensionHealth = clamp01(ws.suspensionHealth - suspAmount * falloff);
      if (newlyDamaged && sPrev > 0.65 && ws.suspensionHealth <= 0.65) {
        newlyDamaged.push(`${ws.id}_susp`);
      }

      const tPrev = ws.tireHealth;
      const tDmg = suspAmount * tireRatio * falloff * 1.15;
      ws.tireHealth = clamp01(ws.tireHealth - tDmg);
      ws.punctured = ws.tireHealth < 0.35;
      ws.blownOut = ws.tireHealth <= 0.02;
      if (newlyDamaged && tPrev >= 0.35 && ws.punctured) {
        newlyDamaged.push(`${ws.id}_puncture`);
      }
      if (newlyDamaged && tPrev > 0.02 && ws.blownOut) {
        newlyDamaged.push(`${ws.id}_blowout`);
      }
    }
  }

  /**
   * Directly damages a single wheel (used by targeted rock strikes or deterministic unit tests).
   */
  public damageWheel(index: number, tireDelta: number, suspDelta: number): void {
    const ws = this.wheels[index];
    if (!ws) return;
    ws.tireHealth = clamp01(ws.tireHealth - Math.max(0, tireDelta));
    ws.suspensionHealth = clamp01(ws.suspensionHealth - Math.max(0, suspDelta));
    ws.punctured = ws.tireHealth < 0.35;
    ws.blownOut = ws.tireHealth <= 0.02;
    this.visualDirty = true;
  }

  public setProtectionArmor(mult: number): void {
    // Hard floor keeps vehicles destructible even at max armor upgrade
    this.protectionArmor = Math.max(0.58, Math.min(1.0, Number.isFinite(mult) ? mult : 1.0));
  }

  public getProtectionArmor(): number {
    return this.protectionArmor;
  }

  getEngineTorqueScale(): number {
    // Limp-home floor keeps vehicle driveable even with severe engine damage (42% min torque)
    return 0.42 + 0.58 * this.mechanical.engine;
  }

  getEngineHeatOffsetC(): number {
    return (1 - this.mechanical.engine) * 20;
  }

  getDrivetrainEfficiencyScale(): number {
    const avg = (this.mechanical.transmission + this.mechanical.drivetrain) * 0.5;
    return 0.56 + 0.44 * avg;
  }

  getSteeringScale(): number {
    return 0.62 + 0.38 * this.mechanical.steering;
  }

  getSteeringBiasRad(): number {
    return this.mechanical.steeringBiasRad * (1 - this.mechanical.steering * 0.65 + 0.35);
  }

  getTireModifiers(index: number, out?: TireDamageModifiers): TireDamageModifiers {
    const ws = this.wheels[index];
    const h = ws ? ws.tireHealth : 1;
    const punctured = ws ? ws.punctured : false;
    const blownOut = ws ? ws.blownOut : false;

    const gripScale = blownOut ? 0.48 : punctured ? 0.68 : 0.8 + 0.2 * h;
    const extraRollingResistance = blownOut ? 0.12 : punctured ? 0.048 : (1 - h) * 0.016;
    const radiusScale = blownOut ? 0.90 : punctured ? 0.96 : 1.0 - (1 - h) * 0.01;
    const wobbleAmp = blownOut ? 0.065 : punctured ? 0.025 : 0;

    if (out) {
      out.gripScale = gripScale;
      out.extraRollingResistance = extraRollingResistance;
      out.radiusScale = radiusScale;
      out.wobbleAmp = wobbleAmp;
      return out;
    }
    return { gripScale, extraRollingResistance, radiusScale, wobbleAmp };
  }

  getSuspensionModifiers(index: number, out?: SuspensionDamageModifiers): SuspensionDamageModifiers {
    const ws = this.wheels[index];
    const h = ws ? ws.suspensionHealth : 1;
    const stiffnessScale = 0.55 + 0.45 * h;
    const dampingScale = 0.38 + 0.62 * h;
    const sagMeters = (1 - h) * 0.055;

    if (out) {
      out.stiffnessScale = stiffnessScale;
      out.dampingScale = dampingScale;
      out.sagMeters = sagMeters;
      return out;
    }
    return { stiffnessScale, dampingScale, sagMeters };
  }

  getOverallCondition(): number {
    let sum = 0;
    let count = 0;
    for (const id of BODY_ZONE_IDS) {
      sum += this.body[id];
      count++;
    }
    sum +=
      this.mechanical.engine +
      this.mechanical.transmission +
      this.mechanical.drivetrain +
      this.mechanical.steering +
      this.mechanical.electrical;
    count += 5;
    for (const w of this.wheels) {
      sum += w.tireHealth + w.suspensionHealth;
      count += 2;
    }
    return count > 0 ? clamp01(sum / count) : 1;
  }

  getRepairCost(): number {
    const wear = 1 - this.getOverallCondition();
    if (wear < 0.005) return 0;
    return Math.max(25, Math.round((wear * 480) / 5) * 5);
  }

  hasAnyDamage(): boolean {
    return this.getOverallCondition() < 0.999;
  }

  repairAll(): void {
    for (const id of BODY_ZONE_IDS) this.body[id] = 1;
    this.mechanical.engine = 1;
    this.mechanical.transmission = 1;
    this.mechanical.drivetrain = 1;
    this.mechanical.steering = 1;
    this.mechanical.electrical = 1;
    this.mechanical.steeringBiasRad = 0;
    for (const w of this.wheels) {
      w.tireHealth = 1;
      w.suspensionHealth = 1;
      w.punctured = false;
      w.blownOut = false;
    }
    this.totalImpacts = 0;
    this.lastDamageDelta = 0;
    this.visualDirty = true;
  }

  toSnapshot(): DamageSnapshot {
    const bodyCopy = { ...this.body };
    return {
      body: bodyCopy,
      mechanical: { ...this.mechanical },
      wheels: this.wheels.map((w) => ({ ...w })),
      totalImpacts: this.totalImpacts,
      overallCondition: this.getOverallCondition(),
    };
  }

  loadSnapshot(snap: DamageSnapshot): void {
    for (const id of BODY_ZONE_IDS) {
      this.body[id] = clamp01(snap.body[id] ?? 1);
    }
    this.mechanical.engine = clamp01(snap.mechanical.engine ?? 1);
    this.mechanical.transmission = clamp01(snap.mechanical.transmission ?? 1);
    this.mechanical.drivetrain = clamp01(snap.mechanical.drivetrain ?? 1);
    this.mechanical.steering = clamp01(snap.mechanical.steering ?? 1);
    this.mechanical.electrical = clamp01(snap.mechanical.electrical ?? 1);
    this.mechanical.steeringBiasRad = snap.mechanical.steeringBiasRad ?? 0;
    const len = Math.min(this.wheels.length, snap.wheels.length);
    for (let i = 0; i < len; i++) {
      const src = snap.wheels[i];
      const dst = this.wheels[i];
      dst.tireHealth = clamp01(src.tireHealth ?? 1);
      dst.suspensionHealth = clamp01(src.suspensionHealth ?? 1);
      dst.punctured = src.punctured ?? dst.tireHealth < 0.35;
      dst.blownOut = src.blownOut ?? dst.tireHealth <= 0.02;
    }
    this.totalImpacts = snap.totalImpacts ?? 0;
    this.visualDirty = true;
  }
}
