/**
 * Centralized physics constants and collision group bitmasks.
 */
export const PHYSICS_LAYERS = {
  TERRAIN: 0x0001,
  PROPS: 0x0002,
  VEHICLE: 0x0004,
};

export const PHYSICS_DEFAULTS = {
  gravity: -9.81,
  terrainFriction: 0.9,
  terrainRestitution: 0.05,
  vehicleFriction: 0.45,
  vehicleRestitution: 0.12,
  linearDamping: 0.02,
  angularDamping: 0.12,
  waterDensityDrag: 3.4, // shallow-water quadratic drag multiplier per submerged wheel
};
