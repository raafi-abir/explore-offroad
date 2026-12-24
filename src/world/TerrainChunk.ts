import * as THREE from 'three';
import type { TerrainGenerator } from './TerrainGenerator';
import { Materials } from '../rendering/Materials';

export interface BuiltTerrain {
  mesh: THREE.Mesh;
  skirtMesh: THREE.Mesh;
  vertices: Float32Array;
  indices: Uint32Array;
  detailTexture: THREE.CanvasTexture;
}

const _col = new THREE.Color();
const _tmpCol = new THREE.Color();

/**
 * Generates vertex-colored PBR terrain geometry plus a surrounding distant horizon
 * ridge skirt so the outdoor landscape blends smoothly into atmospheric fog.
 */
export class TerrainChunk {
  static build(
    generator: TerrainGenerator,
    segments: number,
    maxAnisotropy: number,
  ): BuiltTerrain {
    const size = generator.worldSize;
    const half = size * 0.5;
    const vertCount = (segments + 1) * (segments + 1);
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = new Uint32Array(segments * segments * 6);

    const isWilderness = generator.environmentId === 'wilderness';

    // Biome reference palette (natural, muted, believable outdoor hues)
    const cGrass = new THREE.Color(isWilderness ? 0x4b5c34 : 0x5c6344);
    const cGrassDry = new THREE.Color(0x6b6c45);
    const cDirt = new THREE.Color(isWilderness ? 0x7a6248 : 0x7c6a55);
    const cMud = new THREE.Color(0x3a2b1f);
    const cGravel = new THREE.Color(0x7c7870);
    const cRock = new THREE.Color(isWilderness ? 0x625f58 : 0x6b6964);
    const cSnow = new THREE.Color(0xd5dce0);
    const cRiverBed = new THREE.Color(0x4f473b);

    const normal = { x: 0, y: 1, z: 0 };

    for (let iz = 0; iz <= segments; iz++) {
      const z = -half + (iz / segments) * size;
      for (let ix = 0; ix <= segments; ix++) {
        const x = -half + (ix / segments) * size;
        const idx = iz * (segments + 1) + ix;
        const sample = generator.sampleAt(x, z);
        const h = sample.height;

        positions[idx * 3] = x;
        positions[idx * 3 + 1] = h;
        positions[idx * 3 + 2] = z;

        uvs[idx * 2] = ix / segments;
        uvs[idx * 2 + 1] = iz / segments;

        generator.getNormalAt(x, z, normal);
        const slope = 1 - normal.y;

        // Subtle organic patch variation
        const patch = 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.07) * Math.cos(z * 0.06 - x * 0.05);

        if (isWilderness) {
          _col.copy(cGrass).lerp(cGrassDry, patch * 0.42);
          if (sample.trailFactor > 0.1) {
            _col.lerp(cDirt, Math.min(1, sample.trailFactor * 1.15));
          }
          if (sample.mudFactor > 0.08) {
            _col.lerp(cMud, Math.min(1, sample.mudFactor * 1.35));
          }
          if (sample.riverFactor > 0.2 && h < generator.waterLevel + 0.55) {
            _col.lerp(cRiverBed, Math.min(1, (generator.waterLevel + 0.55 - h) * 0.9));
          }
          if (slope > 0.18) {
            _col.lerp(cRock, Math.min(1, (slope - 0.18) * 3.2));
          }
          if (h > 18) {
            _col.lerp(cRock, Math.min(1, (h - 18) / 14));
          }
        } else {
          // Mountain Expedition vertex coloring
          _col.copy(cRock).lerp(cGravel, patch * 0.45);
          if (h < 12) {
            _col.lerp(cGrass, Math.min(1, (12 - h) / 9) * (1 - slope * 2.5));
          }
          if (sample.trailFactor > 0.12) {
            _tmpCol.copy(h > 21 ? cGravel : cDirt);
            _col.lerp(_tmpCol, Math.min(1, sample.trailFactor * 1.1));
          }
          if (slope > 0.24) {
            _col.lerp(cRock, Math.min(1, (slope - 0.24) * 3.5));
          }
          // Natural snow dusting above 36m on flatter ledges
          if (h > 34 && slope < 0.36) {
            const snowAmt = Math.min(1, (h - 34) / 16) * (1 - slope * 2.2);
            _col.lerp(cSnow, snowAmt * 0.85);
          }
        }

        // Subtle darkening near mud/river edges for realistic wetness contrast
        const wetness = isWilderness && h < generator.waterLevel + 0.35 ? 0.72 : 1.0;
        colors[idx * 3] = _col.r * wetness;
        colors[idx * 3 + 1] = _col.g * wetness;
        colors[idx * 3 + 2] = _col.b * wetness;
      }
    }

    let ptr = 0;
    const row = segments + 1;
    for (let iz = 0; iz < segments; iz++) {
      for (let ix = 0; ix < segments; ix++) {
        const a = iz * row + ix;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        // CCW upward-facing winding in Three.js (+Y up)
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeVertexNormals();

    const detailTexture = Materials.createTerrainDetailTexture(maxAnisotropy);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: detailTexture,
      roughness: 0.94,
      metalness: 0.02,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `terrain_${generator.environmentId}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;

    // Distant horizon mountain ring outside playable terrain (no floating slab look!)
    const skirtGeo = new THREE.RingGeometry(half - 6, half + 320, 48, 4);
    skirtGeo.rotateX(-Math.PI / 2);
    const sPos = skirtGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sz = sPos.getZ(i);
      const dist = Math.hypot(sx, sz);
      const t = Math.max(0, (dist - (half - 6)) / 320);
      const ridge =
        Math.sin(Math.atan2(sz, sx) * 9) * 14 +
        Math.cos(Math.atan2(sz, sx) * 15) * 9;
      sPos.setY(i, (isWilderness ? 16 : 38) + t * 52 + ridge * t);
    }
    skirtGeo.computeVertexNormals();
    const skirtMat = new THREE.MeshStandardMaterial({
      color: isWilderness ? 0x4b5849 : 0x5c6269,
      roughness: 1.0,
      metalness: 0.0,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.name = 'horizon_ring';

    return {
      mesh,
      skirtMesh,
      vertices: positions,
      indices,
      detailTexture,
    };
  }
}
