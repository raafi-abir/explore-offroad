import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AtmosphereState } from './AtmosphereSystem';

/**
 * Manages outdoor lighting rig, vehicle-tracking shadow frustum, procedural
 * sky dome with clouds/sun/stars, and RoomEnvironment PMREM reflections.
 */
export class Lighting {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private sunOffset = new THREE.Vector3(65, 82, 48);
  private envTex: THREE.Texture | null = null;
  private inGarage = false;

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly isSoftwareGl: boolean) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.envTex;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(0x8fb4d4, 0x524634, 0.92);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe8c2, 2.35);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    const d = 52;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0xaad0f0, 0.42);
    this.rimLight.position.set(-45, 32, -55);
    scene.add(this.rimLight);

    // Dynamic atmospheric sky dome with procedural cloud veil, sun/moon glow, and starfield
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x4b79a8) },
        uHorizonColor: { value: new THREE.Color(0xc2d1d8) },
        uBottomColor: { value: new THREE.Color(0x6f6e62) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.65, 0.4).normalize() },
        uCloudiness: { value: 0.15 },
        uStars: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        uniform vec3 uSunDir;
        uniform float uCloudiness;
        uniform float uStars;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.56))
            : mix(uHorizonColor, uBottomColor, clamp(-h * 3.0, 0.0, 1.0));

          // Soft procedural sky clouds
          if (h > 0.02) {
            vec2 uv = dir.xz / (h + 0.18) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
            float c = vnoise(uv) * 0.55 + vnoise(uv * 2.3 + 4.1) * 0.3 + vnoise(uv * 4.8 - 1.7) * 0.15;
            float mask = smoothstep(0.66 - uCloudiness * 0.38, 0.92 - uCloudiness * 0.15, c);
            vec3 cloudCol = mix(uHorizonColor * 1.08, vec3(0.95, 0.95, 0.94), 0.35 * (1.0 - uStars * 0.85));
            col = mix(col, cloudCol, mask * clamp(h * 3.2, 0.0, 0.82) * (0.35 + uCloudiness * 0.55));
          }

          // Subtle night stars
          if (uStars > 0.02 && h > 0.08) {
            vec2 sUv = floor(dir.xz / (h + 0.25) * 130.0);
            float star = step(0.9965, hash(sUv));
            col += vec3(0.85, 0.9, 1.0) * star * uStars * smoothstep(0.08, 0.35, h);
          }

          // Sun / moon halo & disc
          float sunDot = max(dot(dir, uSunDir), 0.0);
          float discScale = mix(1.4, 0.55, uStars);
          col += mix(vec3(1.0, 0.9, 0.72), vec3(0.75, 0.85, 1.0), uStars) * pow(sunDot, 220.0) * discScale * (1.0 - uCloudiness * 0.7);
          col += mix(vec3(1.0, 0.85, 0.62), vec3(0.45, 0.62, 0.9), uStars) * pow(sunDot, 12.0) * 0.22 * (1.0 - uCloudiness * 0.5);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 28, 18), this.skyMat);
    this.skyDome.renderOrder = -10;
    scene.add(this.skyDome);
  }

  setGarageMode(enabled: boolean, renderer: THREE.WebGLRenderer): void {
    this.inGarage = enabled;
    this.skyDome.visible = !enabled;
    if (enabled) {
      this.sunLight.color.setHex(0xfff4e0);
      this.sunLight.intensity = 2.0;
      this.hemiLight.color.setHex(0x9aaec2);
      this.hemiLight.groundColor.setHex(0x26282a);
      this.hemiLight.intensity = 0.85;
      this.rimLight.color.setHex(0xf5c07a);
      this.rimLight.intensity = 0.7;
      renderer.toneMappingExposure = 1.08;
      this.scene.background = new THREE.Color(0x16191d);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0;
      }
    }
  }

  applyAtmosphere(atmo: AtmosphereState, elapsedSec: number, renderer: THREE.WebGLRenderer): void {
    if (this.inGarage) return;

    this.sunLight.color.copy(atmo.sunColor);
    this.sunLight.intensity = atmo.sunIntensity;
    this.sunOffset.copy(atmo.sunDir).multiplyScalar(110);
    this.hemiLight.color.copy(atmo.hemiSky);
    this.hemiLight.groundColor.copy(atmo.hemiGround);
    this.hemiLight.intensity = atmo.hemiIntensity;
    this.rimLight.intensity = atmo.isNight ? 0.16 : 0.42;
    renderer.toneMappingExposure = atmo.exposure;

    this.skyMat.uniforms.uTopColor.value.copy(atmo.skyTop);
    this.skyMat.uniforms.uHorizonColor.value.copy(atmo.skyHorizon);
    this.skyMat.uniforms.uBottomColor.value.copy(atmo.skyBottom);
    this.skyMat.uniforms.uSunDir.value.copy(atmo.sunDir);
    this.skyMat.uniforms.uCloudiness.value = atmo.cloudiness;
    this.skyMat.uniforms.uStars.value = atmo.starVisibility;
    this.skyMat.uniforms.uTime.value = elapsedSec;

    this.scene.background = atmo.fogColor.clone();
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(atmo.fogColor);
      this.scene.fog.density = atmo.fogDensity;
    }
  }

  setShadowMapSize(size: number, enabled: boolean): void {
    const active = !this.isSoftwareGl && enabled;
    this.sunLight.castShadow = active;
    if (active && this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  trackTarget(targetPos: THREE.Vector3): void {
    this.skyDome.position.copy(targetPos);
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.position.copy(targetPos).add(this.sunOffset);
  }

  dispose(): void {
    this.envTex?.dispose();
    this.scene.environment = null;
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
  }
}
