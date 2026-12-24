import type { TorquePoint, VehicleConfig } from './VehicleConfig';
import type { TransmissionMode } from '../config/GameConfig';

/**
 * Engine torque curve + multi-speed transmission (Automatic & Manual modes).
 * Gear convention: -1 = Reverse, 0 = Neutral, 1..N = Forward gears.
 */
export class Transmission {
  public gear = 1;
  public rpm: number;
  public shiftTimer = 0;
  public engineTempC = 82;
  private readonly forwardGearCount: number;

  constructor(private readonly config: VehicleConfig) {
    this.rpm = config.idleRpm;
    this.forwardGearCount = config.gearRatios.length - 1;
  }

  reset(): void {
    this.gear = 1;
    this.rpm = this.config.idleRpm;
    this.shiftTimer = 0;
    this.engineTempC = 82;
  }

  getGearRatio(gear = this.gear): number {
    if (gear === 0) return 0;
    if (gear === -1) return this.config.gearRatios[0];
    const idx = Math.max(1, Math.min(this.forwardGearCount, gear));
    return this.config.gearRatios[idx];
  }

  getMaxForwardGear(): number {
    return this.forwardGearCount;
  }

  shiftUp(): boolean {
    if (this.shiftTimer > 0) return false;
    if (this.gear >= this.forwardGearCount) return false;
    this.gear += 1;
    this.shiftTimer = 0.22;
    return true;
  }

  shiftDown(): boolean {
    if (this.shiftTimer > 0) return false;
    if (this.gear <= -1) return false;
    this.gear -= 1;
    this.shiftTimer = 0.22;
    return true;
  }

  setGear(target: number): boolean {
    const clamped = Math.max(-1, Math.min(this.forwardGearCount, target));
    if (clamped === this.gear) return false;
    this.gear = clamped;
    this.shiftTimer = 0.2;
    return true;
  }

  sampleTorqueCurve(rpm: number): number {
    const pts: TorquePoint[] = this.config.torqueCurve;
    if (rpm <= pts[0].rpm) return pts[0].torqueNm;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (rpm <= b.rpm) {
        const t = (rpm - a.rpm) / Math.max(1, b.rpm - a.rpm);
        return a.torqueNm + (b.torqueNm - a.torqueNm) * t;
      }
    }
    return pts[pts.length - 1].torqueNm;
  }

  update(
    dt: number,
    throttle: number,
    avgDrivenWheelOmega: number,
    vehicleForwardSpeed: number,
    mode: TransmissionMode,
    engineTorqueScale = 1,
    drivetrainEffScale = 1,
    engineHeatOffsetC = 0,
  ): { driveTorqueNm: number; engineBrakeTorqueNm: number; shifted: { from: number; to: number } | null } {
    let shifted: { from: number; to: number } | null = null;
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    }

    const ratio = this.getGearRatio(this.gear);
    const totalRatio = ratio * this.config.finalDriveRatio;

    // RPM coupled to driven wheels through transmission
    const wheelRpm = (avgDrivenWheelOmega * 60) / (2 * Math.PI);
    const coupledRpm = this.gear === 0 ? this.config.idleRpm : Math.abs(wheelRpm * totalRatio);

    // Free-rev bias when clutching at low speed / starting off
    const freeRevTarget = this.config.idleRpm + throttle * (this.config.maxRpm * 0.72 - this.config.idleRpm);
    const launchBlend = Math.abs(vehicleForwardSpeed) < 2.2 ? 0.45 : 0.08;
    const targetRpm = Math.max(
      this.config.idleRpm,
      Math.min(this.config.maxRpm, coupledRpm * (1 - launchBlend) + Math.max(coupledRpm, freeRevTarget) * launchBlend),
    );

    const rpmLerp = 1 - Math.exp(-10 * dt);
    this.rpm += (targetRpm - this.rpm) * rpmLerp;

    // Simulated coolant temperature responding gently to engine load & radiator/engine damage
    const targetTemp = 83 + (throttle * 14) + ((this.rpm / this.config.maxRpm) * 11) + engineHeatOffsetC;
    this.engineTempC += (targetTemp - this.engineTempC) * Math.min(1, dt * 0.08);

    // Automatic transmission shifting logic
    if (mode === 'auto' && this.shiftTimer <= 0 && this.gear > 0) {
      if (this.rpm > this.config.shiftUpRpm && this.gear < this.forwardGearCount && vehicleForwardSpeed > 1.5) {
        const from = this.gear;
        this.gear += 1;
        this.shiftTimer = 0.24;
        shifted = { from, to: this.gear };
      } else if (this.rpm < this.config.shiftDownRpm && this.gear > 1) {
        const from = this.gear;
        this.gear -= 1;
        this.shiftTimer = 0.22;
        shifted = { from, to: this.gear };
      }
    }

    // Torque cut during shift clutch engagement or neutral
    if (this.shiftTimer > 0.08 || this.gear === 0) {
      return { driveTorqueNm: 0, engineBrakeTorqueNm: 0, shifted };
    }

    // Drive torque: strictly zero when throttle is zero, strictly signed by gear when positive throttle is applied
    let driveTorqueNm = 0;
    if (throttle > 0.001) {
      const baseTorque = this.sampleTorqueCurve(this.rpm);
      const limiter = this.rpm > this.config.maxRpm * 0.96
        ? Math.max(0.15, 1 - (this.rpm - this.config.maxRpm * 0.96) / (this.config.maxRpm * 0.05))
        : 1;
      driveTorqueNm = baseTorque * throttle * limiter * totalRatio * this.config.drivetrainEfficiency * engineTorqueScale * drivetrainEffScale;
    }

    // Passive engine braking: non-negative resistive torque magnitude that resists coasting at speed
    // and smoothly fades to zero near standstill (never acts like a parking brake or drives backward).
    const speedEnvelope = Math.min(1, Math.max(0, (Math.abs(avgDrivenWheelOmega) - 0.8) / 4.0));
    const engineBrakeTorqueNm =
      this.config.engineBrakingNm *
      Math.max(0, 1 - throttle) *
      Math.abs(totalRatio) *
      this.config.drivetrainEfficiency *
      speedEnvelope;

    return { driveTorqueNm, engineBrakeTorqueNm, shifted };
  }
}
