import * as THREE from 'three';
import { Materials } from '../rendering/Materials';
import type { Vehicle } from '../vehicles/Vehicle';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
}

/**
 * Pooled particle system for tire dust, mud clods, gravel kicks, water splashes,
 * plus a ring buffer of persistent ground-aligned tire skid/mud marks.
 */
export class WeatherSystem {
  public readonly group = new THREE.Group();

  // Particle pool
  private readonly maxParticles = 420;
  private particles: Particle[] = [];
  private particlePoints: THREE.Points;
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private spawnCursor = 0;

  // Persistent tire marks ring buffer (InstancedMesh quads aligned to contact normal)
  private readonly maxMarks = 320;
  private marksMesh: THREE.InstancedMesh;
  private markCursor = 0;
  private lastWheelMarkPos: Array<THREE.Vector3 | null> = [];

  private tmpColor = new THREE.Color();
  private tmpMat4 = new THREE.Matrix4();
  private tmpQuat = new THREE.Quaternion();
  private tmpPos = new THREE.Vector3();
  private tmpScale = new THREE.Vector3();
  private tmpNormal = new THREE.Vector3();
  private tmpFwd = new THREE.Vector3();
  private tmpUp = new THREE.Vector3(0, 1, 0);
  private emitAccum = 0;
  public activeParticleCount = 0;

  // Pooled 3D falling rain streaks centered around camera
  private readonly maxRain = 420;
  private rainMesh: THREE.LineSegments;
  private rainPosAttr: THREE.BufferAttribute;
  private rainDrops: Float32Array;

  constructor() {
    this.group.name = 'weatherAndFxGroup';

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 0.4,
        r: 1,
        g: 1,
        b: 1,
      });
    }

    const pGeo = new THREE.BufferGeometry();
    const pos = new Float32Array(this.maxParticles * 3);
    const col = new Float32Array(this.maxParticles * 3);
    pos.fill(-999);
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.colAttr = new THREE.BufferAttribute(col, 3);
    pGeo.setAttribute('position', this.posAttr);
    pGeo.setAttribute('color', this.colAttr);

    const pMat = new THREE.PointsMaterial({
      size: 0.92,
      map: Materials.createParticleSprite(),
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.particlePoints = new THREE.Points(pGeo, pMat);
    this.particlePoints.frustumCulled = false;
    this.group.add(this.particlePoints);

    // Rain streaks
    this.rainDrops = new Float32Array(this.maxRain * 3);
    for (let i = 0; i < this.maxRain; i++) {
      this.rainDrops[i * 3] = (Math.random() - 0.5) * 44;
      this.rainDrops[i * 3 + 1] = Math.random() * 24;
      this.rainDrops[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    const rGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(new Float32Array(this.maxRain * 2 * 3), 3);
    rGeo.setAttribute('position', this.rainPosAttr);
    const rMat = new THREE.LineBasicMaterial({
      color: 0xcbdce8,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainMesh = new THREE.LineSegments(rGeo, rMat);
    this.rainMesh.visible = false;
    this.rainMesh.frustumCulled = false;
    this.group.add(this.rainMesh);

    // Tire mark decal quads
    const markGeo = new THREE.PlaneGeometry(0.32, 0.72);
    markGeo.rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.marksMesh = new THREE.InstancedMesh(markGeo, markMat, this.maxMarks);
    this.marksMesh.frustumCulled = false;
    this.tmpMat4.makeScale(0, 0, 0);
    for (let i = 0; i < this.maxMarks; i++) {
      this.marksMesh.setMatrixAt(i, this.tmpMat4);
      this.marksMesh.setColorAt(i, this.tmpColor.setHex(0x3a2c1f));
    }
    this.group.add(this.marksMesh);
  }

  resetMarks(): void {
    this.markCursor = 0;
    this.lastWheelMarkPos = [];
    this.tmpMat4.makeScale(0, 0, 0);
    for (let i = 0; i < this.maxMarks; i++) {
      this.marksMesh.setMatrixAt(i, this.tmpMat4);
    }
    this.marksMesh.instanceMatrix.needsUpdate = true;
  }

  emitBurst(x: number, y: number, z: number, colorHex: number, count: number, spread = 2.6): void {
    this.tmpColor.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      this.spawn(
        x + (Math.random() - 0.5) * 0.6,
        y + 0.1,
        z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * spread,
        1.2 + Math.random() * spread * 0.9,
        (Math.random() - 0.5) * spread,
        0.55 + Math.random() * 0.55,
        this.tmpColor.r,
        this.tmpColor.g,
        this.tmpColor.b,
      );
    }
  }

  /** Pooled metallic spark spray for hard rock/chassis impacts (zero allocations). */
  emitSparks(x: number, y: number, z: number, count = 10, spread = 5.4): void {
    for (let i = 0; i < count; i++) {
      const hot = Math.random() > 0.35;
      this.spawn(
        x + (Math.random() - 0.5) * 0.25,
        y + (Math.random() - 0.5) * 0.2,
        z + (Math.random() - 0.5) * 0.25,
        (Math.random() - 0.5) * spread,
        1.8 + Math.random() * spread * 0.7,
        (Math.random() - 0.5) * spread,
        0.22 + Math.random() * 0.22,
        1.0,
        hot ? 0.78 : 0.45,
        hot ? 0.28 : 0.12,
      );
    }
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const p = this.particles[this.spawnCursor];
    this.spawnCursor = (this.spawnCursor + 1) % this.maxParticles;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  update(
    dt: number,
    vehicle: Vehicle | null,
    densityScale: number,
    rainIntensity = 0,
    cameraPos?: THREE.Vector3,
    getRutDepthAt?: (x: number, z: number) => number,
  ): void {
    // Emit wheel particles & tire marks
    if (vehicle) {
      const speed = vehicle.getSpeedMs();
      this.emitAccum += dt * (24 * densityScale);

      while (this.lastWheelMarkPos.length < vehicle.wheels.length) {
        this.lastWheelMarkPos.push(null);
      }

      if (this.emitAccum >= 1) {
        this.emitAccum = 0;
        vehicle.getForwardVector(this.tmpFwd);

        // Subtle radiator steam/smoke from hood when engine health drops below 55%
        const engH = vehicle.damage.mechanical.engine;
        if (engH < 0.55 && Math.random() < (0.55 - engH) * 1.45) {
          vehicle.getPosition(this.tmpPos);
          const hoodDist = vehicle.config.appearance.bodyLength * 0.34;
          const dark = engH < 0.25 ? 0.28 : 0.72;
          this.spawn(
            this.tmpPos.x + this.tmpFwd.x * hoodDist + (Math.random() - 0.5) * 0.3,
            this.tmpPos.y + vehicle.config.chassisHalfExtents.y + 0.18,
            this.tmpPos.z + this.tmpFwd.z * hoodDist + (Math.random() - 0.5) * 0.3,
            (Math.random() - 0.5) * 0.6,
            1.6 + Math.random() * 0.9,
            (Math.random() - 0.5) * 0.6,
            0.75 + Math.random() * 0.55,
            dark,
            dark,
            dark * 1.02,
          );
        }

        // Chassis bow-wave spray when plowing through deep water (reuses existing particle pool)
        const ws = vehicle.waterState;
        if (ws.submergedPoints > 0 && ws.bowWaveStrength > 0.16 && densityScale > 0.35) {
          vehicle.getPosition(this.tmpPos);
          const halfLen = vehicle.config.chassisHalfExtents.z * 0.92;
          const halfW = vehicle.config.chassisHalfExtents.x * 0.85;
          const waterY = this.tmpPos.y + Math.min(0.45, ws.avgDepth * 0.4);
          const isMuddy = ws.turbidity > 0.45;
          const foamHex = isMuddy ? 0xb5a48a : 0xe6f3fa;
          this.tmpColor.setHex(foamHex);

          if (speed > 1.4) {
            // Left & right bow-wave rooster tails
            const rx = -this.tmpFwd.z;
            const rz = this.tmpFwd.x;
            const bowCount = speed > 4.5 ? 2 : 1;
            for (let b = 0; b < bowCount; b++) {
              const side = b % 2 === 0 ? -1 : 1;
              const bx = this.tmpPos.x + this.tmpFwd.x * halfLen + rx * halfW * side;
              const bz = this.tmpPos.z + this.tmpFwd.z * halfLen + rz * halfW * side;
              const outSpd = (1.6 + speed * 0.28) * ws.bowWaveStrength;
              this.spawn(
                bx,
                waterY,
                bz,
                rx * side * outSpd - this.tmpFwd.x * speed * 0.22,
                1.4 + ws.bowWaveStrength * 1.9 + Math.random() * 0.6,
                rz * side * outSpd - this.tmpFwd.z * speed * 0.22,
                0.42 + Math.random() * 0.25,
                this.tmpColor.r,
                this.tmpColor.g,
                this.tmpColor.b,
              );
            }
          } else if (Math.random() < 0.35) {
            // Gentle stationary ripple foam around submerged chassis
            const ang = Math.random() * Math.PI * 2;
            const rad = 1.6 + Math.random() * 0.8;
            this.spawn(
              this.tmpPos.x + Math.cos(ang) * rad,
              waterY - 0.1,
              this.tmpPos.z + Math.sin(ang) * rad,
              Math.cos(ang) * 0.45,
              0.35 + Math.random() * 0.2,
              Math.sin(ang) * 0.45,
              0.55,
              this.tmpColor.r,
              this.tmpColor.g,
              this.tmpColor.b,
            );
          }
        }

        for (let i = 0; i < vehicle.wheels.length; i++) {
          const w = vehicle.wheels[i];
          if (!w.grounded && !w.inWater) continue;

          const slipMag = Math.abs(w.forces.slipRatio) + Math.abs(w.forces.slipAngleRad) * 0.8;
          const wheelLinearSpd = Math.abs(w.omega * w.config.radius);
          const splashSpeed = Math.max(speed, wheelLinearSpd);
          const rutDepth = getRutDepthAt ? getRutDepthAt(w.contactPoint.x, w.contactPoint.z) : 0;
          const softExcavation = w.surface.type === 'mud' || w.surface.type === 'dirt' || w.surface.type === 'gravel';
          const wetSplash = rainIntensity > 0.3 && speed > 2.0;
          const activeSpray = w.inWater
            ? splashSpeed > 0.75
            : wetSplash
              ? speed > 2.0
              : speed > 2.0 || (softExcavation && slipMag > 0.2);

          if (activeSpray) {
            const muddyWater = w.inWater && (w.surface.type === 'mud' || w.waterTurbidity > 0.45);
            const colorHex = muddyWater
              ? 0x9b8668
              : w.inWater || (wetSplash && Math.random() > 0.5)
                ? 0xddeef7
                : w.surface.particleColor;
            this.tmpColor.setHex(colorHex);
            const gravelBoost = w.surface.type === 'gravel' ? 1.35 : w.surface.type === 'mud' ? 1.25 : 1.0;
            const kickStrength = w.inWater
              ? Math.min(4.8, (1.4 + splashSpeed * 0.32) * (0.45 + w.waterSubmergedFraction * 0.85))
              : Math.min(3.4, (speed * 0.16 + slipMag * 1.55) * gravelBoost);
            const spawnCount = w.inWater
              ? (w.waterSubmergedFraction > 0.4 && splashSpeed > 3.5 && densityScale > 0.5 ? 2 : 1)
              : (softExcavation && slipMag > 0.45 && densityScale > 0.6 ? 2 : 1);
            for (let s = 0; s < spawnCount; s++) {
              this.spawn(
                w.inWater ? w.worldCenter.x + (Math.random() - 0.5) * 0.42 : w.contactPoint.x + (Math.random() - 0.5) * 0.32,
                w.inWater ? w.worldCenter.y - w.config.radius * 0.15 : w.contactPoint.y + 0.14,
                w.inWater ? w.worldCenter.z + (Math.random() - 0.5) * 0.42 : w.contactPoint.z + (Math.random() - 0.5) * 0.32,
                -this.tmpFwd.x * kickStrength + (Math.random() - 0.5) * (w.inWater ? 2.1 : 1.5),
                (w.inWater ? 1.6 + w.waterSubmergedFraction * 2.1 : 0.95 + (w.surface.type === 'gravel' ? 0.35 : 0)) + Math.random() * 1.3,
                -this.tmpFwd.z * kickStrength + (Math.random() - 0.5) * (w.inWater ? 2.1 : 1.5),
                w.inWater ? 0.38 + Math.random() * 0.22 : 0.7 + Math.random() * 0.45,
                this.tmpColor.r,
                this.tmpColor.g,
                this.tmpColor.b,
              );
            }
          }

          // Blend persistent tread marks into freshly deformed ruts; skip thick flat quads once deep 3D rut geometry dominates
          const wantsMark =
            w.grounded &&
            !w.inWater &&
            rutDepth < 0.11 &&
            (w.surface.type === 'mud' || w.surface.type === 'dirt' || w.surface.type === 'grass' || slipMag > 0.28);

          if (wantsMark) {
            const prev = this.lastWheelMarkPos[i];
            this.tmpPos.set(w.contactPoint.x, w.contactPoint.y + 0.025, w.contactPoint.z);
            if (!prev || prev.distanceToSquared(this.tmpPos) > 0.55) {
              this.tmpNormal.set(w.contactNormal.x, w.contactNormal.y, w.contactNormal.z);
              this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpNormal);
              const headingQ = new THREE.Quaternion().setFromAxisAngle(this.tmpNormal, Math.atan2(this.tmpFwd.x, this.tmpFwd.z));
              this.tmpQuat.premultiply(headingQ);
              this.tmpScale.set(w.config.width * 2.8, 1, 1.05);
              this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
              this.marksMesh.setMatrixAt(this.markCursor, this.tmpMat4);
              this.marksMesh.setColorAt(this.markCursor, this.tmpColor.setHex(w.surface.skidColor));
              this.markCursor = (this.markCursor + 1) % this.maxMarks;
              this.marksMesh.instanceMatrix.needsUpdate = true;
              if (this.marksMesh.instanceColor) this.marksMesh.instanceColor.needsUpdate = true;

              if (!prev) this.lastWheelMarkPos[i] = this.tmpPos.clone();
              else prev.copy(this.tmpPos);
            }
          }
        }
      }
    }

    // Advance rain streaks when raining
    if (rainIntensity > 0.05 && cameraPos) {
      this.rainMesh.visible = true;
      const activeDrops = Math.floor(this.maxRain * Math.min(1, rainIntensity * densityScale));
      const dropSpeed = 24 + rainIntensity * 14;
      const streakLen = 0.65 + rainIntensity * 0.55;
      const rMat = this.rainMesh.material as THREE.LineBasicMaterial;
      rMat.opacity = 0.16 + rainIntensity * 0.3;

      for (let i = 0; i < this.maxRain; i++) {
        if (i >= activeDrops) {
          this.rainPosAttr.setXYZ(i * 2, 0, -999, 0);
          this.rainPosAttr.setXYZ(i * 2 + 1, 0, -999, 0);
          continue;
        }
        let dy = this.rainDrops[i * 3 + 1] - dropSpeed * dt;
        if (dy < -2) {
          dy = 22;
          this.rainDrops[i * 3] = (Math.random() - 0.5) * 44;
          this.rainDrops[i * 3 + 2] = (Math.random() - 0.5) * 44;
        }
        this.rainDrops[i * 3 + 1] = dy;
        const wx = cameraPos.x + this.rainDrops[i * 3];
        const wy = cameraPos.y + dy - 4;
        const wz = cameraPos.z + this.rainDrops[i * 3 + 2];
        this.rainPosAttr.setXYZ(i * 2, wx, wy, wz);
        this.rainPosAttr.setXYZ(i * 2 + 1, wx + 0.08, wy + streakLen, wz);
      }
      this.rainPosAttr.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    // Advance particle physics
    let activeCount = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.posAttr.setXYZ(i, -999, -999, -999);
        continue;
      }
      activeCount++;
      p.vy -= 4.8 * dt;
      p.vx *= Math.max(0, 1 - 1.8 * dt);
      p.vz *= Math.max(0, 1 - 1.8 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      this.posAttr.setXYZ(i, p.x, p.y, p.z);
      this.colAttr.setXYZ(i, p.r * fade, p.g * fade, p.b * fade);
    }
    this.activeParticleCount = activeCount + (this.rainMesh.visible ? Math.floor(this.maxRain * rainIntensity) : 0);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }

  dispose(): void {
    this.particlePoints.geometry.dispose();
    (this.particlePoints.material as THREE.Material).dispose();
    this.rainMesh.geometry.dispose();
    (this.rainMesh.material as THREE.Material).dispose();
    this.marksMesh.geometry.dispose();
    (this.marksMesh.material as THREE.Material).dispose();
  }
}
