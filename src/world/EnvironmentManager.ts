import type { EnvironmentId } from '../config/GameConfig';

export interface EnvironmentInfo {
  id: EnvironmentId;
  name: string;
  region: string;
  description: string;
  surfaces: string;
  elevationRange: string;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
  hasWater: boolean;
}

export const ENVIRONMENTS: Record<EnvironmentId, EnvironmentInfo> = {
  wilderness: {
    id: 'wilderness',
    name: 'Green Wilderness',
    region: 'Cascade Foothills',
    description: 'Dense conifer trails, shallow river ford, deep mud hollows, timber proving ramps, and suspension mogul runs.',
    surfaces: 'Dirt · Mud · Grass · Water · Timber',
    elevationRange: '0 – 38 m',
    bgHex: 0xaabfc9,
    fogHex: 0xbaccd4,
    fogDensity: 0.0044,
    hasWater: true,
  },
  mountain: {
    id: 'mountain',
    name: 'Mountain Expedition',
    region: 'High Alpine Pass',
    description: 'Narrow gravel switchbacks, steep rocky grades, cliffside overlooks, and snow-dusted summit ridges.',
    surfaces: 'Gravel · Rock · Dirt · Grass',
    elevationRange: '3 – 78 m',
    bgHex: 0x9ab0c4,
    fogHex: 0xaec0d0,
    fogDensity: 0.0038,
    hasWater: false,
  },
};

export const ENVIRONMENT_ORDER: EnvironmentId[] = ['wilderness', 'mountain'];
