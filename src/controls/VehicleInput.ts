/**
 * Hardware-agnostic vehicle control input state.
 * Designed so keyboard, gamepad, and mobile touch controls all feed the same structure.
 */
export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  shiftUpPressed: boolean;
  shiftDownPressed: boolean;
  diffLockTogglePressed: boolean;
  recoverPressed: boolean;
}

export function createEmptyVehicleInput(): VehicleInput {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    shiftUpPressed: false,
    shiftDownPressed: false,
    diffLockTogglePressed: false,
    recoverPressed: false,
  };
}
