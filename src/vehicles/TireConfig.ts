import type { TireType, VehicleId } from '../config/GameConfig';
import type { SurfaceType } from '../physics/SurfaceManager';

/**
 * Pure, rendering-independent tire category definitions, vehicle-specific PSI limits,
 * terrain pressure presets, and zero-allocation pressure physics modifiers.
 * Zero Three.js or DOM imports.
 */

export type PressurePresetId = 'trail' | 'mixed' | 'mud' | 'rock';

export interface TireSurfaceProfile {
  dirt: number;
  mud: number;
  grass: number;
  gravel: number;
  rock: number;
  water: number;
  ramp: number;
}

export interface TireProfile {
  id: TireType;
  shortLabel: string;
  name: string;
  summary: string;
  cost: number;
  compatibleVehicles: readonly VehicleId[];
  /** Surface-specific longitudinal friction multipliers (centered around 1.0) */
  surfaceFriction: TireSurfaceProfile;
  /** Surface-specific lateral stability multipliers */
  surfaceLateral: TireSurfaceProfile;
  /** Resistance to mud churn loss & excessive wheelspin shear (0 = none, 1 = max) */
  mudShedding: number;
  /** Rolling resistance delta on hard packed surfaces (dirt/rock/ramp) */
  hardCrrDelta: number;
  /** Rolling resistance delta on soft surfaces (mud/grass/gravel/water) */
  softCrrDelta: number;
  /** Multiplier on mud viscous sink drag */
  softSinkScale: number;
  /** Estimated visual rating bars (0..100) for Garage UI */
  ratings: { dirt: number; mud: number; rock: number; efficiency: number };
}

export interface VehicleTireSpec {
  minPsi: number;
  maxPsi: number;
  defaultPsi: number;
  axleLabels: readonly string[];
  presets: Record<PressurePresetId, number[]>;
}

export interface TirePressureModifiers {
  effectivePsi: number;
  pNorm: number; // 0 (minPsi) .. 1 (maxPsi)
  longGripScale: number;
  latGripScale: number;
  crrDelta: number; // additive rolling resistance coefficient
  softSinkScale: number; // multiplier on mud/water sink drag
  springHarshnessScale: number; // subtle contact-patch compliance/harshness factor
  sidewallDeflectionM: number; // visual/physical radius deflection from low pressure
}

export const TIRE_ORDER: readonly TireType[] = ['all_terrain', 'mud_terrain', 'rock_crawler'];

export const TIRE_PROFILES: Record<TireType, TireProfile> = {
  all_terrain: {
    id: 'all_terrain',
    shortLabel: 'AT',
    name: 'All-Terrain (AT)',
    summary: 'Balanced dirt, gravel & grass grip with lowest rolling resistance and calm handling.',
    cost: 220,
    compatibleVehicles: ['pickup', 'suv', 'truck6x6'],
    surfaceFriction: {
      dirt: 1.04,
      mud: 0.88,
      grass: 1.02,
      gravel: 1.03,
      rock: 0.98,
      water: 0.94,
      ramp: 1.04,
    },
    surfaceLateral: {
      dirt: 1.03,
      mud: 0.90,
      grass: 1.02,
      gravel: 1.02,
      rock: 0.99,
      water: 0.95,
      ramp: 1.03,
    },
    mudShedding: 0.25,
    hardCrrDelta: -0.004,
    softCrrDelta: 0.0,
    softSinkScale: 1.04,
    ratings: { dirt: 88, mud: 58, rock: 72, efficiency: 94 },
  },
  mud_terrain: {
    id: 'mud_terrain',
    shortLabel: 'MT',
    name: 'Mud-Terrain (MT)',
    summary: 'Deep aggressive lugs for mud & soft soil with self-cleaning tread; higher hard-surface drag.',
    cost: 340,
    compatibleVehicles: ['pickup', 'suv', 'truck6x6'],
    surfaceFriction: {
      dirt: 0.98,
      mud: 1.24,
      grass: 1.06,
      gravel: 0.97,
      rock: 0.95,
      water: 1.10,
      ramp: 0.94,
    },
    surfaceLateral: {
      dirt: 0.95,
      mud: 1.18,
      grass: 1.03,
      gravel: 0.96,
      rock: 0.93,
      water: 1.05,
      ramp: 0.93,
    },
    mudShedding: 0.72,
    hardCrrDelta: 0.008,
    softCrrDelta: -0.008,
    softSinkScale: 0.76,
    ratings: { dirt: 74, mud: 95, rock: 66, efficiency: 64 },
  },
  rock_crawler: {
    id: 'rock_crawler',
    shortLabel: 'RT',
    name: 'Rock-Terrain (RT)',
    summary: 'Supple sticky compound tuned for alpine rock & lateral stability; trails MT in deep mud.',
    cost: 380,
    compatibleVehicles: ['pickup', 'suv', 'truck6x6'],
    surfaceFriction: {
      dirt: 1.01,
      mud: 0.96,
      grass: 0.99,
      gravel: 1.06,
      rock: 1.20,
      water: 0.98,
      ramp: 1.08,
    },
    surfaceLateral: {
      dirt: 1.02,
      mud: 0.94,
      grass: 0.99,
      gravel: 1.08,
      rock: 1.22,
      water: 0.97,
      ramp: 1.08,
    },
    mudShedding: 0.36,
    hardCrrDelta: 0.003,
    softCrrDelta: 0.002,
    softSinkScale: 0.96,
    ratings: { dirt: 82, mud: 68, rock: 96, efficiency: 78 },
  },
};

export const PRESSURE_PRESET_LABELS: Record<PressurePresetId, string> = {
  trail: 'Trail',
  mixed: 'Mixed',
  mud: 'Mud',
  rock: 'Rock',
};

export const PRESSURE_PRESET_ORDER: readonly PressurePresetId[] = ['trail', 'mixed', 'mud', 'rock'];

export const VEHICLE_TIRE_SPECS: Record<VehicleId, VehicleTireSpec> = {
  pickup: {
    minPsi: 12,
    maxPsi: 48,
    defaultPsi: 32,
    axleLabels: ['Front Axle', 'Rear Axle'],
    presets: {
      trail: [40, 38],
      mixed: [32, 32],
      mud: [18, 17],
      rock: [15, 14],
    },
  },
  suv: {
    minPsi: 12,
    maxPsi: 46,
    defaultPsi: 30,
    axleLabels: ['Front Axle', 'Rear Axle'],
    presets: {
      trail: [38, 36],
      mixed: [30, 30],
      mud: [17, 16],
      rock: [14, 13],
    },
  },
  truck6x6: {
    minPsi: 18,
    maxPsi: 70,
    defaultPsi: 48,
    axleLabels: ['Front Axle', 'Middle Axle', 'Rear Axle'],
    presets: {
      trail: [62, 58, 58],
      mixed: [48, 46, 46],
      mud: [26, 24, 24],
      rock: [22, 20, 20],
    },
  },
};

export function clampPsi(vehicleId: VehicleId, psi: number): number {
  const spec = VEHICLE_TIRE_SPECS[vehicleId];
  if (!Number.isFinite(psi)) return spec.defaultPsi;
  return Math.max(spec.minPsi, Math.min(spec.maxPsi, Math.round(psi)));
}

export function createPressureModifiers(): TirePressureModifiers {
  return {
    effectivePsi: 32,
    pNorm: 0.55,
    longGripScale: 1,
    latGripScale: 1,
    crrDelta: 0,
    softSinkScale: 1,
    springHarshnessScale: 1,
    sidewallDeflectionM: 0,
  };
}

/**
 * Pure, zero-allocation tire-pressure physics solver.
 * Models physical contact-patch tradeoffs:
 *   - Lower PSI improves soft-soil flotation, rock contouring, and mud traction (capped)
 *   - Excessively low PSI adds rolling resistance and sidewall lateral squirm
 *   - Higher PSI lowers hard-surface rolling resistance and firms lateral response
 *   - Excessively high PSI reduces soft-ground grip and increases suspension harshness
 */
export function computeTirePressureModifiers(
  psi: number,
  spec: VehicleTireSpec,
  surfaceType: SurfaceType,
  out: TirePressureModifiers,
): TirePressureModifiers {
  const clamped = Math.max(0, Math.min(spec.maxPsi, psi));
  const span = Math.max(1, spec.maxPsi - spec.minPsi);
  const pNorm = Math.max(0, Math.min(1, (clamped - spec.minPsi) / span));
  const nominal = 0.55; // default balanced highway/trail pressure point
  const delta = pNorm - nominal; // negative = aired down, positive = over-inflated

  const isSoft = surfaceType === 'mud' || surfaceType === 'grass' || surfaceType === 'gravel' || surfaceType === 'water';
  const isRock = surfaceType === 'rock';

  // Longitudinal traction curve (never unlimited; gentle realistic peaks)
  let longGrip = 1.0;
  if (isSoft) {
    // Low PSI expands contact patch significantly; very low PSI (<0.12) loses slightly to carcass fold
    const lowBonus = delta < 0 ? Math.min(0.16, -delta * 0.34) : -delta * 0.24;
    const foldLoss = pNorm < 0.1 ? (0.1 - pNorm) * 0.45 : 0;
    longGrip = 1.0 + lowBonus - foldLoss;
  } else if (isRock) {
    // Rock crawlers conform around ledges at low PSI
    const lowBonus = delta < 0 ? Math.min(0.14, -delta * 0.28) : -delta * 0.16;
    longGrip = 1.0 + lowBonus;
  } else {
    // Hard packed dirt / timber ramp: slightly favors near-nominal to higher PSI
    longGrip = 1.0 + (delta >= 0 ? Math.min(0.05, delta * 0.1) : delta * 0.08);
  }

  // Lateral stability: low PSI causes sidewall squirm on hard surfaces; rock stays compliant
  let latGrip = 1.0;
  if (isRock) {
    latGrip = 1.0 + (delta < 0 ? Math.min(0.11, -delta * 0.22) : -delta * 0.12);
  } else if (isSoft) {
    const lowGain = delta < 0 ? Math.min(0.08, -delta * 0.18) : -delta * 0.18;
    const squirmLoss = pNorm < 0.15 ? (0.15 - pNorm) * 0.95 : 0;
    latGrip = 1.0 + lowGain - squirmLoss;
  } else {
    // Hard surfaces reward firmer sidewalls; very low PSI visibly softens cornering bite
    latGrip = delta < 0 ? 1.0 + delta * 0.28 : 1.0 + Math.min(0.06, delta * 0.14);
  }

  // Rolling resistance: carcass flex surges nonlinearly at very low PSI
  const flexCrr = pNorm < nominal ? Math.pow((nominal - pNorm) / nominal, 1.5) * 0.036 : -delta * 0.012;

  // Soft-soil flotation: aired-down tire spreads mass over wider patch (reduces sink drag)
  const softSinkScale = isSoft
    ? Math.max(0.72, Math.min(1.24, 1.0 + delta * 0.46))
    : 1.0;

  // Harshness / contact-patch compliance transmitted to suspension spring rate
  const springHarshnessScale = Math.max(0.92, Math.min(1.14, 1.0 + delta * 0.24));

  // Subtle physical radius deflection from low pressure (kept small to avoid ground clipping)
  const sidewallDeflectionM = Math.max(0, (nominal - pNorm) * 0.035);

  out.effectivePsi = clamped;
  out.pNorm = pNorm;
  out.longGripScale = Math.max(0.78, Math.min(1.16, longGrip));
  out.latGripScale = Math.max(0.76, Math.min(1.12, latGrip));
  out.crrDelta = Math.max(-0.008, Math.min(0.042, flexCrr));
  out.softSinkScale = softSinkScale;
  out.springHarshnessScale = springHarshnessScale;
  out.sidewallDeflectionM = sidewallDeflectionM;
  return out;
}
