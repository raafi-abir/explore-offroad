import * as THREE from 'three';

const _fwd = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _currentTarget = new THREE.Vector3();
const _offset = new THREE.Vector3();

/**
 * Smooth spring-damped third-person chase camera with terrain clearance,
 * speed-sensitive FOV, mouse orbit drag, and subtle impact shake.
 */
export class ChaseCamera {
  private yawOffset = 0;
  private pitchOffset = 0.28;
  private initialized = false;
  private currentPos = new THREE.Vector3();
  private currentTarget = new THREE.Vector3();

  reset(): void {
    this.yawOffset = 0;
    this.pitchOffset = 0.28;
    this.initialized = false;
  }

  addOrbit(dx: number, dy: number): void {
    this.yawOffset -= dx * 0.0055;
    this.pitchOffset = Math.max(0.08, Math.min(0.88, this.pitchOffset + dy * 0.004));
  }

  update(
    camera: THREE.PerspectiveCamera,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    speedMs: number,
    distance: number,
    height: number,
    dt: number,
    getTerrainHeight: (x: number, z: number) => number,
    dragging: boolean,
  ): void {
    // Slowly recenter manual orbit when driving forward and not actively dragging
    if (!dragging && Math.abs(speedMs) > 2.0) {
      this.yawOffset *= Math.exp(-2.2 * dt);
    }

    _fwd.set(0, 0, -1).applyQuaternion(vehicleQuat);
    const vehicleYaw = Math.atan2(_fwd.x, _fwd.z);
    const orbitYaw = vehicleYaw + Math.PI + this.yawOffset;

    const horizDist = Math.cos(this.pitchOffset) * distance;
    const vertDist = Math.sin(this.pitchOffset) * distance + height * 0.45;

    _offset.set(Math.sin(orbitYaw) * horizDist, vertDist, Math.cos(orbitYaw) * horizDist);
    _desiredPos.copy(vehiclePos).add(_offset);

    // Terrain clearance prevents ground clipping on hills and valleys
    const groundY = getTerrainHeight(_desiredPos.x, _desiredPos.z);
    if (_desiredPos.y < groundY + 1.25) {
      _desiredPos.y = groundY + 1.25;
    }

    _desiredTarget.copy(vehiclePos).addScaledVector(_fwd, 1.8);
    _desiredTarget.y += 1.05;

    if (!this.initialized) {
      this.currentPos.copy(_desiredPos);
      this.currentTarget.copy(_desiredTarget);
      this.initialized = true;
    } else {
      const posLambda = 1 - Math.exp(-7.5 * dt);
      const tgtLambda = 1 - Math.exp(-12.0 * dt);
      this.currentPos.lerp(_desiredPos, posLambda);
      this.currentTarget.lerp(_desiredTarget, tgtLambda);
    }

    // Double-check terrain height after smoothing
    const postGround = getTerrainHeight(this.currentPos.x, this.currentPos.z);
    if (this.currentPos.y < postGround + 1.0) {
      this.currentPos.y = postGround + 1.0;
    }

    camera.position.copy(this.currentPos);
    _currentTarget.copy(this.currentTarget);
    camera.lookAt(_currentTarget);

    // Subtle speed-sensitive FOV widening
    const targetFov = 58 + Math.min(11, Math.abs(speedMs) * 0.36);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-5 * dt));
    camera.updateProjectionMatrix();
  }
}
