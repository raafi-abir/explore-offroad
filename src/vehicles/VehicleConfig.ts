import { VehicleId } from '../config/GameConfig';

export interface WheelMountConfig {
  id: string;
  axleIndex: number; // 0 = front, 1 = mid/rear, 2 = rear2 (6x6)
  isLeft: boolean;
  localX: number; // meters relative to chassis center
  localY: number; // upper suspension mount height relative to chassis center
  localZ: number; // forward is -Z
  steerable: boolean;
  steerRatio?: number; // 1.0 front, optional subtle rear steer
  driven: boolean;
  hasHandbrake: boolean;
  radius: number;
  width: number;
  restLength: number;
  maxCompression: number;
  maxExtension: number;
  springStiffness: number; // N/m
  bumpDamping: number; // N*s/m
  reboundDamping: number; // N*s/m
}

export interface TorquePoint {
  rpm: number;
  torqueNm: number;
}

export interface VehicleAppearance {
  bodyColor: number;
  accentColor: number;
  trimColor: number;
  rimColor: number;
  style: 'pickup' | 'suv' | 'truck6x6';
  bodyLength: number;
  bodyWidth: number;
  bodyHeight: number;
  cabHeight: number;
  groundClearance: number;
}

export interface VehicleConfig {
  id: VehicleId;
  name: string;
  className: string;
  description: string;
  drivetrainLabel: '4WD' | 'AWD' | '6WD';
  massKg: number;
  centerOfMassOffset: { x: number; y: number; z: number };
  chassisHalfExtents: { x: number; y: number; z: number };
  maxSteerAngleDeg: number;
  steerSpeed: number; // rad/s
  powerHp: number;
  peakTorqueNm: number;
  idleRpm: number;
  maxRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  torqueCurve: TorquePoint[];
  gearRatios: number[]; // index 0 = reverse, 1..N = forward gears
  finalDriveRatio: number;
  engineBrakingNm: number;
  drivetrainEfficiency: number;
  tireLongGrip: number;
  tireLatGrip: number;
  maxBrakeTorqueNm: number;
  handbrakeTorqueNm: number;
  antiRollStiffness: number; // N/m per axle
  aeroDrag: number;
  frontBias: number; // 0..1 torque bias to front axle
  wheels: WheelMountConfig[];
  appearance: VehicleAppearance;
  cockpitOffset: { x: number; y: number; z: number };
  audioProfile: {
    baseFreq: number;
    cylinders: number;
    rumble: number;
    turboWhine: number;
  };
  unlockCost: number;
}

function make4x4Wheels(
  trackHalf: number,
  mountY: number,
  frontZ: number,
  rearZ: number,
  radius: number,
  width: number,
  restLength: number,
  stiffnessFront: number,
  stiffnessRear: number,
  bump: number,
  rebound: number,
): WheelMountConfig[] {
  return [
    {
      id: 'FL',
      axleIndex: 0,
      isLeft: true,
      localX: -trackHalf,
      localY: mountY,
      localZ: frontZ,
      steerable: true,
      steerRatio: 1,
      driven: true,
      hasHandbrake: false,
      radius,
      width,
      restLength,
      maxCompression: 0.24,
      maxExtension: 0.22,
      springStiffness: stiffnessFront,
      bumpDamping: bump,
      reboundDamping: rebound,
    },
    {
      id: 'FR',
      axleIndex: 0,
      isLeft: false,
      localX: trackHalf,
      localY: mountY,
      localZ: frontZ,
      steerable: true,
      steerRatio: 1,
      driven: true,
      hasHandbrake: false,
      radius,
      width,
      restLength,
      maxCompression: 0.24,
      maxExtension: 0.22,
      springStiffness: stiffnessFront,
      bumpDamping: bump,
      reboundDamping: rebound,
    },
    {
      id: 'RL',
      axleIndex: 1,
      isLeft: true,
      localX: -trackHalf,
      localY: mountY,
      localZ: rearZ,
      steerable: false,
      driven: true,
      hasHandbrake: true,
      radius,
      width,
      restLength,
      maxCompression: 0.26,
      maxExtension: 0.24,
      springStiffness: stiffnessRear,
      bumpDamping: bump * 1.05,
      reboundDamping: rebound * 1.05,
    },
    {
      id: 'RR',
      axleIndex: 1,
      isLeft: false,
      localX: trackHalf,
      localY: mountY,
      localZ: rearZ,
      steerable: false,
      driven: true,
      hasHandbrake: true,
      radius,
      width,
      restLength,
      maxCompression: 0.26,
      maxExtension: 0.24,
      springStiffness: stiffnessRear,
      bumpDamping: bump * 1.05,
      reboundDamping: rebound * 1.05,
    },
  ];
}

export const VEHICLE_CONFIGS: Record<VehicleId, VehicleConfig> = {
  pickup: {
    id: 'pickup',
    name: 'Ranger 4×4',
    className: '4×4 Pickup Truck',
    description: 'Balanced trail pickup with dual-range 4WD, long-travel coilovers, and reliable low-end grunt.',
    drivetrainLabel: '4WD',
    massKg: 1980,
    centerOfMassOffset: { x: 0, y: -0.22, z: -0.08 },
    chassisHalfExtents: { x: 0.96, y: 0.52, z: 2.38 },
    maxSteerAngleDeg: 34,
    steerSpeed: 3.1,
    powerHp: 285,
    peakTorqueNm: 470,
    idleRpm: 820,
    maxRpm: 6000,
    shiftUpRpm: 5100,
    shiftDownRpm: 2150,
    torqueCurve: [
      { rpm: 800, torqueNm: 280 },
      { rpm: 1800, torqueNm: 410 },
      { rpm: 3000, torqueNm: 470 },
      { rpm: 4200, torqueNm: 455 },
      { rpm: 5200, torqueNm: 385 },
      { rpm: 6000, torqueNm: 290 },
    ],
    gearRatios: [-3.85, 4.15, 2.55, 1.72, 1.25, 0.94],
    finalDriveRatio: 4.1,
    engineBrakingNm: 95,
    drivetrainEfficiency: 0.88,
    tireLongGrip: 1.05,
    tireLatGrip: 1.08,
    maxBrakeTorqueNm: 3800,
    handbrakeTorqueNm: 5200,
    antiRollStiffness: 9500,
    aeroDrag: 0.44,
    frontBias: 0.46,
    wheels: make4x4Wheels(0.95, -0.28, -1.52, 1.48, 0.44, 0.31, 0.48, 34000, 32500, 4400, 5800),
    appearance: {
      bodyColor: 0xb85527, // burnt terracotta expedition paint
      accentColor: 0x26292e,
      trimColor: 0x1e2124,
      rimColor: 0x3b3f44,
      style: 'pickup',
      bodyLength: 4.82,
      bodyWidth: 1.92,
      bodyHeight: 0.68,
      cabHeight: 0.72,
      groundClearance: 0.36,
    },
    cockpitOffset: { x: -0.44, y: 0.68, z: -0.22 },
    audioProfile: {
      baseFreq: 52,
      cylinders: 6,
      rumble: 0.52,
      turboWhine: 0.12,
    },
    unlockCost: 0,
  },

  suv: {
    id: 'suv',
    name: 'Atlas Overland',
    className: 'Off-Road SUV',
    description: 'Nimble short-wheelbase AWD crawler tuned for rocky switchbacks, steep articulation, and rapid recovery.',
    drivetrainLabel: 'AWD',
    massKg: 1760,
    centerOfMassOffset: { x: 0, y: -0.24, z: 0.04 },
    chassisHalfExtents: { x: 0.94, y: 0.56, z: 2.08 },
    maxSteerAngleDeg: 38,
    steerSpeed: 3.6,
    powerHp: 310,
    peakTorqueNm: 435,
    idleRpm: 880,
    maxRpm: 6500,
    shiftUpRpm: 5600,
    shiftDownRpm: 2350,
    torqueCurve: [
      { rpm: 800, torqueNm: 245 },
      { rpm: 2000, torqueNm: 380 },
      { rpm: 3600, torqueNm: 435 },
      { rpm: 4800, torqueNm: 420 },
      { rpm: 5800, torqueNm: 360 },
      { rpm: 6500, torqueNm: 275 },
    ],
    gearRatios: [-3.9, 4.35, 2.72, 1.84, 1.32, 0.98],
    finalDriveRatio: 4.3,
    engineBrakingNm: 82,
    drivetrainEfficiency: 0.9,
    tireLongGrip: 1.12,
    tireLatGrip: 1.16,
    maxBrakeTorqueNm: 3500,
    handbrakeTorqueNm: 4800,
    antiRollStiffness: 11200,
    aeroDrag: 0.42,
    frontBias: 0.48,
    wheels: make4x4Wheels(0.94, -0.26, -1.32, 1.32, 0.42, 0.29, 0.5, 29500, 29000, 3900, 5200),
    appearance: {
      bodyColor: 0x3b5240, // forest olive matte
      accentColor: 0xd4a45a, // desert sand pinstripe accent
      trimColor: 0x1b1e21,
      rimColor: 0x8a8d8f,
      style: 'suv',
      bodyLength: 4.22,
      bodyWidth: 1.88,
      bodyHeight: 0.72,
      cabHeight: 0.76,
      groundClearance: 0.38,
    },
    cockpitOffset: { x: -0.43, y: 0.72, z: -0.18 },
    audioProfile: {
      baseFreq: 60,
      cylinders: 6,
      rumble: 0.38,
      turboWhine: 0.22,
    },
    unlockCost: 0,
  },

  truck6x6: {
    id: 'truck6x6',
    name: 'Titan 6×6',
    className: 'Heavy Expedition Truck',
    description: 'Six independent raycast wheels, massive turbo-diesel torque, dual rear axles for deep mud and heavy grades.',
    drivetrainLabel: '6WD',
    massKg: 3850,
    centerOfMassOffset: { x: 0, y: -0.16, z: 0.12 },
    chassisHalfExtents: { x: 1.08, y: 0.66, z: 3.05 },
    maxSteerAngleDeg: 30,
    steerSpeed: 2.35,
    powerHp: 460,
    peakTorqueNm: 1120,
    idleRpm: 620,
    maxRpm: 3800,
    shiftUpRpm: 3200,
    shiftDownRpm: 1250,
    torqueCurve: [
      { rpm: 600, torqueNm: 760 },
      { rpm: 1200, torqueNm: 1080 },
      { rpm: 1900, torqueNm: 1120 },
      { rpm: 2600, torqueNm: 1020 },
      { rpm: 3300, torqueNm: 820 },
      { rpm: 3800, torqueNm: 580 },
    ],
    gearRatios: [-4.6, 5.2, 3.35, 2.24, 1.56, 1.12, 0.86],
    finalDriveRatio: 4.55,
    engineBrakingNm: 220,
    drivetrainEfficiency: 0.84,
    tireLongGrip: 1.08,
    tireLatGrip: 1.02,
    maxBrakeTorqueNm: 7600,
    handbrakeTorqueNm: 9800,
    antiRollStiffness: 16500,
    aeroDrag: 0.72,
    frontBias: 0.34,
    wheels: [
      // Front axle
      {
        id: 'FL',
        axleIndex: 0,
        isLeft: true,
        localX: -1.07,
        localY: -0.34,
        localZ: -1.96,
        steerable: true,
        steerRatio: 1,
        driven: true,
        hasHandbrake: false,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 51000,
        bumpDamping: 7200,
        reboundDamping: 9600,
      },
      {
        id: 'FR',
        axleIndex: 0,
        isLeft: false,
        localX: 1.07,
        localY: -0.34,
        localZ: -1.96,
        steerable: true,
        steerRatio: 1,
        driven: true,
        hasHandbrake: false,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 51000,
        bumpDamping: 7200,
        reboundDamping: 9600,
      },
      // Middle axle
      {
        id: 'ML',
        axleIndex: 1,
        isLeft: true,
        localX: -1.07,
        localY: -0.34,
        localZ: 0.68,
        steerable: false,
        driven: true,
        hasHandbrake: true,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 49000,
        bumpDamping: 7000,
        reboundDamping: 9200,
      },
      {
        id: 'MR',
        axleIndex: 1,
        isLeft: false,
        localX: 1.07,
        localY: -0.34,
        localZ: 0.68,
        steerable: false,
        driven: true,
        hasHandbrake: true,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 49000,
        bumpDamping: 7000,
        reboundDamping: 9200,
      },
      // Rear axle
      {
        id: 'RL',
        axleIndex: 2,
        isLeft: true,
        localX: -1.07,
        localY: -0.34,
        localZ: 2.02,
        steerable: false,
        driven: true,
        hasHandbrake: true,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 49000,
        bumpDamping: 7000,
        reboundDamping: 9200,
      },
      {
        id: 'RR',
        axleIndex: 2,
        isLeft: false,
        localX: 1.07,
        localY: -0.34,
        localZ: 2.02,
        steerable: false,
        driven: true,
        hasHandbrake: true,
        radius: 0.56,
        width: 0.41,
        restLength: 0.56,
        maxCompression: 0.28,
        maxExtension: 0.25,
        springStiffness: 49000,
        bumpDamping: 7000,
        reboundDamping: 9200,
      },
    ],
    appearance: {
      bodyColor: 0xbda982, // expedition sand khaki
      accentColor: 0x2a2f34,
      trimColor: 0x1a1c1f,
      rimColor: 0x2d3033,
      style: 'truck6x6',
      bodyLength: 6.2,
      bodyWidth: 2.16,
      bodyHeight: 0.88,
      cabHeight: 0.96,
      groundClearance: 0.46,
    },
    cockpitOffset: { x: -0.52, y: 1.05, z: -1.68 },
    audioProfile: {
      baseFreq: 36,
      cylinders: 8,
      rumble: 0.82,
      turboWhine: 0.42,
    },
    unlockCost: 0,
  },
};

export const VEHICLE_ORDER: VehicleId[] = ['pickup', 'suv', 'truck6x6'];
