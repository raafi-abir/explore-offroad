import * as THREE from 'three';
import type { TerrainGenerator } from './TerrainGenerator';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { createStaticAnchor, type RecoveryAnchorRegistry } from '../vehicles/RecoveryAnchors';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Upgraded multi-species instanced vegetation & natural landform manager.
 * Green Wilderness: conifers + broad-leaf oaks/birches + grass tufts + ferns + shrubs + mossy boulders + fallen logs + puddles.
 * Mountain Expedition: sparse alpine pines + cliff spires + scree boulders + switchback stone cairns.
 */
export class VegetationManager {
  public readonly group = new THREE.Group();
  private puddleMeshes: THREE.Mesh[] = [];

  constructor() {
    this.group.name = 'vegetationGroup';
  }

  populate(
    generator: TerrainGenerator,
    physics: PhysicsWorld,
    densityScale: number,
    anchorRegistry?: RecoveryAnchorRegistry,
  ): void {
    this.clear();
    const isWilderness = generator.environmentId === 'wilderness';
    const rand = seededRand(isWilderness ? 2026 : 7781);
    const half = generator.worldSize * 0.5 - 12;

    const pineCount = Math.floor((isWilderness ? 360 : 160) * densityScale);
    const broadCount = Math.floor((isWilderness ? 120 : 0) * densityScale);
    const grassCount = Math.floor((isWilderness ? 460 : 130) * densityScale);
    const rockCount = Math.floor((isWilderness ? 125 : 220) * densityScale);
    const bushCount = Math.floor((isWilderness ? 220 : 90) * densityScale);

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();

    // --- 1. Multi-tier Conifer Pine Trees ---
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 3.3, 6);
    trunkGeo.translate(0, 1.65, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3928, roughness: 0.96 });

    const tier1Geo = new THREE.ConeGeometry(2.2, 3.9, 7);
    tier1Geo.translate(0, 4.1, 0);
    const tier2Geo = new THREE.ConeGeometry(1.7, 3.4, 7);
    tier2Geo.translate(0, 6.2, 0);
    const tier3Geo = new THREE.ConeGeometry(1.12, 2.75, 7);
    tier3Geo.translate(0, 8.15, 0);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0 });

    const pineMatrices: THREE.Matrix4[] = [];
    const pineColors: THREE.Color[] = [];
    let attempts = 0;
    while (pineMatrices.length < pineCount && attempts < pineCount * 6) {
      attempts++;
      const x = (rand() * 2 - 1) * half;
      const z = (rand() * 2 - 1) * half;
      const sample = generator.sampleAt(x, z);
      if (sample.trailFactor > 0.14 || sample.riverFactor > 0.25) continue;
      if (sample.height < generator.waterLevel + 0.5) continue;
      if (!isWilderness && sample.height > 31) continue;
      if (isWilderness && Math.hypot(x, z - 26) < 16) continue;
      if (!isWilderness && Math.hypot(x, z - 118) < 18) continue;

      const s = 0.72 + rand() * 0.72;
      dummy.position.set(x, sample.height - 0.18, z);
      dummy.rotation.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
      dummy.scale.set(s, s * (0.86 + rand() * 0.34), s);
      dummy.updateMatrix();
      pineMatrices.push(dummy.matrix.clone());

      tint.setHSL(0.26 + (rand() - 0.5) * 0.05, 0.22 + rand() * 0.15, 0.2 + rand() * 0.09);
      pineColors.push(tint.clone());

      if (pineMatrices.length % 3 === 0 && Math.hypot(x, z) < 145) {
        physics.addStaticCylinder(x, sample.height + 1.5, z, 1.8, 0.36 * s, 0, 0, 0, 1, 'wood');
      }
      if (anchorRegistry && s >= 1.05 && pineMatrices.length % 4 === 0 && Math.hypot(x, z) < 155) {
        anchorRegistry.addAnchor(
          createStaticAnchor(`tree_${pineMatrices.length}`, 'tree', x, sample.height + 0.95, z, s),
        );
      }
    }

    if (pineMatrices.length > 0) {
      const n = pineMatrices.length;
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
      const t1 = new THREE.InstancedMesh(tier1Geo, pineMat, n);
      const t2 = new THREE.InstancedMesh(tier2Geo, pineMat, n);
      const t3 = new THREE.InstancedMesh(tier3Geo, pineMat, n);
      trunks.castShadow = true;
      t1.castShadow = true;
      t1.receiveShadow = true;
      t2.castShadow = true;
      for (let i = 0; i < n; i++) {
        trunks.setMatrixAt(i, pineMatrices[i]);
        t1.setMatrixAt(i, pineMatrices[i]);
        t2.setMatrixAt(i, pineMatrices[i]);
        t3.setMatrixAt(i, pineMatrices[i]);
        t1.setColorAt(i, pineColors[i]);
        t2.setColorAt(i, pineColors[i]);
        t3.setColorAt(i, pineColors[i]);
      }
      trunks.computeBoundingSphere();
      t1.computeBoundingSphere();
      t2.computeBoundingSphere();
      t3.computeBoundingSphere();
      this.group.add(trunks, t1, t2, t3);
    }

    // --- 2. Broad-leaf Oak / Birch Trees (Wilderness diversity) ---
    if (broadCount > 0) {
      const bTrunkGeo = new THREE.CylinderGeometry(0.2, 0.38, 3.8, 7);
      bTrunkGeo.translate(0, 1.9, 0);
      const bCrownGeo = new THREE.IcosahedronGeometry(2.15, 1);
      bCrownGeo.scale(1.18, 0.88, 1.1);
      bCrownGeo.translate(0, 4.9, 0);
      const bCrownSubGeo = new THREE.IcosahedronGeometry(1.5, 1);
      bCrownSubGeo.translate(1.15, 4.2, 0.6);
      const bMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94 });

      const bMats: THREE.Matrix4[] = [];
      const bCols: THREE.Color[] = [];
      attempts = 0;
      while (bMats.length < broadCount && attempts < broadCount * 6) {
        attempts++;
        const x = (rand() * 2 - 1) * half;
        const z = (rand() * 2 - 1) * half;
        const sample = generator.sampleAt(x, z);
        if (sample.trailFactor > 0.16 || sample.riverFactor > 0.25) continue;
        if (sample.height < generator.waterLevel + 0.6 || Math.hypot(x, z - 26) < 15) continue;

        const s = 0.78 + rand() * 0.56;
        dummy.position.set(x, sample.height - 0.15, z);
        dummy.rotation.set((rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
        dummy.scale.set(s, s * (0.9 + rand() * 0.25), s);
        dummy.updateMatrix();
        bMats.push(dummy.matrix.clone());

        // Mix warm late-summer olive, moss green & subtle golden autumn foliage
        const autumnRoll = rand();
        if (autumnRoll > 0.82) {
          tint.setHSL(0.09 + rand() * 0.04, 0.52, 0.36);
        } else {
          tint.setHSL(0.21 + (rand() - 0.5) * 0.06, 0.32 + rand() * 0.12, 0.27 + rand() * 0.08);
        }
        bCols.push(tint.clone());
      }

      if (bMats.length > 0) {
        const n = bMats.length;
        const bt = new THREE.InstancedMesh(bTrunkGeo, trunkMat, n);
        const bc1 = new THREE.InstancedMesh(bCrownGeo, bMat, n);
        const bc2 = new THREE.InstancedMesh(bCrownSubGeo, bMat, n);
        bt.castShadow = true;
        bc1.castShadow = true;
        bc1.receiveShadow = true;
        for (let i = 0; i < n; i++) {
          bt.setMatrixAt(i, bMats[i]);
          bc1.setMatrixAt(i, bMats[i]);
          bc2.setMatrixAt(i, bMats[i]);
          bc1.setColorAt(i, bCols[i]);
          bc2.setColorAt(i, bCols[i]);
        }
        bt.computeBoundingSphere();
        bc1.computeBoundingSphere();
        bc2.computeBoundingSphere();
        this.group.add(bt, bc1, bc2);
      }
    }

    // --- 3. Instanced Ground Grass / Fern Tufts ---
    const tuftGeo = new THREE.ConeGeometry(0.32, 0.68, 4);
    tuftGeo.translate(0, 0.32, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96 });
    const gMats: THREE.Matrix4[] = [];
    const gCols: THREE.Color[] = [];
    attempts = 0;
    while (gMats.length < grassCount && attempts < grassCount * 4) {
      attempts++;
      const x = (rand() * 2 - 1) * (half - 16);
      const z = (rand() * 2 - 1) * (half - 16);
      const sample = generator.sampleAt(x, z);
      if (sample.trailFactor > 0.38 || sample.height < generator.waterLevel + 0.15) continue;
      if (!isWilderness && sample.height > 25) continue;

      const s = 0.7 + rand() * 0.95;
      dummy.position.set(x, sample.height - 0.05, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
      dummy.scale.set(s * 1.15, s, s * 1.15);
      dummy.updateMatrix();
      gMats.push(dummy.matrix.clone());

      tint.setHSL(0.22 + (rand() - 0.5) * 0.07, 0.3, 0.28 + rand() * 0.1);
      gCols.push(tint.clone());
    }
    if (gMats.length > 0) {
      const grass = new THREE.InstancedMesh(tuftGeo, tuftMat, gMats.length);
      for (let i = 0; i < gMats.length; i++) {
        grass.setMatrixAt(i, gMats[i]);
        grass.setColorAt(i, gCols[i]);
      }
      grass.computeBoundingSphere();
      this.group.add(grass);
    }

    // --- 4. Instanced Boulders & Alpine Cliff Spires ---
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0.05 });
    const rockMatrices: THREE.Matrix4[] = [];
    const rockColors: THREE.Color[] = [];
    attempts = 0;
    while (rockMatrices.length < rockCount && attempts < rockCount * 6) {
      attempts++;
      const x = (rand() * 2 - 1) * (half - 6);
      const z = (rand() * 2 - 1) * (half - 6);
      const sample = generator.sampleAt(x, z);
      if (sample.trailFactor > 0.42) continue;
      if (isWilderness && Math.hypot(x, z - 26) < 15) continue;
      if (!isWilderness && Math.hypot(x, z - 118) < 15) continue;

      const s = isWilderness ? 0.55 + rand() * 1.45 : 0.75 + rand() * 2.2;
      dummy.position.set(x, sample.height + s * 0.24, z);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      dummy.scale.set(
        s * (0.85 + rand() * 0.42),
        s * (isWilderness ? 0.55 + rand() * 0.35 : 0.7 + rand() * 0.75),
        s * (0.85 + rand() * 0.42),
      );
      dummy.updateMatrix();
      rockMatrices.push(dummy.matrix.clone());

      const v = isWilderness ? 0.34 + rand() * 0.16 : 0.38 + rand() * 0.18;
      tint.setRGB(v + 0.02, v + 0.01, v);
      rockColors.push(tint.clone());

      if (s > 0.9 && Math.hypot(x, z) < 150) {
        physics.addStaticSphere(x, sample.height + s * 0.2, z, s * 0.72, 'rock');
      }
      if (anchorRegistry && s >= 1.15 && Math.hypot(x, z) < 155) {
        anchorRegistry.addAnchor(
          createStaticAnchor(`rock_${rockMatrices.length}`, 'rock', x, sample.height + s * 0.42, z, s),
        );
      }
    }
    if (rockMatrices.length > 0) {
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
      rocks.castShadow = true;
      rocks.receiveShadow = true;
      for (let i = 0; i < rockMatrices.length; i++) {
        rocks.setMatrixAt(i, rockMatrices[i]);
        rocks.setColorAt(i, rockColors[i]);
      }
      rocks.computeBoundingSphere();
      this.group.add(rocks);
    }

    // --- 5. Trailside Shrubs ---
    const bushGeo = new THREE.IcosahedronGeometry(0.85, 0);
    bushGeo.scale(1.2, 0.7, 1.15);
    bushGeo.translate(0, 0.35, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const bushMatrices: THREE.Matrix4[] = [];
    const bushColors: THREE.Color[] = [];
    attempts = 0;
    while (bushMatrices.length < bushCount && attempts < bushCount * 5) {
      attempts++;
      const x = (rand() * 2 - 1) * (half - 10);
      const z = (rand() * 2 - 1) * (half - 10);
      const sample = generator.sampleAt(x, z);
      if (sample.trailFactor > 0.32 || sample.height < generator.waterLevel + 0.25) continue;
      if (isWilderness && Math.hypot(x, z - 26) < 12) continue;

      const s = 0.65 + rand() * 0.75;
      dummy.position.set(x, sample.height - 0.1, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      bushMatrices.push(dummy.matrix.clone());

      tint.setHSL(0.24 + (rand() - 0.5) * 0.06, 0.28 + rand() * 0.1, 0.25 + rand() * 0.08);
      bushColors.push(tint.clone());
    }
    if (bushMatrices.length > 0) {
      const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushMatrices.length);
      bushes.receiveShadow = true;
      for (let i = 0; i < bushMatrices.length; i++) {
        bushes.setMatrixAt(i, bushMatrices[i]);
        bushes.setColorAt(i, bushColors[i]);
      }
      bushes.computeBoundingSphere();
      this.group.add(bushes);
    }

    // --- 6. Fallen Logs, Mud Puddles (Wilderness) OR Switchback Stone Cairns (Mountain) ---
    if (isWilderness) {
      const logMat = new THREE.MeshStandardMaterial({ color: 0x4f3b28, roughness: 0.96 });
      const logSpots: Array<[number, number, number]> = [
        [-14, 14, 0.4],
        [24, -18, -0.6],
        [-38, -56, 1.1],
        [46, 18, 0.2],
      ];
      for (const [lx, lz, rot] of logSpots) {
        const ly = generator.getHeightAt(lx, lz);
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 5.2, 8), logMat);
        log.position.set(lx, ly + 0.18, lz);
        log.rotation.set(0, rot, Math.PI / 2);
        log.castShadow = true;
        log.receiveShadow = true;
        this.group.add(log);
        const q = new THREE.Quaternion().setFromEuler(log.rotation);
        physics.addStaticCylinder(lx, ly + 0.18, lz, 2.5, 0.3, q.x, q.y, q.z, q.w, 'wood');
      }

      // Glossy mud puddles resting in muddy hollows (brighter/more visible in rain)
      const puddleMat = new THREE.MeshPhysicalMaterial({
        color: 0x3b2f24,
        roughness: 0.14,
        metalness: 0.18,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const puddleSpots: Array<[number, number, number]> = [
        [-68, -8, 6.2],
        [-56, -24, 5.0],
        [52, -12, 4.6],
        [-28, 12, 3.8],
      ];
      for (const [px, pz, pr] of puddleSpots) {
        const py = generator.getHeightAt(px, pz);
        const puddle = new THREE.Mesh(new THREE.CircleGeometry(pr, 24), puddleMat);
        puddle.rotation.x = -Math.PI / 2;
        puddle.position.set(px, py + 0.08, pz);
        this.puddleMeshes.push(puddle);
        this.group.add(puddle);
      }
    } else {
      // Stacked stone cairns guiding drivers up the alpine switchbacks
      const cairnMat = new THREE.MeshStandardMaterial({ color: 0x7c7974, roughness: 0.9 });
      const cairnSpots: Array<[number, number]> = [
        [28, 88],
        [36, 48],
        [-38, 6],
        [18, -38],
        [-22, -82],
      ];
      for (const [cx, cz] of cairnSpots) {
        const cy = generator.getHeightAt(cx, cz);
        for (let k = 0; k < 4; k++) {
          const r = 0.42 - k * 0.07;
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), cairnMat);
          stone.position.set(cx, cy + 0.25 + k * 0.32, cz);
          stone.scale.set(1.2, 0.58, 1.15);
          stone.castShadow = true;
          this.group.add(stone);
        }
      }
    }
  }

  setWetness(wetness: number): void {
    for (const p of this.puddleMeshes) {
      const m = p.material as THREE.MeshPhysicalMaterial;
      m.opacity = 0.42 + wetness * 0.48;
      p.scale.setScalar(0.85 + wetness * 0.35);
    }
  }

  clear(): void {
    this.puddleMeshes = [];
    const children = [...this.group.children];
    for (const c of children) {
      if ((c as THREE.Mesh).isMesh) {
        const m = c as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => mat.dispose());
      }
      this.group.remove(c);
    }
  }
}
