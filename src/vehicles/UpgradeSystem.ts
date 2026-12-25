import { DEFAULT_CUSTOMIZATIONS, type TireType, type VehicleId } from '../config/GameConfig';
import {
  clampPsi,
  TIRE_PROFILES,
  VEHICLE_TIRE_SPECS,
  type PressurePresetId,
} from './TireConfig';

/**
 * Pure, rendering-independent vehicle upgrade system, economy validation,
 * and backward-compatible build state sanitization.
 * Zero Three.js or DOM imports.
 */

export type UpgradeCategory =
  | 'engine'
  | 'suspension'
  | 'differential'
  | 'protection'
  | 'snorkel'
  | 'winch';

export const UPGRADE_ORDER: readonly UpgradeCategory[] = [
  'engine',
  'suspension',
  'differential',
  'protection',
  'snorkel',
  'winch',
];

export interface UpgradeCategoryMeta {
  id: UpgradeCategory;
  name: string;
  maxLevel: number;
  costs: readonly number[];
  benefitLabels: readonly string[];
  tradeOff: string;
}

export interface VehicleBuildState {
  ownedTires: TireType[];
  tireType: TireType;
  axlePsi: number[];
  upgrades: Record<UpgradeCategory, number>;
}

export interface ComputedUpgradeEffects {
  engineTorqueScale: number;
  engineHeatOffsetC: number;
  suspStiffnessScale: number;
  suspDampingScale: number;
  antiRollScale: number;
  openLsBias: number; // limited-slip transfer when unlocked
  diffLockGain: number; // locked axle speed-matching stiffness scale
  armorDamageMult: number; // < 1 reduces damage across all 18 zones (never 0!)
  addedMassKg: number; // trade-off weight of skidplates/armor
  snorkelLiftM: number; // extra height added to real intakeLocalY
  winchLevel: number;
}

export const UPGRADE_CATALOG: Record<VehicleId, Record<UpgradeCategory, UpgradeCategoryMeta>> = {
  pickup: {
    engine: {
      id: 'engine',
      name: 'Engine Tune',
      maxLevel: 3,
      costs: [280, 460, 720],
      benefitLabels: ['+8% torque', '+16% torque', '+24% torque'],
      tradeOff: 'Higher operating heat',
    },
    suspension: {
      id: 'suspension',
      name: 'Coilover Suspension',
      maxLevel: 3,
      costs: [260, 420, 660],
      benefitLabels: ['Trail tuned (+7% ctrl)', 'Heavy-duty (+14% ctrl)', 'Expedition (+21% ctrl)'],
      tradeOff: 'Slightly firmer ride',
    },
    differential: {
      id: 'differential',
      name: 'Differential & Locker',
      maxLevel: 3,
      costs: [240, 390, 600],
      benefitLabels: ['Helical LSD', 'Heavy LSD', 'Pro Lock Coupling'],
      tradeOff: 'Higher drivetrain bias',
    },
    protection: {
      id: 'protection',
      name: 'Skidplates & Armor',
      maxLevel: 3,
      costs: [220, 360, 560],
      benefitLabels: ['-14% impact dmg', '-26% impact dmg', '-38% impact dmg'],
      tradeOff: '+35–110 kg armor weight',
    },
    snorkel: {
      id: 'snorkel',
      name: 'Raised Air Snorkel',
      maxLevel: 1,
      costs: [310],
      benefitLabels: ['+55 cm intake height'],
      tradeOff: 'Electrical still exposed',
    },
    winch: {
      id: 'winch',
      name: 'Winch Hardware',
      maxLevel: 3,
      costs: [250, 420, 640],
      benefitLabels: ['+14% pull & cable', '+28% pull & speed', '+42% heavy cable'],
      tradeOff: 'Still subject to heat/snap',
    },
  },
  suv: {
    engine: {
      id: 'engine',
      name: 'Engine Tune',
      maxLevel: 3,
      costs: [260, 440, 680],
      benefitLabels: ['+8% torque', '+16% torque', '+23% torque'],
      tradeOff: 'Higher operating heat',
    },
    suspension: {
      id: 'suspension',
      name: 'Articulation Suspension',
      maxLevel: 3,
      costs: [250, 410, 640],
      benefitLabels: ['Rock tuned (+6% ctrl)', 'Long-travel (+13% ctrl)', 'Crawler (+19% ctrl)'],
      tradeOff: 'Slightly firmer ride',
    },
    differential: {
      id: 'differential',
      name: 'Differential & Locker',
      maxLevel: 3,
      costs: [230, 380, 590],
      benefitLabels: ['Torsen LSD', 'High-Bias LSD', 'Crawler Lock'],
      tradeOff: 'Higher drivetrain bias',
    },
    protection: {
      id: 'protection',
      name: 'Underbody Armor',
      maxLevel: 3,
      costs: [210, 350, 540],
      benefitLabels: ['-13% impact dmg', '-25% impact dmg', '-36% impact dmg'],
      tradeOff: '+30–95 kg armor weight',
    },
    snorkel: {
      id: 'snorkel',
      name: 'Raised Air Snorkel',
      maxLevel: 1,
      costs: [290],
      benefitLabels: ['+58 cm intake height'],
      tradeOff: 'Electrical still exposed',
    },
    winch: {
      id: 'winch',
      name: 'Winch Hardware',
      maxLevel: 3,
      costs: [240, 400, 620],
      benefitLabels: ['+14% pull & cable', '+28% pull & speed', '+40% heavy cable'],
      tradeOff: 'Still subject to heat/snap',
    },
  },
  truck6x6: {
    engine: {
      id: 'engine',
      name: 'Diesel Turbo Tune',
      maxLevel: 3,
      costs: [340, 560, 860],
      benefitLabels: ['+7% torque', '+14% torque', '+21% torque'],
      tradeOff: 'Higher diesel heat load',
    },
    suspension: {
      id: 'suspension',
      name: 'Tri-Axle Suspension',
      maxLevel: 3,
      costs: [320, 520, 800],
      benefitLabels: ['Load tuned (+8% ctrl)', 'Severe-duty (+15% ctrl)', 'Expedition (+22% ctrl)'],
      tradeOff: 'Firmer unloaded damping',
    },
    differential: {
      id: 'differential',
      name: 'Tri-Axle Lockers',
      maxLevel: 3,
      costs: [310, 510, 780],
      benefitLabels: ['Dual LSD Bias', 'Heavy 6×6 LSD', 'Expedition Lock'],
      tradeOff: 'Higher drivetrain bias',
    },
    protection: {
      id: 'protection',
      name: 'Expedition Skid Armor',
      maxLevel: 3,
      costs: [290, 470, 720],
      benefitLabels: ['-15% impact dmg', '-28% impact dmg', '-40% impact dmg'],
      tradeOff: '+55–165 kg armor weight',
    },
    snorkel: {
      id: 'snorkel',
      name: 'High-Stack Snorkel',
      maxLevel: 1,
      costs: [360],
      benefitLabels: ['+42 cm stack height'],
      tradeOff: 'Electrical still exposed',
    },
    winch: {
      id: 'winch',
      name: 'Heavy Winch System',
      maxLevel: 3,
      costs: [320, 520, 790],
      benefitLabels: ['+12% pull & cable', '+24% pull & speed', '+36% heavy cable'],
      tradeOff: 'Still subject to heat/snap',
    },
  },
};

export function createDefaultVehicleBuild(vehicleId: VehicleId): VehicleBuildState {
  const defaultTire = DEFAULT_CUSTOMIZATIONS[vehicleId].tireType;
  const spec = VEHICLE_TIRE_SPECS[vehicleId];
  return {
    ownedTires: [defaultTire],
    tireType: defaultTire,
    axlePsi: spec.axleLabels.map(() => spec.defaultPsi),
    upgrades: {
      engine: 0,
      suspension: 0,
      differential: 0,
      protection: 0,
      snorkel: 0,
      winch: 0,
    },
  };
}

export function sanitizeVehicleBuild(vehicleId: VehicleId, raw: unknown): VehicleBuildState {
  const base = createDefaultVehicleBuild(vehicleId);
  if (!raw || typeof raw !== 'object') return base;
  const src = raw as Partial<VehicleBuildState>;
  const catalog = UPGRADE_CATALOG[vehicleId];
  const spec = VEHICLE_TIRE_SPECS[vehicleId];

  const validTireIds = new Set<TireType>(['all_terrain', 'mud_terrain', 'rock_crawler']);
  const ownedSet = new Set<TireType>(base.ownedTires);
  if (Array.isArray(src.ownedTires)) {
    for (const t of src.ownedTires) {
      if (validTireIds.has(t as TireType)) ownedSet.add(t as TireType);
    }
  }
  const tireType: TireType =
    src.tireType && validTireIds.has(src.tireType) && ownedSet.has(src.tireType)
      ? src.tireType
      : base.tireType;

  const axlePsi = spec.axleLabels.map((_, idx) => {
    const candidate = Array.isArray(src.axlePsi) ? src.axlePsi[idx] : undefined;
    return clampPsi(vehicleId, typeof candidate === 'number' ? candidate : spec.defaultPsi);
  });

  const upgrades = { ...base.upgrades };
  if (src.upgrades && typeof src.upgrades === 'object') {
    for (const key of UPGRADE_ORDER) {
      const val = (src.upgrades as Record<string, unknown>)[key];
      const max = catalog[key].maxLevel;
      upgrades[key] = typeof val === 'number' && Number.isFinite(val)
        ? Math.max(0, Math.min(max, Math.floor(val)))
        : 0;
    }
  }

  return {
    ownedTires: Array.from(ownedSet),
    tireType,
    axlePsi,
    upgrades,
  };
}

export function cloneVehicleBuild(b: VehicleBuildState): VehicleBuildState {
  return {
    ownedTires: [...b.ownedTires],
    tireType: b.tireType,
    axlePsi: [...b.axlePsi],
    upgrades: { ...b.upgrades },
  };
}

export function getNextUpgradeCost(vehicleId: VehicleId, build: VehicleBuildState, category: UpgradeCategory): number | null {
  const meta = UPGRADE_CATALOG[vehicleId][category];
  const lvl = build.upgrades[category] ?? 0;
  if (lvl >= meta.maxLevel) return null;
  return meta.costs[lvl] ?? null;
}

export interface PurchaseResult {
  ok: boolean;
  reason: '' | 'max_level' | 'insufficient_credits' | 'incompatible' | 'already_equipped';
  cost: number;
  newCredits: number;
}

export function purchaseUpgrade(
  vehicleId: VehicleId,
  build: VehicleBuildState,
  category: UpgradeCategory,
  credits: number,
): PurchaseResult {
  const cost = getNextUpgradeCost(vehicleId, build, category);
  if (cost === null) {
    return { ok: false, reason: 'max_level', cost: 0, newCredits: credits };
  }
  if (!Number.isFinite(credits) || credits < cost) {
    return { ok: false, reason: 'insufficient_credits', cost, newCredits: credits };
  }
  build.upgrades[category] = (build.upgrades[category] ?? 0) + 1;
  return { ok: true, reason: '', cost, newCredits: Math.max(0, credits - cost) };
}

export function purchaseOrSelectTire(
  vehicleId: VehicleId,
  build: VehicleBuildState,
  tireType: TireType,
  credits: number,
): PurchaseResult {
  const profile = TIRE_PROFILES[tireType];
  if (!profile || !profile.compatibleVehicles.includes(vehicleId)) {
    return { ok: false, reason: 'incompatible', cost: 0, newCredits: credits };
  }
  if (build.tireType === tireType) {
    return { ok: false, reason: 'already_equipped', cost: 0, newCredits: credits };
  }
  if (build.ownedTires.includes(tireType)) {
    build.tireType = tireType;
    return { ok: true, reason: '', cost: 0, newCredits: credits };
  }
  const cost = profile.cost;
  if (!Number.isFinite(credits) || credits < cost) {
    return { ok: false, reason: 'insufficient_credits', cost, newCredits: credits };
  }
  build.ownedTires.push(tireType);
  build.tireType = tireType;
  return { ok: true, reason: '', cost, newCredits: Math.max(0, credits - cost) };
}

export function setAxlePressure(
  vehicleId: VehicleId,
  build: VehicleBuildState,
  axleIndex: number,
  psi: number,
): number {
  const clamped = clampPsi(vehicleId, psi);
  if (axleIndex >= 0 && axleIndex < build.axlePsi.length) {
    build.axlePsi[axleIndex] = clamped;
  }
  return clamped;
}

export function applyPressurePreset(
  vehicleId: VehicleId,
  build: VehicleBuildState,
  presetId: PressurePresetId,
): void {
  const preset = VEHICLE_TIRE_SPECS[vehicleId].presets[presetId];
  for (let i = 0; i < build.axlePsi.length; i++) {
    build.axlePsi[i] = clampPsi(vehicleId, preset[i] ?? preset[preset.length - 1]);
  }
}

export function computeUpgradeEffects(vehicleId: VehicleId, build: VehicleBuildState): ComputedUpgradeEffects {
  const u = build.upgrades;
  const eng = u.engine ?? 0;
  const sus = u.suspension ?? 0;
  const dif = u.differential ?? 0;
  const pro = u.protection ?? 0;
  const snk = u.snorkel ?? 0;
  const win = u.winch ?? 0;

  const isTruck = vehicleId === 'truck6x6';
  const isSuv = vehicleId === 'suv';

  // Vehicle-specific scaling preserves distinct identities!
  const engStep = isTruck ? 0.07 : 0.08;
  const susStep = isTruck ? 0.075 : isSuv ? 0.062 : 0.07;
  const armorStep = isTruck ? 0.135 : isSuv ? 0.12 : 0.128;
  const massStep = isTruck ? 55 : isSuv ? 32 : 36;
  const snorkelLift = snk > 0 ? (isTruck ? 0.42 : isSuv ? 0.58 : 0.55) : 0;

  return {
    engineTorqueScale: 1 + eng * engStep,
    engineHeatOffsetC: eng * (isTruck ? 3.0 : 2.5),
    suspStiffnessScale: 1 + sus * susStep,
    suspDampingScale: 1 + sus * (susStep * 1.18),
    antiRollScale: 1 + sus * 0.06,
    openLsBias: 0.42 + dif * 0.16,
    diffLockGain: 1.0 + dif * 0.15,
    armorDamageMult: Math.max(0.58, 1 - pro * armorStep),
    addedMassKg: pro * massStep,
    snorkelLiftM: snorkelLift,
    winchLevel: win,
  };
}
