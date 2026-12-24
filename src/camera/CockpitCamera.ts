import * as THREE from 'three';

const _eye = new THREE.Vector3();
const _look = new THREE.Vector3();
const _up = new THREE.Vector3();

/**
 * First-person cockpit camera mounted inside the driver's seat, tracking
 * chassis pitch, roll, and acceleration heave.
 */
export class CockpitCamera {
  private lookYaw = 0;

  addLook(dx: number): void {
    this.lookYaw = Math.max(-0.9, Math.min(0.9, this.lookYaw - dx * 0.005));
  }

  reset(): void {
    this.lookYaw = 0;
  }

  update(
    camera: THREE.PerspectiveCamera,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    cockpitOffset: { x: number; y: number; z: number },
    dt: number,
  ): void {
    this.lookYaw *= Math.exp(-2.8 * dt);

    _eye.set(cockpitOffset.x, cockpitOffset.y, cockpitOffset.z).applyQuaternion(vehicleQuat).add(vehiclePos);
    const localLook = new THREE.Vector3(Math.sin(this.lookYaw) * -10, -0.4, -Math.cos(this.lookYaw) * 10);
    _look.copy(localLook).applyQuaternion(vehicleQuat).add(_eye);
    _up.set(0, 1, 0).applyQuaternion(vehicleQuat);

    camera.position.copy(_eye);
    camera.up.copy(_up);
    camera.lookAt(_look);

    camera.fov += (66 - camera.fov) * (1 - Math.exp(-8 * dt));
    camera.updateProjectionMatrix();
  }
}
