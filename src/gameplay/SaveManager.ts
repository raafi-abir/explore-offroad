import {
  DEFAULT_CUSTOMIZATIONS,
  DEFAULT_SETTINGS,
  type EnvironmentId,
  type GameSettings,
  type VehicleCustomization,
  type VehicleId,
} from '../config/GameConfig';
import {
  createDefaultVehicleBuild,
  sanitizeVehicleBuild,
  type VehicleBuildState,
} from '../vehicles/UpgradeSystem';

const SAVE_KEY = 'offroad_sim_save_v2';

export interface SaveData {
  selectedVehicle: VehicleId;
  unlockedVehicles: VehicleId[];
  selectedEnvironment: EnvironmentId;
  credits: number;
  completedMissions: Record<string, { bestTimeSec: number; completions: number }>;
  discoveredCheckpoints: string[];
  customizations: Record<VehicleId, VehicleCustomization>;
  builds: Record<VehicleId, VehicleBuildState>;
  settings: GameSettings;
}

export class SaveManager {
  static defaultData(): SaveData {
    return {
      selectedVehicle: 'pickup',
      unlockedVehicles: ['pickup', 'suv', 'truck6x6'],
      selectedEnvironment: 'wilderness',
      credits: 0,
      completedMissions: {},
      discoveredCheckpoints: [],
      customizations: {
        pickup: { ...DEFAULT_CUSTOMIZATIONS.pickup },
        suv: { ...DEFAULT_CUSTOMIZATIONS.suv },
        truck6x6: { ...DEFAULT_CUSTOMIZATIONS.truck6x6 },
      },
      builds: {
        pickup: createDefaultVehicleBuild('pickup'),
        suv: createDefaultVehicleBuild('suv'),
        truck6x6: createDefaultVehicleBuild('truck6x6'),
      },
      settings: {
        ...DEFAULT_SETTINGS,
        audio: { ...DEFAULT_SETTINGS.audio },
      },
    };
  }

  static load(): SaveData {
    try {
      const raw = window.localStorage.getItem(SAVE_KEY) || window.localStorage.getItem('offroad_sim_save_v1');
      if (!raw) return SaveManager.defaultData();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const base = SaveManager.defaultData();
      return {
        selectedVehicle: parsed.selectedVehicle ?? base.selectedVehicle,
        unlockedVehicles:
          Array.isArray(parsed.unlockedVehicles) && parsed.unlockedVehicles.length > 0
            ? parsed.unlockedVehicles
            : base.unlockedVehicles,
        selectedEnvironment: parsed.selectedEnvironment ?? base.selectedEnvironment,
        credits: typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) ? Math.max(0, parsed.credits) : 0,
        completedMissions: parsed.completedMissions && typeof parsed.completedMissions === 'object' ? parsed.completedMissions : {},
        discoveredCheckpoints: Array.isArray(parsed.discoveredCheckpoints) ? parsed.discoveredCheckpoints : [],
        customizations: {
          pickup: { ...base.customizations.pickup, ...(parsed.customizations?.pickup ?? {}) },
          suv: { ...base.customizations.suv, ...(parsed.customizations?.suv ?? {}) },
          truck6x6: { ...base.customizations.truck6x6, ...(parsed.customizations?.truck6x6 ?? {}) },
        },
        builds: {
          pickup: sanitizeVehicleBuild('pickup', parsed.builds?.pickup),
          suv: sanitizeVehicleBuild('suv', parsed.builds?.suv),
          truck6x6: sanitizeVehicleBuild('truck6x6', parsed.builds?.truck6x6),
        },
        settings: {
          ...base.settings,
          ...(parsed.settings ?? {}),
          audio: {
            ...base.settings.audio,
            ...(parsed.settings?.audio ?? {}),
          },
        },
      };
    } catch {
      return SaveManager.defaultData();
    }
  }

  static save(data: SaveData): void {
    try {
      window.localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // Fail silently if storage quota full
    }
  }

  static reset(): SaveData {
    try {
      window.localStorage.removeItem(SAVE_KEY);
      window.localStorage.removeItem('offroad_sim_save_v1');
    } catch {
      // ignore
    }
    return SaveManager.defaultData();
  }
}
