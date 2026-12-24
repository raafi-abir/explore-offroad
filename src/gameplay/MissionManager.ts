import type { EnvironmentId } from '../config/GameConfig';
import type { CheckpointPoint } from './CheckpointManager';

export interface MissionDefinition {
  id: string;
  title: string;
  category: 'mission' | 'challenge';
  environmentId: EnvironmentId;
  objective: string;
  reward: number;
  start: { x: number; z: number; yaw: number };
  checkpoints: CheckpointPoint[];
  noRolloverRequired?: boolean;
  recommendedVehicle?: string;
}

export const MISSIONS: MissionDefinition[] = [
  {
    id: 'mud_trail',
    title: 'Muddy Hollow Run',
    category: 'mission',
    environmentId: 'wilderness',
    objective: 'Navigate the deep mud bogs along the western forest loop without stalling.',
    reward: 450,
    start: { x: 0, z: 26, yaw: 0.72 },
    checkpoints: [
      { x: -30, z: 12, radius: 6.5 },
      { x: -56, z: 20, radius: 6.5 },
      { x: -72, z: -10, radius: 7.0 },
      { x: -64, z: -48, radius: 6.5 },
      { x: -24, z: -74, radius: 6.5 },
    ],
    recommendedVehicle: 'Titan 6×6',
  },
  {
    id: 'river_crossing',
    title: 'Shallow River Ford',
    category: 'mission',
    environmentId: 'wilderness',
    objective: 'Cross the meandering creek through three shallow fords and reach the northern clearing.',
    reward: 350,
    start: { x: 0, z: 24, yaw: 0 },
    checkpoints: [
      { x: 0, z: -6, radius: 6.0 },
      { x: 0, z: -34, radius: 7.0 },
      { x: 18, z: -56, radius: 6.5 },
      { x: 48, z: -32, radius: 7.0 },
      { x: 54, z: 10, radius: 6.5 },
    ],
    recommendedVehicle: 'Ranger 4×4',
  },
  {
    id: 'remote_checkpoint',
    title: 'Timberline Survey',
    category: 'mission',
    environmentId: 'wilderness',
    objective: 'Drive the full wilderness perimeter loop including the proving moguls and east ridge.',
    reward: 600,
    start: { x: 0, z: 26, yaw: -0.55 },
    checkpoints: [
      { x: 16, z: 2, radius: 6.0 },
      { x: 56, z: -18, radius: 6.5 },
      { x: 64, z: -58, radius: 6.5 },
      { x: 10, z: -92, radius: 7.0 },
      { x: -58, z: -56, radius: 6.5 },
      { x: 0, z: 24, radius: 7.0 },
    ],
  },
  {
    id: 'cargo_run',
    title: 'Outpost Cargo Supply',
    category: 'mission',
    environmentId: 'wilderness',
    objective: 'Haul heavy camp supplies across the mud trail and creek without rolling over.',
    reward: 700,
    start: { x: -4, z: 26, yaw: 0 },
    checkpoints: [
      { x: -11, z: 8, radius: 5.5 },
      { x: -42, z: -14, radius: 6.5 },
      { x: 0, z: -36, radius: 7.0 },
      { x: 42, z: -48, radius: 6.5 },
      { x: 74, z: -24, radius: 7.0 },
    ],
    noRolloverRequired: true,
    recommendedVehicle: 'Titan 6×6',
  },
  {
    id: 'mountain_climb',
    title: 'Alpine Switchback Climb',
    category: 'mission',
    environmentId: 'mountain',
    objective: 'Ascend the steep gravel switchbacks from base camp to the summit lookout plateau.',
    reward: 850,
    start: { x: 0, z: 118, yaw: 0 },
    checkpoints: [
      { x: 34, z: 82, radius: 7.5 },
      { x: 26, z: 42, radius: 7.5 },
      { x: -42, z: 4, radius: 7.5 },
      { x: 18, z: -42, radius: 7.5 },
      { x: -24, z: -84, radius: 7.5 },
      { x: -18, z: -112, radius: 8.5 },
    ],
    recommendedVehicle: 'Atlas Overland',
  },
  {
    id: 'rocky_ridge',
    title: 'Rocky Ridge Balance',
    category: 'mission',
    environmentId: 'mountain',
    objective: 'Hold your line up the exposed alpine rocks without a single rollover.',
    reward: 900,
    start: { x: 0, z: 118, yaw: 0 },
    checkpoints: [
      { x: 28, z: 88, radius: 7.0 },
      { x: 44, z: 58, radius: 7.0 },
      { x: -12, z: 22, radius: 7.0 },
      { x: -34, z: -24, radius: 7.0 },
      { x: 16, z: -64, radius: 7.5 },
      { x: -18, z: -112, radius: 8.5 },
    ],
    noRolloverRequired: true,
    recommendedVehicle: 'Atlas Overland',
  },
  // --- 5 Phase 2 Optional Challenges ---
  {
    id: 'ch_mud_trial',
    title: 'Mud Trail Challenge',
    category: 'challenge',
    environmentId: 'wilderness',
    objective: 'Sprint across the deepest puddle-soaked mud stretches without losing momentum.',
    reward: 500,
    start: { x: -46, z: 28, yaw: 0.35 },
    checkpoints: [
      { x: -64, z: 6, radius: 5.5 },
      { x: -68, z: -12, radius: 5.5 },
      { x: -56, z: -26, radius: 5.5 },
      { x: -28, z: -34, radius: 6.0 },
    ],
    recommendedVehicle: 'Titan 6×6',
  },
  {
    id: 'ch_mountain_climb',
    title: 'Mountain Climb Challenge',
    category: 'challenge',
    environmentId: 'mountain',
    objective: 'Direct uphill test targeting steep rock faces and loose scree.',
    reward: 750,
    start: { x: 10, z: 98, yaw: 0 },
    checkpoints: [
      { x: 18, z: 62, radius: 6.0 },
      { x: 8, z: 14, radius: 6.0 },
      { x: -6, z: -36, radius: 6.5 },
      { x: -18, z: -112, radius: 8.0 },
    ],
    recommendedVehicle: 'Atlas Overland',
  },
  {
    id: 'ch_river_crossing',
    title: 'River Crossing Challenge',
    category: 'challenge',
    environmentId: 'wilderness',
    objective: 'Back-and-forth creek ford navigating high water drag and muddy banks.',
    reward: 480,
    start: { x: -20, z: -12, yaw: 0 },
    checkpoints: [
      { x: -14, z: -38, radius: 6.0 },
      { x: 12, z: -50, radius: 6.0 },
      { x: 24, z: -22, radius: 6.0 },
      { x: 48, z: -36, radius: 6.5 },
    ],
    recommendedVehicle: 'Ranger 4×4',
  },
  {
    id: 'ch_precision',
    title: 'Precision Driving Challenge',
    category: 'challenge',
    environmentId: 'wilderness',
    objective: 'Thread the timber ramp and articulation moguls smoothly without rolling.',
    reward: 520,
    start: { x: -11, z: 22, yaw: 0 },
    checkpoints: [
      { x: -11, z: 8, radius: 4.5 },
      { x: 0, z: -4, radius: 4.5 },
      { x: 16, z: -6, radius: 4.5 },
      { x: 16, z: 14, radius: 4.8 },
    ],
    noRolloverRequired: true,
  },
  {
    id: 'ch_cargo_transport',
    title: 'Cargo Transport Challenge',
    category: 'challenge',
    environmentId: 'mountain',
    objective: 'Steady high-altitude supply delivery up the switchback pass with zero rollovers.',
    reward: 950,
    start: { x: 0, z: 118, yaw: 0 },
    checkpoints: [
      { x: 30, z: 84, radius: 6.5 },
      { x: 22, z: 42, radius: 6.5 },
      { x: -38, z: 6, radius: 6.5 },
      { x: -18, z: -112, radius: 8.5 },
    ],
    noRolloverRequired: true,
    recommendedVehicle: 'Titan 6×6',
  },
];

export class MissionManager {
  public activeMission: MissionDefinition | null = null;
  public elapsedSec = 0;

  getMissionsForEnvironment(envId?: EnvironmentId): MissionDefinition[] {
    if (!envId) return MISSIONS;
    return MISSIONS.filter((m) => m.environmentId === envId);
  }

  start(missionId: string): MissionDefinition | null {
    const m = MISSIONS.find((x) => x.id === missionId) ?? null;
    this.activeMission = m;
    this.elapsedSec = 0;
    return m;
  }

  stop(): void {
    this.activeMission = null;
    this.elapsedSec = 0;
  }
}
