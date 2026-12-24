/**
 * Centralized surface material physics and feedback profiles.
 * Every terrain material defines friction, rolling resistance, sound profile,
 * particle tint, and visual color reference.
 */

export type SurfaceType = 'dirt' | 'mud' | 'grass' | 'gravel' | 'rock' | 'water' | 'ramp';

export interface SurfaceProperties {
  type: SurfaceType;
  label: string;
  friction: number; // peak tire-surface mu
  lateralGripScale: number; // directional stability factor
  rollingResistance: number; // coefficient of rolling resistance
  sinkDrag: number; // extra viscous resistance (mud / water)
  soundProfile: 'dirt' | 'mud' | 'gravel' | 'water' | 'rock';
  particleColor: number;
  particleSize: number;
  skidColor: number;
  skidOpacity: number;
}

export const SURFACES: Record<SurfaceType, SurfaceProperties> = {
  dirt: {
    type: 'dirt',
    label: 'Packed Dirt',
    friction: 0.96,
    lateralGripScale: 1.0,
    rollingResistance: 0.024,
    sinkDrag: 0.0,
    soundProfile: 'dirt',
    particleColor: 0x8e7255,
    particleSize: 0.42,
    skidColor: 0x4b3826,
    skidOpacity: 0.34,
  },
  mud: {
    type: 'mud',
    label: 'Deep Mud',
    friction: 0.56,
    lateralGripScale: 0.72,
    rollingResistance: 0.075,
    sinkDrag: 0.65,
    soundProfile: 'mud',
    particleColor: 0x3f2d1e,
    particleSize: 0.38,
    skidColor: 0x2a1d13,
    skidOpacity: 0.58,
  },
  grass: {
    type: 'grass',
    label: 'Meadow Grass',
    friction: 0.84,
    lateralGripScale: 0.9,
    rollingResistance: 0.036,
    sinkDrag: 0.08,
    soundProfile: 'dirt',
    particleColor: 0x5c6b3f,
    particleSize: 0.34,
    skidColor: 0x3f3c26,
    skidOpacity: 0.28,
  },
  gravel: {
    type: 'gravel',
    label: 'Loose Gravel',
    friction: 0.79,
    lateralGripScale: 0.82,
    rollingResistance: 0.034,
    sinkDrag: 0.05,
    soundProfile: 'gravel',
    particleColor: 0x9b968d,
    particleSize: 0.28,
    skidColor: 0x5c564e,
    skidOpacity: 0.26,
  },
  rock: {
    type: 'rock',
    label: 'Alpine Rock',
    friction: 1.12,
    lateralGripScale: 1.08,
    rollingResistance: 0.018,
    sinkDrag: 0.0,
    soundProfile: 'rock',
    particleColor: 0x7c7974,
    particleSize: 0.22,
    skidColor: 0x2a2928,
    skidOpacity: 0.22,
  },
  water: {
    type: 'water',
    label: 'Shallow Stream',
    friction: 0.62,
    lateralGripScale: 0.78,
    rollingResistance: 0.055,
    sinkDrag: 1.15,
    soundProfile: 'water',
    particleColor: 0xd9edf7,
    particleSize: 0.52,
    skidColor: 0x2d434f,
    skidOpacity: 0.12,
  },
  ramp: {
    type: 'ramp',
    label: 'Timber Deck',
    friction: 1.05,
    lateralGripScale: 1.04,
    rollingResistance: 0.016,
    sinkDrag: 0.0,
    soundProfile: 'rock',
    particleColor: 0x856a4c,
    particleSize: 0.2,
    skidColor: 0x2b2118,
    skidOpacity: 0.24,
  },
};

export type SurfaceSampler = (x: number, y: number, z: number) => SurfaceType;

export class SurfaceManager {
  private sampler: SurfaceSampler = () => 'dirt';
  private waterLevel = -999;
  private wetness = 0; // 0..1 driven by Weather/AtmosphereSystem
  private wetOut: SurfaceProperties = { ...SURFACES.dirt };

  setSampler(sampler: SurfaceSampler, waterLevel: number): void {
    this.sampler = sampler;
    this.waterLevel = waterLevel;
  }

  setWetness(wetness: number): void {
    this.wetness = Math.max(0, Math.min(1, wetness));
  }

  getWetness(): number {
    return this.wetness;
  }

  getWaterLevel(): number {
    return this.waterLevel;
  }

  getSurfaceAt(x: number, y: number, z: number, colliderTag?: string): SurfaceProperties {
    let base: SurfaceProperties;
    if (colliderTag === 'ramp') {
      base = SURFACES.ramp;
    } else if (colliderTag === 'rock') {
      base = SURFACES.rock;
    } else if (y < this.waterLevel - 0.04) {
      base = SURFACES.water;
    } else {
      const type = this.sampler(x, y, z);
      base = SURFACES[type];
    }

    if (this.wetness < 0.04 || base.type === 'water') {
      return base;
    }

    // Wet ground genuinely lowers peak tire grip and increases soft-soil viscous drag
    const gripDrop =
      base.type === 'mud' ? 0.24 : base.type === 'dirt' ? 0.2 : base.type === 'grass' ? 0.22 : base.type === 'ramp' ? 0.18 : 0.14;
    const w = this.wetness;
    const out = this.wetOut;
    out.type = base.type;
    out.label = w > 0.45 && base.type !== 'mud' ? `Wet ${base.label}` : base.label;
    out.friction = base.friction * (1 - gripDrop * w);
    out.lateralGripScale = base.lateralGripScale * (1 - gripDrop * 0.65 * w);
    out.rollingResistance = base.rollingResistance * (1 + 0.35 * w);
    out.sinkDrag = base.sinkDrag + (base.type === 'dirt' || base.type === 'grass' ? 0.22 * w : 0.18 * w);
    out.soundProfile = w > 0.55 && base.soundProfile === 'dirt' ? 'mud' : base.soundProfile;
    out.particleColor = w > 0.5 ? 0x4b3b2c : base.particleColor;
    out.particleSize = base.particleSize;
    out.skidColor = w > 0.4 ? 0x2c2016 : base.skidColor;
    out.skidOpacity = Math.min(0.75, base.skidOpacity + 0.18 * w);
    return out;
  }
}
