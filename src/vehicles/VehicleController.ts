import type { VehicleInput } from '../controls/VehicleInput';
import type { TransmissionMode } from '../config/GameConfig';
import type { Vehicle } from './Vehicle';

/**
 * Translates raw driver input into smoothed, speed-sensitive steering,
 * automatic reverse/forward gear convenience in auto mode, and diff-lock/recovery actions.
 */
export class VehicleController {
  private smoothedSteer = 0;
  private smoothedThrottle = 0;
  private smoothedBrake = 0;
  private brakingToStop = false;
  private autoReverseTimer = 0;

  reset(): void {
    this.smoothedSteer = 0;
    this.smoothedThrottle = 0;
    this.smoothedBrake = 0;
    this.brakingToStop = false;
    this.autoReverseTimer = 0;
  }

  update(
    vehicle: Vehicle,
    input: VehicleInput,
    dt: number,
    transmissionMode: TransmissionMode,
  ): { recovered: boolean } {
    const forwardSpeed = vehicle.getForwardSpeed();
    const absSpeed = Math.abs(forwardSpeed);

    // Speed-sensitive steering limit keeps highway runs planted while slow crawls get full lock
    const speedFactor = 1 / (1 + absSpeed * 0.045);
    const maxSteerRad = (vehicle.config.maxSteerAngleDeg * Math.PI) / 180;
    const targetSteer = input.steer * maxSteerRad * Math.max(0.38, speedFactor);

    const steerRate = Math.abs(targetSteer) > Math.abs(this.smoothedSteer)
      ? vehicle.config.steerSpeed
      : vehicle.config.steerSpeed * 1.45; // snappier self-centering
    const deltaSteer = targetSteer - this.smoothedSteer;
    const maxStep = steerRate * dt;
    this.smoothedSteer += Math.max(-maxStep, Math.min(maxStep, deltaSteer));

    // Handle manual shift actions
    if (input.shiftUpPressed) {
      vehicle.shiftUp();
      this.smoothedThrottle = 0;
    }
    if (input.shiftDownPressed) {
      vehicle.shiftDown();
      this.smoothedThrottle = 0;
    }
    if (input.diffLockTogglePressed) vehicle.toggleDiffLock();

    let throttle = input.throttle;
    let brake = input.brake;

    // Smart auto-transmission reverse handling:
    // Never shift straight into reverse while braking forward to a stop; require coming to rest
    // and either holding brake intentionally after stopping or pressing it fresh from standstill.
    if (transmissionMode === 'auto') {
      const currentGear = vehicle.drivetrain.transmission.gear;
      if (input.brake > 0.1 && input.throttle < 0.05) {
        if (currentGear === -1) {
          throttle = input.brake;
          brake = 0;
        } else if (forwardSpeed > 0.2) {
          throttle = 0;
          brake = input.brake;
          this.brakingToStop = true;
          this.autoReverseTimer = 0;
        } else if (this.brakingToStop) {
          // Came from forward motion — keep braking smoothly until held deliberately at rest
          throttle = 0;
          brake = input.brake;
          this.autoReverseTimer += dt;
          if (this.autoReverseTimer >= 0.45) {
            vehicle.drivetrain.transmission.setGear(-1);
            this.smoothedThrottle = 0;
            this.brakingToStop = false;
            this.autoReverseTimer = 0;
            throttle = input.brake;
            brake = 0;
          }
        } else {
          // Fresh brake/reverse press from standstill
          vehicle.drivetrain.transmission.setGear(-1);
          this.smoothedThrottle = 0;
          throttle = input.brake;
          brake = 0;
        }
      } else if (input.throttle > 0.1 && currentGear === -1) {
        this.brakingToStop = false;
        this.autoReverseTimer = 0;
        if (forwardSpeed < -0.2) {
          brake = input.throttle;
          throttle = 0;
        } else {
          vehicle.drivetrain.transmission.setGear(1);
          this.smoothedThrottle = 0;
        }
      } else {
        if (input.brake <= 0.1) {
          this.brakingToStop = false;
          this.autoReverseTimer = 0;
        }
        if (currentGear === 0 && input.throttle > 0.1) {
          vehicle.drivetrain.transmission.setGear(1);
          this.smoothedThrottle = 0;
        }
      }
    }

    const throttleRate = throttle > this.smoothedThrottle ? 11 : 28;
    this.smoothedThrottle += (throttle - this.smoothedThrottle) * Math.min(1, dt * throttleRate);
    if (throttle === 0 && this.smoothedThrottle < 0.015) {
      this.smoothedThrottle = 0;
    }

    const brakeRate = brake > this.smoothedBrake ? 14 : 24;
    this.smoothedBrake += (brake - this.smoothedBrake) * Math.min(1, dt * brakeRate);
    if (brake === 0 && this.smoothedBrake < 0.015) {
      this.smoothedBrake = 0;
    }

    vehicle.applyControls(
      this.smoothedThrottle,
      this.smoothedBrake,
      this.smoothedSteer,
      input.handbrake,
    );

    if (input.recoverPressed) {
      vehicle.recover();
      return { recovered: true };
    }
    return { recovered: false };
  }
}
