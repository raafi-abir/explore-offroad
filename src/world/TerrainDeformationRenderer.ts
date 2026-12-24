import * as THREE from 'three';
import {
  DEFORM_CHUNKS_PER_SIDE,
  DEFORM_CHUNK_SIZE,
  DEFORM_WORLD_SIZE,
  ID_TO_SURFACE,
  SURFACE_DEFORM_PROFILES,
  type DeformChunkData,
  type TerrainDeformationField,
} from './TerrainDeformationField';
import type { BuiltTerrain } from './TerrainChunk';

interface RenderChunk {
  key: number;
  cx: number;
  cz: number;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  baseHeights: Float32Array;
  baseColors: Float32Array;
  posAttr: THREE.BufferAttribute;
  normAttr: THREE.BufferAttribute;
  colAttr: THREE.BufferAttribute;
  wetAttr: THREE.BufferAttribute;
  cells: number;
  stride: number;
  lastSyncedVersion: number;
}

const _mudDark = new THREE.Color(0x261a11);
const _dirtDark = new THREE.Color(0x473524);
const _grassPress = new THREE.Color(0x524c30);
const _gravelPress = new THREE.Color(0x5d5852);
const _tmpCol = new THREE.Color();

/**
 * Seamless high-resolution deformed terrain chunk renderer.
 *
 * Architecture:
 * - Untouched terrain stays a single 160x160 base draw call (zero overhead).
 * - A tiny 16x16 DataTexture chunk mask (`256 B`) injected via `onBeforeCompile`
 *   discards fragments strictly inside active deformed chunks so deep carved ruts
 *   are never occluded by the coarse base mesh.
 * - Each active 24x24 m chunk aligns directly to 10x10 base terrain quads and every
 *   quality resolution (40, 60, 80) is an exact multiple of 10, eliminating T-junctions
 *   and hairline cracks along chunk boundaries.
 * - Updates only dirty vertex rectangles (+1-ring border for smooth normals) with batched
 *   partial GPU buffer uploads (`addUpdateRange`).
 */
export class TerrainDeformationRenderer {
  public readonly group = new THREE.Group();
  private readonly chunkMap = new Map<number, RenderChunk>();
  private readonly maskData: Uint8Array;
  private readonly maskTexture: THREE.DataTexture;
  private chunkMaterial: THREE.MeshStandardMaterial | null = null;
  private baseTerrain: BuiltTerrain | null = null;
  private baseSegments = 160;
  private wetness = 0;

  // Performance metrics
  public lastUploadMs = 0;
  public lastDirtyVertices = 0;
  public lastUpdatedChunks = 0;

  constructor(private readonly field: TerrainDeformationField) {
    this.group.name = 'deformedTerrainChunks';
    this.maskData = new Uint8Array(DEFORM_CHUNKS_PER_SIDE * DEFORM_CHUNKS_PER_SIDE * 4);
    this.maskTexture = new THREE.DataTexture(
      this.maskData,
      DEFORM_CHUNKS_PER_SIDE,
      DEFORM_CHUNKS_PER_SIDE,
      THREE.RGBAFormat,
    );
    this.maskTexture.magFilter = THREE.NearestFilter;
    this.maskTexture.minFilter = THREE.NearestFilter;
    this.maskTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.maskTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.maskTexture.needsUpdate = true;
  }

  /**
   * Binds the base terrain mesh and patches its PBR material to seamlessly hand off
   * deformed 24x24 m tiles to high-resolution chunk meshes with zero occlusion or cracks.
   */
  attachBaseTerrain(built: BuiltTerrain, baseSegments: number): void {
    this.clear();
    this.baseTerrain = built;
    this.baseSegments = baseSegments;

    // Share the exact base terrain detail texture & PBR properties for seamless color continuity
    const baseMat = built.mesh.material as THREE.MeshStandardMaterial;
    this.patchBaseMaterialCutout(baseMat);

    const chunkMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: built.detailTexture,
      roughness: baseMat.roughness,
      metalness: baseMat.metalness,
    });
    this.patchDeformedChunkMaterial(chunkMat);
    this.chunkMaterial = chunkMat;

    // Register callback when new chunks become active
    this.field.onChunkActivated = (chunk) => {
      this.setChunkMask(chunk.cx, chunk.cz, true);
    };
  }

  private patchBaseMaterialCutout(mat: THREE.MeshStandardMaterial): void {
    const maskTex = this.maskTexture;
    mat.customProgramCacheKey = () => 'offroad_base_terrain_cutout_v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDeformMask = { value: maskTex };
      shader.uniforms.uWorldSize = { value: DEFORM_WORLD_SIZE };
      shader.uniforms.uChunkSize = { value: DEFORM_CHUNK_SIZE };
      shader.uniforms.uChunksPerSide = { value: DEFORM_CHUNKS_PER_SIDE };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform sampler2D uDeformMask;
           uniform float uWorldSize;
           uniform float uChunkSize;
           uniform float uChunksPerSide;
           varying vec3 vTerrainWorldPos;`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
           {
             float halfW = uWorldSize * 0.5;
             vec2 chunkF = (vTerrainWorldPos.xz + vec2(halfW)) / uChunkSize;
             vec2 uvM = (floor(chunkF) + vec2(0.5)) / uChunksPerSide;
             if (uvM.x > 0.0 && uvM.x < 1.0 && uvM.y > 0.0 && uvM.y < 1.0) {
               if (texture2D(uDeformMask, uvM).r > 0.5) discard;
             }
           }`,
        );
    };
    mat.needsUpdate = true;
  }

  private patchDeformedChunkMaterial(mat: THREE.MeshStandardMaterial): void {
    mat.customProgramCacheKey = () => 'offroad_deform_chunk_pbr_v1';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aRutWet;
           varying float vRutWet;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vRutWet = aRutWet;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying float vRutWet;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           // Fresh mud & damp ruts glisten realistically under sunlight & headlights
           roughnessFactor = mix(roughnessFactor, 0.24, clamp(vRutWet * 0.85, 0.0, 0.82));`,
        );
    };
    mat.needsUpdate = true;
  }

  setWetness(wetness: number): void {
    this.wetness = wetness < 0 ? 0 : wetness > 1 ? 1 : wetness;
    if (this.chunkMaterial && this.baseTerrain) {
      const baseMat = this.baseTerrain.mesh.material as THREE.MeshStandardMaterial;
      this.chunkMaterial.roughness = baseMat.roughness;
      this.chunkMaterial.color.copy(baseMat.color);
    }
  }

  get activeRenderChunkCount(): number {
    return this.chunkMap.size;
  }

  private setChunkMask(cx: number, cz: number, active: boolean): void {
    if (cx < 0 || cz < 0 || cx >= DEFORM_CHUNKS_PER_SIDE || cz >= DEFORM_CHUNKS_PER_SIDE) return;
    const idx = (cz * DEFORM_CHUNKS_PER_SIDE + cx) * 4;
    const val = active ? 255 : 0;
    if (this.maskData[idx] === val) return;
    this.maskData[idx] = val;
    this.maskData[idx + 3] = 255;
    this.maskTexture.needsUpdate = true;
  }

  /**
   * Samples exact base terrain triangle height & vertex color at (wx, wz) using the exact
   * same (a-c-b / b-c-d) diagonal triangulation as TerrainChunk.ts so borders align seamlessly.
   */
  private sampleBaseTerrain(wx: number, wz: number, outColor: THREE.Color): number {
    const built = this.baseTerrain!;
    const segs = this.baseSegments;
    const size = DEFORM_WORLD_SIZE;
    const half = size * 0.5;
    const step = size / segs;

    const gx = Math.max(0, Math.min(segs, (wx + half) / step));
    const gz = Math.max(0, Math.min(segs, (wz + half) / step));
    const ix = Math.min(segs - 1, Math.floor(gx));
    const iz = Math.min(segs - 1, Math.floor(gz));
    const u = gx - ix;
    const v = gz - iz;

    const row = segs + 1;
    const iA = iz * row + ix;
    const iB = iA + 1;
    const iC = iA + row;
    const iD = iC + 1;

    const pos = built.vertices;
    const colAttr = built.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const cols = colAttr.array as Float32Array;

    // Exact match with TerrainChunk.ts winding: tri 1 = (a, c, b), tri 2 = (b, c, d)
    let wA = 0;
    let wB = 0;
    let wC = 0;
    let wD = 0;
    if (u + v <= 1.0) {
      wA = 1 - u - v;
      wB = u;
      wC = v;
    } else {
      wB = 1 - v;
      wC = 1 - u;
      wD = u + v - 1;
    }

    const y =
      pos[iA * 3 + 1] * wA +
      pos[iB * 3 + 1] * wB +
      pos[iC * 3 + 1] * wC +
      pos[iD * 3 + 1] * wD;

    outColor.setRGB(
      cols[iA * 3] * wA + cols[iB * 3] * wB + cols[iC * 3] * wC + cols[iD * 3] * wD,
      cols[iA * 3 + 1] * wA + cols[iB * 3 + 1] * wB + cols[iC * 3 + 1] * wC + cols[iD * 3 + 1] * wD,
      cols[iA * 3 + 2] * wA + cols[iB * 3 + 2] * wB + cols[iC * 3 + 2] * wC + cols[iD * 3 + 2] * wD,
    );
    return y;
  }

  private createRenderChunk(data: DeformChunkData): RenderChunk {
    const cells = data.cells;
    const stride = data.stride;
    const vertCount = stride * stride;
    const cellSize = DEFORM_CHUNK_SIZE / cells;

    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const wet = new Float32Array(vertCount);
    const baseHeights = new Float32Array(vertCount);
    const baseColors = new Float32Array(vertCount * 3);
    const indices = new Uint32Array(cells * cells * 6);

    const worldSize = DEFORM_WORLD_SIZE;
    const half = worldSize * 0.5;

    for (let iz = 0; iz < stride; iz++) {
      const wz = data.worldMinZ + iz * cellSize;
      const uvZ = (wz + half) / worldSize;
      for (let ix = 0; ix < stride; ix++) {
        const wx = data.worldMinX + ix * cellSize;
        const uvX = (wx + half) / worldSize;
        const idx = iz * stride + ix;

        const baseY = this.sampleBaseTerrain(wx, wz, _tmpCol);
        baseHeights[idx] = baseY;
        baseColors[idx * 3] = _tmpCol.r;
        baseColors[idx * 3 + 1] = _tmpCol.g;
        baseColors[idx * 3 + 2] = _tmpCol.b;

        positions[idx * 3] = wx;
        positions[idx * 3 + 1] = baseY + data.heightOffset[idx];
        positions[idx * 3 + 2] = wz;

        normals[idx * 3] = 0;
        normals[idx * 3 + 1] = 1;
        normals[idx * 3 + 2] = 0;

        colors[idx * 3] = _tmpCol.r;
        colors[idx * 3 + 1] = _tmpCol.g;
        colors[idx * 3 + 2] = _tmpCol.b;

        uvs[idx * 2] = uvX;
        uvs[idx * 2 + 1] = uvZ;
      }
    }

    let ptr = 0;
    for (let iz = 0; iz < cells; iz++) {
      for (let ix = 0; ix < cells; ix++) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }

    const geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const normAttr = new THREE.BufferAttribute(normals, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const wetAttr = new THREE.BufferAttribute(wet, 1);

    posAttr.setUsage(THREE.DynamicDrawUsage);
    normAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    wetAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', posAttr);
    geometry.setAttribute('normal', normAttr);
    geometry.setAttribute('color', colAttr);
    geometry.setAttribute('aRutWet', wetAttr);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const mesh = new THREE.Mesh(geometry, this.chunkMaterial!);
    mesh.name = `deform_chunk_${data.cx}_${data.cz}`;
    mesh.receiveShadow = true;
    mesh.castShadow = false;

    this.group.add(mesh);
    this.setChunkMask(data.cx, data.cz, true);

    const rc: RenderChunk = {
      key: data.key,
      cx: data.cx,
      cz: data.cz,
      mesh,
      geometry,
      baseHeights,
      baseColors,
      posAttr,
      normAttr,
      colAttr,
      wetAttr,
      cells,
      stride,
      lastSyncedVersion: -1,
    };

    // Full initial normal + color bake once on allocation
    this.syncDirtyRegion(rc, data, 0, cells, 0, cells);
    geometry.computeBoundingSphere();
    return rc;
  }

  /**
   * Synchronizes all dirty terrain deformation chunks to GPU buffers once per render frame.
   * Uses dirty-region tracking (+1-ring border for smooth normals) and partial GPU upload ranges.
   */
  sync(cameraPos?: THREE.Vector3): void {
    if (!this.baseTerrain || !this.chunkMaterial) return;

    const t0 = performance.now();
    let updatedVerts = 0;
    let updatedChunks = 0;

    // Respect render-mesh budget on Low/Medium presets while preserving ALL simulation data in RAM
    const maxRender = this.field.config.maxRenderChunks;

    for (const data of this.field.getChunks()) {
      if (!data.hasDeformation) continue;

      let rc = this.chunkMap.get(data.key);
      if (!rc) {
        if (this.chunkMap.size >= maxRender) {
          this.evictFarthestRenderChunk(cameraPos);
        }
        rc = this.createRenderChunk(data);
        this.chunkMap.set(data.key, rc);
        data.dirty = false;
        rc.lastSyncedVersion = data.version;
        updatedChunks++;
        updatedVerts += rc.stride * rc.stride;
        continue;
      }

      if (data.dirty || rc.lastSyncedVersion !== data.version) {
        const r = data.dirtyRect;
        // Expand by 1 ring for seamless normal recomputation across edge of dirty patch
        const minIx = Math.max(0, r.minIx - 1);
        const maxIx = Math.min(data.cells, r.maxIx + 1);
        const minIz = Math.max(0, r.minIz - 1);
        const maxIz = Math.min(data.cells, r.maxIz + 1);

        updatedVerts += this.syncDirtyRegion(rc, data, minIx, maxIx, minIz, maxIz);
        updatedChunks++;
        data.dirty = false;
        rc.lastSyncedVersion = data.version;
      }
    }

    this.lastDirtyVertices = updatedVerts;
    this.lastUpdatedChunks = updatedChunks;
    this.lastUploadMs = performance.now() - t0;
  }

  private evictFarthestRenderChunk(cameraPos?: THREE.Vector3): void {
    let worstKey = -1;
    let worstScore = -1;
    for (const [key, rc] of this.chunkMap) {
      let score: number;
      if (cameraPos) {
        const cx = -DEFORM_WORLD_SIZE * 0.5 + (rc.cx + 0.5) * DEFORM_CHUNK_SIZE;
        const cz = -DEFORM_WORLD_SIZE * 0.5 + (rc.cz + 0.5) * DEFORM_CHUNK_SIZE;
        score = Math.hypot(cx - cameraPos.x, cz - cameraPos.z);
      } else {
        const data = this.field.getChunk(rc.cx, rc.cz);
        score = -(data?.lastTouchedTime ?? 0);
      }
      if (score > worstScore) {
        worstScore = score;
        worstKey = key;
      }
    }
    if (worstKey >= 0) {
      const rc = this.chunkMap.get(worstKey)!;
      this.group.remove(rc.mesh);
      rc.geometry.dispose();
      this.chunkMap.delete(worstKey);
      this.setChunkMask(rc.cx, rc.cz, false);
    }
  }

  private syncDirtyRegion(
    rc: RenderChunk,
    data: DeformChunkData,
    minIx: number,
    maxIx: number,
    minIz: number,
    maxIz: number,
  ): number {
    const stride = rc.stride;
    const cells = rc.cells;
    const cellSize = DEFORM_CHUNK_SIZE / cells;

    const posArr = rc.posAttr.array as Float32Array;
    const normArr = rc.normAttr.array as Float32Array;
    const colArr = rc.colAttr.array as Float32Array;
    const wetArr = rc.wetAttr.array as Float32Array;
    const baseH = rc.baseHeights;
    const baseC = rc.baseColors;
    const disp = data.heightOffset;
    const compArr = data.compaction;
    const surfArr = data.surfaceId;

    // 1. Update vertex heights, vertex colors & wet-rut sheen ONLY in dirty rectangle
    for (let iz = minIz; iz <= maxIz; iz++) {
      const rowOff = iz * stride;
      for (let ix = minIx; ix <= maxIx; ix++) {
        const idx = rowOff + ix;
        posArr[idx * 3 + 1] = baseH[idx] + disp[idx];

        const comp = compArr[idx];
        const sid = surfArr[idx];
        const br = baseC[idx * 3];
        const bg = baseC[idx * 3 + 1];
        const bb = baseC[idx * 3 + 2];

        if (comp > 0.01 && sid > 0) {
          const surfType = ID_TO_SURFACE[sid] ?? 'dirt';
          const prof = SURFACE_DEFORM_PROFILES[surfType];
          const targetCol =
            surfType === 'mud'
              ? _mudDark
              : surfType === 'grass'
                ? _grassPress
                : surfType === 'gravel'
                  ? _gravelPress
                  : _dirtDark;
          const blend = Math.min(0.85, comp * prof.darkenStrength * 1.45);
          colArr[idx * 3] = br + (targetCol.r - br) * blend;
          colArr[idx * 3 + 1] = bg + (targetCol.g - bg) * blend;
          colArr[idx * 3 + 2] = bb + (targetCol.b - bb) * blend;
          // Wet glistening mud ruts (amplified by active rain wetness!)
          wetArr[idx] = Math.min(1, comp * prof.wetSheen * (0.65 + 0.55 * this.wetness));
        } else {
          colArr[idx * 3] = br;
          colArr[idx * 3 + 1] = bg;
          colArr[idx * 3 + 2] = bb;
          wetArr[idx] = 0;
        }
      }
    }

    // 2. Smooth normals inside dirty rectangle (sampling cross-chunk heights at chunk seams!)
    const nMinIx = Math.max(0, minIx);
    const nMaxIx = Math.min(cells, maxIx);
    const nMinIz = Math.max(0, minIz);
    const nMaxIz = Math.min(cells, maxIz);
    const invTwoStep = 1 / (2 * cellSize);

    for (let iz = nMinIz; iz <= nMaxIz; iz++) {
      const wz = data.worldMinZ + iz * cellSize;
      const rowOff = iz * stride;
      for (let ix = nMinIx; ix <= nMaxIx; ix++) {
        const wx = data.worldMinX + ix * cellSize;
        const idx = rowOff + ix;

        let hL: number;
        let hR: number;
        let hD: number;
        let hU: number;

        if (ix > 0 && ix < cells && iz > 0 && iz < cells) {
          // Fast interior central difference (zero map lookups)
          hL = baseH[idx - 1] + disp[idx - 1];
          hR = baseH[idx + 1] + disp[idx + 1];
          hD = baseH[idx - stride] + disp[idx - stride];
          hU = baseH[idx + stride] + disp[idx + stride];
        } else {
          // Seamless cross-chunk border normal sampling
          hL = this.sampleTotalHeight(wx - cellSize, wz);
          hR = this.sampleTotalHeight(wx + cellSize, wz);
          hD = this.sampleTotalHeight(wx, wz - cellSize);
          hU = this.sampleTotalHeight(wx, wz + cellSize);
        }

        const nx = (hL - hR) * invTwoStep;
        const nz = (hD - hU) * invTwoStep;
        const ny = 1.0;
        const inv = 1 / Math.hypot(nx, ny, nz);

        normArr[idx * 3] = nx * inv;
        normArr[idx * 3 + 1] = ny * inv;
        normArr[idx * 3 + 2] = nz * inv;
      }
    }

    // 3. Partial GPU buffer upload across affected vertex row span (modern Three.js addUpdateRange API)
    const startVert = minIz * stride + minIx;
    const endVert = maxIz * stride + maxIx;
    const vertSpan = endVert - startVert + 1;

    rc.posAttr.clearUpdateRanges();
    rc.posAttr.addUpdateRange(startVert * 3, vertSpan * 3);
    rc.posAttr.needsUpdate = true;

    rc.normAttr.clearUpdateRanges();
    rc.normAttr.addUpdateRange(startVert * 3, vertSpan * 3);
    rc.normAttr.needsUpdate = true;

    rc.colAttr.clearUpdateRanges();
    rc.colAttr.addUpdateRange(startVert * 3, vertSpan * 3);
    rc.colAttr.needsUpdate = true;

    rc.wetAttr.clearUpdateRanges();
    rc.wetAttr.addUpdateRange(startVert, vertSpan);
    rc.wetAttr.needsUpdate = true;

    return (maxIz - minIz + 1) * (maxIx - minIx + 1);
  }

  private sampleTotalHeight(wx: number, wz: number): number {
    return this.sampleBaseTerrain(wx, wz, _tmpCol) + this.field.getHeightOffsetAt(wx, wz);
  }

  /**
   * Rebuilds active render meshes if deformation quality tier changed while playing.
   */
  rebuildForQualityChange(): void {
    // Discard old GPU chunk meshes; new active chunks will rebuild lazily on next sync
    for (const rc of this.chunkMap.values()) {
      this.group.remove(rc.mesh);
      rc.geometry.dispose();
    }
    this.chunkMap.clear();
    this.maskData.fill(0);
    this.maskTexture.needsUpdate = true;
  }

  clear(): void {
    for (const rc of this.chunkMap.values()) {
      this.group.remove(rc.mesh);
      rc.geometry.dispose();
    }
    this.chunkMap.clear();
    this.maskData.fill(0);
    this.maskTexture.needsUpdate = true;
    if (this.chunkMaterial) {
      this.chunkMaterial.dispose();
      this.chunkMaterial = null;
    }
    this.baseTerrain = null;
    this.field.onChunkActivated = undefined;
  }

  dispose(): void {
    this.clear();
    this.maskTexture.dispose();
  }
}
