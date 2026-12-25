import * as THREE from 'three';
import type { RecoveryAnchor } from '../vehicles/RecoveryAnchors';
import type { RecoveryBoard } from '../vehicles/RecoveryBoards';
import type { WinchSystem } from '../vehicles/WinchSystem';

const CABLE_SEGMENTS = 16;
const MAX_MARKERS = 10;

const _colSteel = new THREE.Color(0x94a3b8);
const _colAmber = new THREE.Color(0xf59e0b);
const _colDanger = new THREE.Color(0xef4444);
const _colTmp = new THREE.Color();

/**
 * Lightweight reusable visual layer for winch cables, anchor selection markers,
 * and deployed off-road recovery boards.
 * Strictly zero per-frame geometry or buffer allocations.
 * Can be hidden on low quality without affecting physics simulation.
 */
export class WinchVisuals {
  public readonly group = new THREE.Group();

  private readonly cableGeo: THREE.BufferGeometry;
  private readonly cableMat: THREE.LineBasicMaterial;
  private readonly cablePositions: Float32Array;
  private readonly cableLine: THREE.Line;

  private readonly targetRing: THREE.Mesh;
  private readonly targetRingMat: THREE.MeshBasicMaterial;
  private readonly anchorRingPool: THREE.Mesh[] = [];
  private readonly anchorRingGeo: THREE.RingGeometry;
  private readonly anchorRingMat: THREE.MeshBasicMaterial;
  private readonly anchorRingInvalidMat: THREE.MeshBasicMaterial;

  private readonly boardMeshes: THREE.Group[] = [];
  private readonly boardBodyGeo: THREE.BoxGeometry;
  private readonly boardBodyMat: THREE.MeshStandardMaterial;
  private readonly boardRibGeo: THREE.BoxGeometry;
  private readonly boardRibMat: THREE.MeshStandardMaterial;

  private enabled = true;

  constructor() {
    this.group.name = 'winchVisuals';

    // Catenary cable line (preallocated vertex buffer)
    this.cablePositions = new Float32Array((CABLE_SEGMENTS + 1) * 3);
    this.cableGeo = new THREE.BufferGeometry();
    this.cableGeo.setAttribute('position', new THREE.BufferAttribute(this.cablePositions, 3));
    this.cableMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, linewidth: 2 });
    this.cableLine = new THREE.Line(this.cableGeo, this.cableMat);
    this.cableLine.frustumCulled = false;
    this.cableLine.visible = false;
    this.group.add(this.cableLine);

    // Selected target anchor ring
    this.anchorRingGeo = new THREE.RingGeometry(0.52, 0.72, 24);
    this.anchorRingGeo.rotateX(-Math.PI / 2);
    this.targetRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.targetRing = new THREE.Mesh(this.anchorRingGeo, this.targetRingMat);
    this.targetRing.visible = false;
    this.group.add(this.targetRing);

    // Nearby valid & invalid/out-of-range anchor rings
    this.anchorRingMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.anchorRingInvalidMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    for (let i = 0; i < MAX_MARKERS; i++) {
      const m = new THREE.Mesh(this.anchorRingGeo, this.anchorRingMat);
      m.visible = false;
      this.anchorRingPool.push(m);
      this.group.add(m);
    }

    // Pool of 2 orange ribbed recovery boards
    this.boardBodyGeo = new THREE.BoxGeometry(0.54, 0.06, 1.42);
    this.boardBodyMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.65,
      metalness: 0.08,
    });
    this.boardRibGeo = new THREE.BoxGeometry(0.46, 0.025, 0.075);
    this.boardRibMat = new THREE.MeshStandardMaterial({
      color: 0x1e2024,
      roughness: 0.85,
      metalness: 0.12,
    });

    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(this.boardBodyGeo, this.boardBodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);
      for (let r = -3; r <= 3; r++) {
        const rib = new THREE.Mesh(this.boardRibGeo, this.boardRibMat);
        rib.position.set(0, 0.036, r * 0.18);
        g.add(rib);
      }
      g.visible = false;
      this.boardMeshes.push(g);
      this.group.add(g);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  update(
    winch: WinchSystem,
    boards: readonly RecoveryBoard[],
    winchMode: boolean,
    selectedTarget: RecoveryAnchor | null,
    selectedValid: boolean,
    nearbyAnchors: readonly RecoveryAnchor[],
    elapsedSec: number,
  ): void {
    if (!this.enabled) return;

    // 1. Update deployed recovery boards (visible even when exiting winch mode)
    for (let i = 0; i < this.boardMeshes.length; i++) {
      const mesh = this.boardMeshes[i];
      const board = boards[i];
      if (board && board.deployed) {
        mesh.visible = true;
        mesh.position.set(board.x, board.y + 0.03, board.z);
        mesh.rotation.set(0, board.yaw, 0);
      } else {
        mesh.visible = false;
      }
    }

    // 2. Update catenary winch cable
    if (winch.attached && winch.anchor) {
      this.cableLine.visible = true;
      const ax = winch.attachWorldX;
      const ay = winch.attachWorldY;
      const az = winch.attachWorldZ;
      const bx = winch.anchor.x;
      const by = winch.anchor.y;
      const bz = winch.anchor.z;

      const dist = Math.max(0.01, Math.hypot(bx - ax, by - ay, bz - az));
      const slack = Math.max(0, winch.cableLength - dist);
      const tensionFrac = Math.max(0, Math.min(1, winch.tensionN / Math.max(1, winch.config.cableBreakStrengthN)));
      const sag = slack > 0.02
        ? Math.min(1.65, Math.sqrt(slack) * 0.55)
        : (1 - tensionFrac) * Math.min(0.28, dist * 0.012);

      const arr = this.cablePositions;
      for (let i = 0; i <= CABLE_SEGMENTS; i++) {
        const t = i / CABLE_SEGMENTS;
        const idx = i * 3;
        arr[idx] = ax + (bx - ax) * t;
        arr[idx + 1] = ay + (by - ay) * t - 4 * sag * t * (1 - t);
        arr[idx + 2] = az + (bz - az) * t;
      }
      (this.cableGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

      if (tensionFrac < 0.65) {
        _colTmp.copy(_colSteel).lerp(_colAmber, tensionFrac / 0.65);
      } else {
        _colTmp.copy(_colAmber).lerp(_colDanger, (tensionFrac - 0.65) / 0.35);
      }
      this.cableMat.color.copy(_colTmp);
    } else {
      this.cableLine.visible = false;
    }

    // 3. Update anchor markers only while aiming in winch mode
    if (winchMode && selectedTarget) {
      const pulse = 1 + Math.sin(elapsedSec * 6.0) * 0.08;
      this.targetRing.visible = true;
      this.targetRing.position.set(selectedTarget.x, selectedTarget.y + 0.14, selectedTarget.z);
      this.targetRing.scale.setScalar(pulse);
      this.targetRingMat.color.setHex(selectedValid ? 0xf59e0b : 0xef4444);
    } else {
      this.targetRing.visible = false;
    }

    let used = 0;
    if (winchMode && !winch.attached) {
      for (let i = 0; i < nearbyAnchors.length && used < MAX_MARKERS; i++) {
        const a = nearbyAnchors[i];
        if (selectedTarget && a.id === selectedTarget.id) continue;
        const ring = this.anchorRingPool[used++];
        const dist = Math.hypot(a.x - winch.attachWorldX, a.y - winch.attachWorldY, a.z - winch.attachWorldZ);
        const inRange = !a.broken && a.available && dist <= winch.config.cableMaxLength && dist >= 1.2;
        ring.visible = true;
        ring.material = inRange ? this.anchorRingMat : this.anchorRingInvalidMat;
        ring.position.set(a.x, a.y + 0.1, a.z);
      }
    }
    for (let i = used; i < this.anchorRingPool.length; i++) {
      this.anchorRingPool[i].visible = false;
    }
  }

  hideAll(): void {
    this.cableLine.visible = false;
    this.targetRing.visible = false;
    for (let i = 0; i < this.anchorRingPool.length; i++) {
      this.anchorRingPool[i].visible = false;
    }
    for (let i = 0; i < this.boardMeshes.length; i++) {
      this.boardMeshes[i].visible = false;
    }
  }

  dispose(): void {
    this.cableGeo.dispose();
    this.cableMat.dispose();
    this.anchorRingGeo.dispose();
    this.targetRingMat.dispose();
    this.anchorRingMat.dispose();
    this.anchorRingInvalidMat.dispose();
    this.boardBodyGeo.dispose();
    this.boardBodyMat.dispose();
    this.boardRibGeo.dispose();
    this.boardRibMat.dispose();
  }
}
