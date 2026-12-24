import * as THREE from 'three';

/**
 * Manages the active Three.js scene and ensures safe disposal of geometries,
 * materials, and textures when switching environments or vehicles.
 */
export class SceneManager {
  readonly scene: THREE.Scene;
  readonly worldGroup: THREE.Group;
  readonly vehicleGroup: THREE.Group;
  readonly fxGroup: THREE.Group;
  readonly missionGroup: THREE.Group;
  readonly garageGroup: THREE.Group;

  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fb8c9);
    this.scene.fog = new THREE.FogExp2(0xb6cad6, 0.0042);

    this.worldGroup = new THREE.Group();
    this.worldGroup.name = 'worldGroup';
    this.vehicleGroup = new THREE.Group();
    this.vehicleGroup.name = 'vehicleGroup';
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = 'fxGroup';
    this.missionGroup = new THREE.Group();
    this.missionGroup.name = 'missionGroup';
    this.garageGroup = new THREE.Group();
    this.garageGroup.name = 'garageGroup';
    this.garageGroup.visible = false;

    this.scene.add(
      this.worldGroup,
      this.vehicleGroup,
      this.fxGroup,
      this.missionGroup,
      this.garageGroup,
    );
  }

  clearGroup(group: THREE.Group): void {
    const children = [...group.children];
    for (const child of children) {
      this.disposeObject(child);
      group.remove(child);
    }
  }

  disposeObject(obj: THREE.Object3D): void {
    obj.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry && !mesh.geometry.userData?.shared) {
          mesh.geometry.dispose();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat && !mat.userData?.shared) {
            this.disposeMaterial(mat);
          }
        }
      }
    });
  }

  private disposeMaterial(mat: THREE.Material): void {
    const record = mat as unknown as Record<string, unknown>;
    const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'emissiveMap', 'alphaMap'];
    for (const key of texKeys) {
      const tex = record[key];
      if (tex instanceof THREE.Texture && !tex.userData?.shared) {
        tex.dispose();
      }
    }
    mat.dispose();
  }

  setAtmosphere(bgHex: number, fogHex: number, fogDensity: number): void {
    this.scene.background = new THREE.Color(bgHex);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(fogHex);
      this.scene.fog.density = fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(fogHex, fogDensity);
    }
  }
}
