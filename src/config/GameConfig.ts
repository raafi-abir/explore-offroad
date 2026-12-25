/**
 * OFFROAD — Global Game Configuration & Coordinate Conventions
 *
 * Coordinate system (right-handed, SI units):
 *   +X = Right (starboard)
 *   +Y = Up (altitude, meters)
 *   +Z = Backward (+Z towards viewer in Three.js camera; vehicle local forward is -Z)
 *   1 unit = 1.0 meter | Mass = kg | Force = N | Velocity = m/s | Torque = N·m
 */

export type QualityPreset = 'low' | 'medium' | 'high';
export type EnvironmentId = 'wilderness' | 'mountain';
export type VehicleId = 'pickup' | 'suv' | 'truck6x6';
export type CameraMode = 'chase' | 'close' | 'cockpit' | 'free';
export type TransmissionMode = 'auto' | 'manual';
export type WeatherType = 'clear' | 'cloudy' | 'light_rain' | 'heavy_rain' | 'fog' | 'mist';
export type TimeOfDayPreset = 'sunrise' | 'day' | 'sunset' | 'night';
export type WheelStyle = 'steel' | 'alloy' | 'beadlock';
export type TireType = 'all_terrain' | 'mud_terrain' | 'rock_crawler';
export type RoofAccessory = 'none' | 'rack' | 'expedition';
export type BumperStyle = 'standard' | 'bullbar' | 'heavy';

export type GameScreen =
  | 'loading'
  | 'title'
  | 'playing'
  | 'garage'
  | 'environments'
  | 'missions'
  | 'settings'
  | 'paused'
  | 'mission_complete';

export interface VehicleCustomization {
  paintColor: number;
  wheelStyle: WheelStyle;
  tireType: TireType;
  roofAccessory: RoofAccessory;
  bumperStyle: BumperStyle;
}

export const PAINT_SWATCHES: Array<{ name: string; hex: number }> = [
  { name: 'Terracotta', hex: 0xb85527 },
  { name: 'Forest Olive', hex: 0x3b5240 },
  { name: 'Expedition Sand', hex: 0xbda982 },
  { name: 'Slate Blue', hex: 0x3c5266 },
  { name: 'Rust Crimson', hex: 0x7e2f2b },
  { name: 'Graphite Matte', hex: 0x32363c },
];

export const DEFAULT_CUSTOMIZATIONS: Record<VehicleId, VehicleCustomization> = {
  pickup: {
    paintColor: 0xb85527,
    wheelStyle: 'alloy',
    tireType: 'mud_terrain',
    roofAccessory: 'expedition',
    bumperStyle: 'bullbar',
  },
  suv: {
    paintColor: 0x3b5240,
    wheelStyle: 'steel',
    tireType: 'all_terrain',
    roofAccessory: 'expedition',
    bumperStyle: 'bullbar',
  },
  truck6x6: {
    paintColor: 0xbda982,
    wheelStyle: 'beadlock',
    tireType: 'mud_terrain',
    roofAccessory: 'rack',
    bumperStyle: 'heavy',
  },
};

export interface QualitySettings {
  preset: QualityPreset;
  autoAdjust: boolean;
  pixelRatioCap: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  vegetationScale: number;
  particleDensity: number;
  drawDistance: number;
  waterDetail: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, Omit<QualitySettings, 'preset' | 'autoAdjust'>> = {
  low: {
    pixelRatioCap: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 512,
    vegetationScale: 0.45,
    particleDensity: 0.45,
    drawDistance: 210,
    waterDetail: 0.5,
  },
  medium: {
    pixelRatioCap: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    vegetationScale: 0.82,
    particleDensity: 0.85,
    drawDistance: 320,
    waterDetail: 0.8,
  },
  high: {
    pixelRatioCap: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    vegetationScale: 1.05,
    particleDensity: 1.15,
    drawDistance: 420,
    waterDetail: 1.0,
  },
};

export interface AudioSettings {
  masterVolume: number;
  engineVolume: number;
  effectsVolume: number;
  ambienceVolume: number;
  musicVolume: number;
  muted: boolean;
}

export interface GameSettings {
  quality: QualityPreset;
  deformationQuality: QualityPreset;
  autoQuality: boolean;
  shadowsEnabled: boolean;
  vegetationDensity: number; // 0.35..1.15
  particleDensity: number; // 0.35..1.25
  audio: AudioSettings;
  transmission: TransmissionMode;
  showTelemetry: boolean;
  showPerfOverlay: boolean;
  cameraShake: number;
  units: 'kmh' | 'mph';
  weather: WeatherType;
  timeOfDay: number; // 0..24 hours
  dynamicTime: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  deformationQuality: 'medium',
  autoQuality: true,
  shadowsEnabled: true,
  vegetationDensity: 0.82,
  particleDensity: 0.85,
  audio: {
    masterVolume: 0.8,
    engineVolume: 0.78,
    effectsVolume: 0.85,
    ambienceVolume: 0.58,
    musicVolume: 0.0, // subtle optional ambient score, off by default
    muted: false,
  },
  transmission: 'auto',
  showTelemetry: true,
  showPerfOverlay: false,
  cameraShake: 0.75,
  units: 'kmh',
  weather: 'clear',
  timeOfDay: 14.5, // warm early afternoon
  dynamicTime: false,
};

export const WEATHER_LABELS: Record<WeatherType, string> = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  light_rain: 'Light Rain',
  heavy_rain: 'Heavy Rain',
  fog: 'Morning Fog',
  mist: 'Mountain Mist',
};

export const TIME_PRESET_HOURS: Record<TimeOfDayPreset, number> = {
  sunrise: 6.4,
  day: 13.5,
  sunset: 18.6,
  night: 23.0,
};

export const WORLD_CONFIG = {
  chunkSize: 64,
  worldSize: 384,
  heightFieldSegments: 160,
  gravity: -9.81,
  waterLevelWilderness: 0.65,
  waterLevelMountain: -12.0,
};

export const PHYSICS_CONFIG = {
  fixedTimeStep: 1 / 120,
  maxSubSteps: 6,
  maxDeltaTime: 0.05,
  solverIterations: 6,
};

export const SIMULATION_LIMITATIONS = [
  'Dynamic terrain deformation pairs 0.30–0.60 m chunked visual meshes and wheel raycast soil sampling with localized 24×24 m Rapier heightfield chunk colliders (10×10 untouched, 16×16 / 1.5 m spacing when deformed) plus a 5-point underbody skidplate solver; deformation persists for the current session only.',
  'Water physics couples a synchronized analytic wave/flow WaterVolume with independent per-wheel immersion drag, 8-point distributed buoyancy, intake flooding/hydrolock stalling, and sustained-immersion electrical/drivetrain exposure (session-only; no full CFD fluid simulation).',
  'Vehicles, textures, foliage, and audio are procedurally generated in TypeScript/GLSL/Web Audio with zero external file dependencies.',
];
