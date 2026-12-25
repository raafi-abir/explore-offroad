import { Differential } from './Differential';
import { Transmission } from './Transmission';
import type { VehicleConfig } from './VehicleConfig';
import type { TransmissionMode } from '../config/GameConfig';

/**
 * Coordinates engine, transmission, center transfer case, and axle differentials
 * for 4WD, AWD, and 6WD configurations.
 */
export class Drivetrain {
  public readonly transmission: Transmission;
  public readonly axleDiffs: Differential[] = [];
  public diffLock = false;

  constructor(private readonly config: VehicleConfig) {
    this.transmission = new Transmission(config);
    const maxAxle = Math.max(...config.wheels.map((w) => w.axleIndex));
    for (let i = 0; i <= maxAxle; i++) {
      this.axleDiffs.push(new Differential(false));
    }
  }

  reset(): void {
    this.transmission.reset();
    this.diffLock = false;
    for (const d of this.axleDiffs) d.locked = false;
  }

  setDiffLock(locked: boolean): void {
    this.diffLock = locked;
    for (const d of this.axleDiffs) d.locked = locked;
  }

  getModeLabel(): string {
    return this.diffLock ? `${this.config.drivetrainLabel} LOCK` : this.config.drivetrainLabel;
  }

  computeWheelTorques(
    dt: number,
    throttle: number,
    wheelOmegas: number[],
    vehicleForwardSpeed: number,
    mode: TransmissionMode,
    engineTorqueScale = 1,
    drivetrainEffScale = 1,
    engineHeatOffsetC = 0,
    openLsBias = 0.42,
    diffLockGain = 1.0,
  ): { torques: number[]; engineBrakeTorques: number[]; shifted: { from: number; to: number } | null } {
    const wheels = this.config.wheels;
    const torques = new Array<number>(wheels.length).fill(0);
    const engineBrakeTorques = new Array<number>(wheels.length).fill(0);

    let omegaSum = 0;
    let drivenCount = 0;
    for (let i = 0; i < wheels.length; i++) {
      if (wheels[i].driven) {
        omegaSum += wheelOmegas[i];
        drivenCount++;
      }
    }
    const avgOmega = drivenCount > 0 ? omegaSum / drivenCount : 0;

    const { driveTorqueNm, engineBrakeTorqueNm, shifted } = this.transmission.update(
      dt,
      throttle,
      avgOmega,
      vehicleForwardSpeed,
      mode,
      engineTorqueScale,
      drivetrainEffScale,
      engineHeatOffsetC,
    );

    const axleCount = this.axleDiffs.length;
    for (let a = 0; a < axleCount; a++) {
      const share = a === 0
        ? this.config.frontBias
        : (1 - this.config.frontBias) / Math.max(1, axleCount - 1);
      const axleTorque = driveTorqueNm * share;
      const axleEngineBrake = engineBrakeTorqueNm * share;

      let leftIdx = -1;
      let rightIdx = -1;
      for (let i = 0; i < wheels.length; i++) {
        if (wheels[i].axleIndex === a && wheels[i].driven) {
          if (wheels[i].isLeft) leftIdx = i;
          else rightIdx = i;
        }
      }

      if (leftIdx >= 0 && rightIdx >= 0) {
        const split = this.axleDiffs[a].splitAxleTorque(
          axleTorque,
          wheelOmegas[leftIdx],
          wheelOmegas[rightIdx],
          this.diffLock ? 1.0 : openLsBias,
          diffLockGain,
        );
        torques[leftIdx] = split.left;
        torques[rightIdx] = split.right;
        engineBrakeTorques[leftIdx] = axleEngineBrake * 0.5;
        engineBrakeTorques[rightIdx] = axleEngineBrake * 0.5;
      } else if (leftIdx >= 0) {
        torques[leftIdx] = axleTorque;
        engineBrakeTorques[leftIdx] = axleEngineBrake;
      } else if (rightIdx >= 0) {
        torques[rightIdx] = axleTorque;
        engineBrakeTorques[rightIdx] = axleEngineBrake;
      }
    }

    return { torques, engineBrakeTorques, shifted };
  }
}
