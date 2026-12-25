import {
  DEFAULT_CUSTOMIZATIONS,
  DEFAULT_SETTINGS,
  type CameraMode,
  type EnvironmentId,
  type GameScreen,
  type GameSettings,
  type VehicleCustomization,
  type VehicleId,
} from '../config/GameConfig';
import { createDefaultVehicleBuild, type VehicleBuildState } from '../vehicles/UpgradeSystem';

export interface WheelTelemetry {
  id: string;
  grounded: boolean;
  compression: number;
  surface: string;
  slipRatio: number;
  slipAngleDeg: number;
  normalForce: number;
  inWater: boolean;
  waterDepth: number;
  submergedFraction: number;
}

export interface VehicleTelemetry {
  speedMs: number;
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  steerAngleDeg: number;
  drivetrainMode: string;
  engineTempC: number;
  diffLock: boolean;
  headlightsOn: boolean;
  isRolled: boolean;
  mudLevel: number; // 0..1 visual mud buildup
  underbodyContact: boolean;
  underbodyDragN: number;
  waterDepth: number;
  waterSubmerged: number; // 0..1 hull submersion
  engineFlood: number; // 0..1 intake flooding exposure
  engineStalled: boolean;
  electricalHealth: number; // 0..1
  buoyancyForceN: number;
  waterDragN: number;
  waterFlowSpeed: number;
  damageOverall: number; // 0..1
  damageWarnings: string[];
  winchMode: boolean;
  winchAttached: boolean;
  winchStatus: string;
  winchEnd: 'front' | 'rear';
  winchCableLen: number;
  winchMaxLen: number;
  winchTensionN: number;
  winchForceN: number;
  winchMotorTemp: number;
  winchMotorCondition: number;
  winchCableCondition: number;
  winchCableBroken: boolean;
  winchAnchorLabel: string;
  winchAnchorType: string;
  winchTargetLabel: string;
  winchTargetDist: number;
  winchTargetValid: boolean;
  boardsDeployed: number;
  boardsAvailable: number;
  wheels: WheelTelemetry[];
}

export interface MissionHUDState {
  active: boolean;
  id: string;
  title: string;
  objective: string;
  checkpointIndex: number;
  totalCheckpoints: number;
  distanceMeters: number;
  bearingRad: number;
  elapsedSec: number;
  maxTimeSec?: number;
  noRolloverRequired?: boolean;
}

export interface PerfStats {
  fps: number;
  frameMs: number;
  physicsMs: number;
  renderMs: number;
  drawCalls: number;
  triangles: number;
  activeParticles: number;
  deformChunks: number;
  deformMs: number;
  deformCollChunks: number;
  deformCollMs: number;
  deformCollRebuilds: number;
  damageImpacts: number;
  damageCalcMs: number;
  resolution: string;
}

export interface GameState {
  screen: GameScreen;
  previousScreen: GameScreen;
  mode: 'freeroam' | 'mission';
  environmentId: EnvironmentId;
  vehicleId: VehicleId;
  garagePreviewVehicleId: VehicleId;
  customizations: Record<VehicleId, VehicleCustomization>;
  builds: Record<VehicleId, VehicleBuildState>;
  cameraMode: CameraMode;
  settings: GameSettings;
  credits: number;
  unlockedVehicles: VehicleId[];
  completedMissions: Record<string, { bestTimeSec: number; completions: number }>;
  discoveredCheckpoints: string[];
  wetness: number; // 0..1 real terrain wetness from rain
  isNight: boolean;
  telemetry: VehicleTelemetry;
  mission: MissionHUDState;
  perf: PerfStats;
  fps: number;
  isPaused: boolean;
}

export function createInitialGameState(): GameState {
  return {
    screen: 'loading',
    previousScreen: 'title',
    mode: 'freeroam',
    environmentId: 'wilderness',
    vehicleId: 'pickup',
    garagePreviewVehicleId: 'pickup',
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
    cameraMode: 'chase',
    settings: {
      ...DEFAULT_SETTINGS,
      audio: { ...DEFAULT_SETTINGS.audio },
    },
    credits: 0,
    unlockedVehicles: ['pickup', 'suv', 'truck6x6'],
    completedMissions: {},
    discoveredCheckpoints: [],
    wetness: 0,
    isNight: false,
    telemetry: {
      speedMs: 0,
      speedKmh: 0,
      rpm: 850,
      maxRpm: 6000,
      gear: 1,
      throttle: 0,
      brake: 0,
      handbrake: false,
      steerAngleDeg: 0,
      drivetrainMode: '4WD',
      engineTempC: 84,
      diffLock: false,
      headlightsOn: false,
      isRolled: false,
      mudLevel: 0,
      underbodyContact: false,
      underbodyDragN: 0,
      waterDepth: 0,
      waterSubmerged: 0,
      engineFlood: 0,
      engineStalled: false,
      electricalHealth: 1,
      buoyancyForceN: 0,
      waterDragN: 0,
      waterFlowSpeed: 0,
      damageOverall: 1,
      damageWarnings: [],
      winchMode: false,
      winchAttached: false,
      winchStatus: 'idle',
      winchEnd: 'front',
      winchCableLen: 0,
      winchMaxLen: 26,
      winchTensionN: 0,
      winchForceN: 0,
      winchMotorTemp: 0,
      winchMotorCondition: 1,
      winchCableCondition: 1,
      winchCableBroken: false,
      winchAnchorLabel: '',
      winchAnchorType: '',
      winchTargetLabel: '',
      winchTargetDist: 0,
      winchTargetValid: false,
      boardsDeployed: 0,
      boardsAvailable: 2,
      wheels: [],
    },
    mission: {
      active: false,
      id: '',
      title: '',
      objective: '',
      checkpointIndex: 0,
      totalCheckpoints: 0,
      distanceMeters: 0,
      bearingRad: 0,
      elapsedSec: 0,
    },
    perf: {
      fps: 60,
      frameMs: 16.6,
      physicsMs: 0.8,
      renderMs: 4.0,
      drawCalls: 0,
      triangles: 0,
      activeParticles: 0,
      deformChunks: 0,
      deformMs: 0,
      deformCollChunks: 0,
      deformCollMs: 0,
      deformCollRebuilds: 0,
      damageImpacts: 0,
      damageCalcMs: 0,
      resolution: '1280×720',
    },
    fps: 60,
    isPaused: false,
  };
}
