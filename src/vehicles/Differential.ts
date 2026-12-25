/**
 * Differential torque splitting between left and right wheels on an axle.
 * Supports open/limited-slip and fully locked off-road differential mode.
 */
export class Differential {
  constructor(public locked = false) {}

  splitAxleTorque(
    axleTorque: number,
    omegaLeft: number,
    omegaRight: number,
    limitSlipStrength = 0.35,
    lockGain = 1.0,
  ): { left: number; right: number } {
    const half = axleTorque * 0.5;
    if (this.locked) {
      // Locked diff forces equal speed via corrective torque transfer
      const diff = omegaLeft - omegaRight;
      const cap = Math.abs(half) * Math.min(0.95, 0.85 * Math.max(1, lockGain * 0.9));
      const lockTransfer = Math.max(-cap, Math.min(cap, diff * 180 * lockGain));
      return {
        left: half - lockTransfer,
        right: half + lockTransfer,
      };
    }

    // Limited-slip behavior transfers portion of torque away from spinning wheel
    const diff = omegaLeft - omegaRight;
    const bias = Math.max(-Math.abs(half) * 0.5, Math.min(Math.abs(half) * 0.5, diff * 75 * limitSlipStrength));
    return {
      left: half - bias,
      right: half + bias,
    };
  }
}
