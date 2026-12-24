import * as THREE from 'three';

export interface CheckpointPoint {
  x: number;
  z: number;
  radius?: number;
  label?: string;
}

/**
 * Renders grounded amber trailhead checkpoint gates and handles proximity detection.
 */
export class CheckpointManager {
  public readonly group = new THREE.Group();
  private gates: THREE.Group[] = [];
  private activeIndex = 0;
  private points: CheckpointPoint[] = [];
  private beamMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'checkpointGroup';
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
  }

  setCheckpoints(points: CheckpointPoint[], getTerrainHeight: (x: number, z: number) => number): void {
    this.clear();
    this.points = points;
    this.activeIndex = 0;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const y = getTerrainHeight(p.x, p.z);
      const r = p.radius ?? 5.5;
      const gate = new THREE.Group();
      gate.position.set(p.x, y, p.z);

      // Ground perimeter ring
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.32, r, 32), this.ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.28;
      gate.add(ring);

      // Tall translucent beacon column visible over hills and trees
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.65, r * 0.65, 22, 16, 1, true), this.beamMat);
      beam.position.y = 11;
      gate.add(beam);

      // Left & right trail flags
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.7 });
      const flagMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.6 });
      for (const s of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4.2, 6), poleMat);
        pole.position.set(s * r, 2.1, 0);
        gate.add(pole);
        const flag = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.6, 0.08), flagMat);
        flag.position.set(s * (r - 0.55), 3.7, 0);
        gate.add(flag);
      }

      gate.visible = i === 0;
      this.gates.push(gate);
      this.group.add(gate);
    }
  }

  getActivePoint(): CheckpointPoint | null {
    return this.points[this.activeIndex] ?? null;
  }

  getActiveIndex(): number {
    return this.activeIndex;
  }

  getTotal(): number {
    return this.points.length;
  }

  checkVehicle(pos: THREE.Vector3, elapsedSec: number): { reached: boolean; completed: boolean; distance: number } {
    const active = this.points[this.activeIndex];
    if (!active) return { reached: false, completed: false, distance: 0 };

    // Subtle gentle breathing height on beacon ring
    const gate = this.gates[this.activeIndex];
    if (gate) {
      gate.rotation.y = elapsedSec * 0.35;
    }

    const dist = Math.hypot(pos.x - active.x, pos.z - active.z);
    const radius = active.radius ?? 5.5;
    if (dist <= radius) {
      if (gate) gate.visible = false;
      this.activeIndex++;
      if (this.activeIndex >= this.points.length) {
        return { reached: true, completed: true, distance: 0 };
      }
      const nextGate = this.gates[this.activeIndex];
      if (nextGate) nextGate.visible = true;
      const nextPt = this.points[this.activeIndex];
      return {
        reached: true,
        completed: false,
        distance: Math.hypot(pos.x - nextPt.x, pos.z - nextPt.z),
      };
    }
    return { reached: false, completed: false, distance: dist };
  }

  clear(): void {
    for (const g of this.gates) {
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.geometry.dispose();
          if (m.material !== this.beamMat && m.material !== this.ringMat) {
            (m.material as THREE.Material).dispose();
          }
        }
      });
      this.group.remove(g);
    }
    this.gates = [];
    this.points = [];
    this.activeIndex = 0;
  }

  dispose(): void {
    this.clear();
    this.beamMat.dispose();
    this.ringMat.dispose();
  }
}
