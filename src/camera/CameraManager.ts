import * as THREE from 'three';
import { ChaseCamera } from './ChaseCamera';
import { CockpitCamera } from './CockpitCamera';
import type { CameraMode } from '../config/GameConfig';

const CAMERA_MODES: CameraMode[] = ['chase', 'close', 'cockpit', 'free'];
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();

/**
 * Coordinates Title showcase orbit, Garage turntable camera, Chase, Close,
 * Cockpit, and Free exploration cameras with decaying impact shake.
 */
export class CameraManager {
  public readonly camera: THREE.PerspectiveCamera;
  private chase = new ChaseCamera();
  private cockpit = new CockpitCamera();
  private mode: CameraMode = 'chase';
  private shakeIntensity = 0;
  private titleAngle = 0.55;
  private garageAngle = 0.68;
  private garageDist = 7.4;
  private freeYaw = 0;
  private freePitch = -0.25;
  private freePos = new THREE.Vector3(0, 14, 42);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.2, 760);
  }

  getMode(): CameraMode {
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.camera.up.set(0, 1, 0);
    if (mode === 'free') {
      this.freePos.copy(this.camera.position);
    }
  }

  cycleMode(): CameraMode {
    const idx = CAMERA_MODES.indexOf(this.mode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    this.setMode(next);
    return next;
  }

  reset(): void {
    this.chase.reset();
    this.cockpit.reset();
    this.camera.up.set(0, 1, 0);
  }

  addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.0, this.shakeIntensity + amount);
  }

  orbitGarage(dx: number, wheel: number): void {
    this.garageAngle -= dx * 0.008;
    this.garageDist = Math.max(4.6, Math.min(11.5, this.garageDist + wheel));
  }

  setAspect(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  updateTitleShowcase(dt: number, targetPos: THREE.Vector3, getTerrainHeight: (x: number, z: number) => number): void {
    this.titleAngle += dt * 0.14;
    const radius = 9.4;
    const cx = targetPos.x + Math.sin(this.titleAngle) * radius;
    const cz = targetPos.z + Math.cos(this.titleAngle) * radius;
    const groundY = getTerrainHeight(cx, cz);
    this.camera.position.set(cx, Math.max(targetPos.y + 3.2, groundY + 2.4), cz);
    // Offset look target slightly left so right-aligned vehicle leaves calm negative space on left for title lockup
    this.camera.lookAt(targetPos.x - 1.2, targetPos.y + 0.9, targetPos.z);
    this.camera.up.set(0, 1, 0);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
  }

  updateGarage(dt: number, targetPos: THREE.Vector3, dragging: boolean): void {
    if (!dragging) {
      this.garageAngle += dt * 0.16;
    }
    const cx = targetPos.x + Math.sin(this.garageAngle) * this.garageDist;
    const cz = targetPos.z + Math.cos(this.garageAngle) * this.garageDist;
    this.camera.position.set(cx, targetPos.y + 2.25, cz);
    this.camera.lookAt(targetPos.x, targetPos.y + 0.85, targetPos.z);
    this.camera.up.set(0, 1, 0);
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
  }

  updateDriving(
    dt: number,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    speedMs: number,
    cockpitOffset: { x: number; y: number; z: number },
    wheelBaseLen: number,
    getTerrainHeight: (x: number, z: number) => number,
    drag: { dx: number; dy: number; dragging: boolean },
    shakeScale: number,
    freeMove?: { forward: number; right: number; up: number },
  ): void {
    _pos.copy(vehiclePos);
    _quat.copy(vehicleQuat);

    if (this.mode === 'chase') {
      this.camera.up.set(0, 1, 0);
      if (drag.dragging) this.chase.addOrbit(drag.dx, drag.dy);
      const dist = 6.8 + wheelBaseLen * 0.42;
      this.chase.update(this.camera, _pos, _quat, speedMs, dist, 2.35, dt, getTerrainHeight, drag.dragging);
    } else if (this.mode === 'close') {
      this.camera.up.set(0, 1, 0);
      if (drag.dragging) this.chase.addOrbit(drag.dx, drag.dy);
      const dist = 4.9 + wheelBaseLen * 0.25;
      this.chase.update(this.camera, _pos, _quat, speedMs, dist, 1.55, dt, getTerrainHeight, drag.dragging);
    } else if (this.mode === 'cockpit') {
      if (drag.dragging) this.cockpit.addLook(drag.dx);
      this.cockpit.update(this.camera, _pos, _quat, cockpitOffset, dt);
    } else {
      // True independent Free Camera with mouse look + WASD/Q/E flying
      this.camera.up.set(0, 1, 0);
      if (drag.dragging) {
        this.freeYaw -= drag.dx * 0.0055;
        this.freePitch = Math.max(-1.1, Math.min(0.65, this.freePitch - drag.dy * 0.0045));
      }
      if (freeMove) {
        const moveSpeed = 24 * dt;
        const fwdX = -Math.sin(this.freeYaw);
        const fwdZ = -Math.cos(this.freeYaw);
        const rightX = Math.cos(this.freeYaw);
        const rightZ = -Math.sin(this.freeYaw);
        this.freePos.x += (fwdX * freeMove.forward + rightX * freeMove.right) * moveSpeed;
        this.freePos.z += (fwdZ * freeMove.forward + rightZ * freeMove.right) * moveSpeed;
        this.freePos.y += freeMove.up * moveSpeed;
      }
      const minGround = getTerrainHeight(this.freePos.x, this.freePos.z) + 1.4;
      if (this.freePos.y < minGround) this.freePos.y = minGround;

      this.camera.position.lerp(this.freePos, 1 - Math.exp(-12 * dt));
      const lookX = this.camera.position.x - Math.sin(this.freeYaw) * Math.cos(this.freePitch) * 10;
      const lookY = this.camera.position.y + Math.sin(this.freePitch) * 10;
      const lookZ = this.camera.position.z - Math.cos(this.freeYaw) * Math.cos(this.freePitch) * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
    }

    // Apply decaying impact camera shake
    if (this.shakeIntensity > 0.005 && this.mode !== 'free') {
      const mag = this.shakeIntensity * 0.22 * shakeScale;
      this.camera.position.x += (Math.random() - 0.5) * mag;
      this.camera.position.y += (Math.random() - 0.5) * mag;
      this.shakeIntensity *= Math.exp(-9.5 * dt);
    } else if (this.shakeIntensity <= 0.005) {
      this.shakeIntensity = 0;
    }
  }
}
