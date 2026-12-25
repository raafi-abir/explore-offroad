import * as THREE from 'three';

/**
 * Animated GLSL water shader with flowing surface ripples, shallow transparency,
 * and Fresnel sky reflections. No external textures required.
 */
export class WaterSystem {
  public readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(worldSize: number, waterLevel: number) {
    const geo = new THREE.PlaneGeometry(worldSize, worldSize, 48, 48);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: new THREE.Color(0x4c787e) },
        uDeepColor: { value: new THREE.Color(0x1f3f4a) },
        uSkyColor: { value: new THREE.Color(0xbfd2de) },
        uSunDir: { value: new THREE.Vector3(0.55, 0.7, 0.4).normalize() },
        uVehPos: { value: new THREE.Vector2(0, 0) },
        uVehSpeed: { value: 0 },
        uVehSubmerged: { value: 0 },
        uTurbidity: { value: 0.25 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWave;
        void main() {
          vec3 pos = position;
          float w = sin(pos.x * 0.25 + uTime * 1.4) * 0.045
                  + cos(pos.z * 0.34 - uTime * 1.9) * 0.035;
          pos.y += w;
          vWave = w;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunDir;
        uniform vec2 uVehPos;
        uniform float uVehSpeed;
        uniform float uVehSubmerged;
        uniform float uTurbidity;
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          // Animated ripple normal perturbation
          float nx = cos(vWorldPos.x * 0.8 + uTime * 1.8) * 0.08 + sin(vWorldPos.z * 1.1 - uTime * 2.1) * 0.05;
          float nz = sin(vWorldPos.z * 0.9 + uTime * 1.5) * 0.08 - cos(vWorldPos.x * 1.2 + uTime * 2.2) * 0.05;

          // Localized vehicle wake / stationary ring ripples around submerged chassis
          float dVeh = length(vWorldPos.xz - uVehPos);
          float wakeMask = smoothstep(11.5, 1.6, dVeh) * smoothstep(0.01, 0.22, uVehSubmerged);
          float ripple = sin(dVeh * 3.4 - uTime * (4.2 + uVehSpeed * 0.8)) * wakeMask;
          nx += ripple * 0.14 * ((vWorldPos.x - uVehPos.x) / max(0.5, dVeh));
          nz += ripple * 0.14 * ((vWorldPos.z - uVehPos.y) / max(0.5, dVeh));

          vec3 normal = normalize(vec3(nx, 1.0, nz));

          float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);
          vec3 mudTint = vec3(0.32, 0.27, 0.19);
          vec3 baseShallow = mix(uShallowColor, mudTint, clamp(uTurbidity * 0.72, 0.0, 0.68));
          vec3 waterCol = mix(uDeepColor, baseShallow, clamp(0.45 + vWave * 4.0, 0.0, 1.0));
          vec3 col = mix(waterCol, uSkyColor, clamp(fresnel * 0.76 + 0.08, 0.0, 0.84));

          // Sun specular sparkle
          vec3 halfVec = normalize(uSunDir + viewDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 96.0);
          col += vec3(1.0, 0.95, 0.84) * spec * 0.95;

          // Subtle flowing foam bands + localized bow/ripple foam around vehicle
          float foam = smoothstep(0.055, 0.08, vWave + sin(vWorldPos.x * 0.6 + uTime * 1.6) * 0.025);
          float wakeFoam = smoothstep(0.35, 0.95, ripple + uVehSpeed * 0.08) * wakeMask;
          col = mix(col, vec3(0.88, 0.93, 0.95), clamp(foam * 0.28 + wakeFoam * 0.45, 0.0, 0.72));

          float alpha = clamp(0.76 + uTurbidity * 0.1 + wakeFoam * 0.12, 0.72, 0.92);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = waterLevel;
    this.mesh.name = 'water_surface';
    this.mesh.renderOrder = 2;
  }

  setLevel(y: number, visible: boolean): void {
    this.mesh.position.y = y;
    this.mesh.visible = visible;
  }

  setVehicleWake(x: number, z: number, speedMs: number, submerged: number, turbidity: number): void {
    this.material.uniforms.uVehPos.value.set(x, z);
    this.material.uniforms.uVehSpeed.value = speedMs;
    this.material.uniforms.uVehSubmerged.value = submerged;
    this.material.uniforms.uTurbidity.value = turbidity;
  }

  update(elapsedSec: number): void {
    this.material.uniforms.uTime.value = elapsedSec;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
