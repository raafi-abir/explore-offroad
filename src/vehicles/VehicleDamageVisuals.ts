import * as THREE from 'three';
import type { BodyZoneId, VehicleDamage } from './VehicleDamage';
import type { VehicleVisualRig } from './VehicleFactory';

/**
 * Applies localized visual deformation, dents, scuff overlays, mirror/bumper skew,
 * cracked/darkened lights, and flattened tires to an existing VehicleVisualRig
 * without regenerating any vehicle geometry or materials.
 */
export function applyVisualDamageToRig(
  rig: VehicleVisualRig,
  damage: VehicleDamage,
  elapsedSec = 0,
): void {
  const parts = rig.damageParts;
  if (!parts) return;

  // 1. Body panel dents, tilts & localized crush offsets (zero detachment — stays realistic!)
  const applyMeshDeform = (
    zone: BodyZoneId,
    dx: number,
    dy: number,
    dz: number,
    rx: number,
    ry: number,
    rz: number,
    sx = 0,
    sy = 0,
    sz = 0,
  ) => {
    const refs = parts.zones[zone];
    if (!refs || refs.length === 0) return;
    const d = 1 - damage.body[zone]; // 0 = pristine, 1 = heavily damaged
    for (let i = 0; i < refs.length; i++) {
      const ref = refs[i];
      ref.mesh.position.set(
        ref.basePos.x + dx * d,
        ref.basePos.y + dy * d,
        ref.basePos.z + dz * d,
      );
      ref.mesh.rotation.set(
        ref.baseRot.x + rx * d,
        ref.baseRot.y + ry * d,
        ref.baseRot.z + rz * d,
      );
      ref.mesh.scale.set(
        Math.max(0.55, ref.baseScale.x + sx * d),
        Math.max(0.55, ref.baseScale.y + sy * d),
        Math.max(0.55, ref.baseScale.z + sz * d),
      );
    }
  };

  // Bumpers push inward & droop slightly at one edge
  applyMeshDeform('frontBumper', 0.02, -0.075, 0.14, 0.11, -0.09, -0.07, 0.01, -0.1, -0.16);
  applyMeshDeform('rearBumper', -0.02, -0.065, -0.12, -0.09, 0.08, 0.06, 0.01, -0.09, -0.14);

  // Hood buckles upward slightly in center / compresses front edge
  applyMeshDeform('hood', 0, 0.04, 0.07, -0.12, 0.03, -0.04, -0.03, -0.08, -0.06);

  // Roof crushes subtly downward on rollover
  applyMeshDeform('roof', 0, -0.065, 0, 0.04, 0, -0.045, -0.02, -0.12, -0.02);

  // Fenders pinch inward toward wheel arch
  applyMeshDeform('frontLeftFender', 0.065, -0.03, 0.03, 0.06, 0.08, -0.12, -0.14, -0.08, -0.04);
  applyMeshDeform('frontRightFender', -0.065, -0.03, 0.03, 0.06, -0.08, 0.12, -0.14, -0.08, -0.04);
  applyMeshDeform('rearLeftFender', 0.06, -0.025, -0.03, -0.05, -0.07, -0.1, -0.12, -0.06, -0.04);
  applyMeshDeform('rearRightFender', -0.06, -0.025, -0.03, -0.05, 0.07, 0.1, -0.12, -0.06, -0.04);

  // Doors / side trim push slightly inward & crease
  applyMeshDeform('leftDoor', 0.045, -0.015, 0, 0.02, 0.05, -0.07, -0.12, -0.04, 0);
  applyMeshDeform('rightDoor', -0.045, -0.015, 0, 0.02, -0.05, 0.07, -0.12, -0.04, 0);
  applyMeshDeform('leftSide', 0.035, -0.01, 0, 0, 0.03, -0.05, -0.06, -0.04, 0);
  applyMeshDeform('rightSide', -0.035, -0.01, 0, 0, -0.03, 0.05, -0.06, -0.04, 0);

  // Side mirrors fold back & droop sharply when struck
  applyMeshDeform('leftMirror', 0.05, -0.06, 0.08, -0.25, 0.65, 0.35);
  applyMeshDeform('rightMirror', -0.05, -0.06, 0.08, -0.25, -0.65, -0.35);

  // 2. Scuff / dent visual overlays (pre-attached invisible dark panels, opacity scales with damage)
  for (const sc of parts.scuffDecals) {
    const dmg = 1 - damage.body[sc.zone];
    if (dmg <= 0.04) {
      sc.mesh.visible = false;
    } else {
      sc.mesh.visible = true;
      sc.material.opacity = Math.min(0.84, dmg * 0.88);
    }
  }

  // 3. Headlights & taillights crack/darken independently
  const hlLeft = damage.body.headlightLeft;
  const hlRight = damage.body.headlightRight;
  const tlLeft = damage.body.taillightLeft;
  const tlRight = damage.body.taillightRight;

  parts.hlLeftMat.color.setHex(hlLeft < 0.35 ? 0x2c2b29 : hlLeft < 0.7 ? 0x9e9584 : 0xfff7e2);
  parts.hlRightMat.color.setHex(hlRight < 0.35 ? 0x2c2b29 : hlRight < 0.7 ? 0x9e9584 : 0xfff7e2);
  parts.tlLeftMat.color.setHex(tlLeft < 0.35 ? 0x2b1615 : tlLeft < 0.7 ? 0x5c1916 : 0x8f1812);
  parts.tlRightMat.color.setHex(tlRight < 0.35 ? 0x2b1615 : tlRight < 0.7 ? 0x5c1916 : 0x8f1812);

  // 4. Subtle paint scuff/dulling with overall body damage (never ruins base color!)
  let bodySum = 0;
  for (const id of Object.keys(damage.body) as BodyZoneId[]) {
    bodySum += damage.body[id];
  }
  const avgBodyDmg = 1 - bodySum / 18;
  rig.paintMat.clearcoat = Math.max(0.12, 0.68 - avgBodyDmg * 0.56);
  rig.paintMat.roughness = Math.min(0.86, 0.36 + avgBodyDmg * 0.44);

  // 5. Independent wheel tire deflation & damaged suspension camber visuals
  for (let i = 0; i < rig.wheels.length; i++) {
    const wRig = rig.wheels[i];
    const ws = damage.wheels[i];
    if (!ws) continue;
    const tDmg = 1 - ws.tireHealth;
    const sDmg = 1 - ws.suspensionHealth;

    if (wRig.tireMesh) {
      const flatY = ws.blownOut ? 0.84 : ws.punctured ? 0.92 : 1 - tDmg * 0.03;
      const bulgeX = ws.blownOut ? 1.12 : ws.punctured ? 1.06 : 1 + tDmg * 0.02;
      wRig.tireMesh.scale.set(bulgeX, flatY, 1);
    }
    // Slight inward camber lean from bent control arm / strut
    const sideSign = i % 2 === 0 ? -1 : 1;
    wRig.pivot.rotation.z = sideSign * sDmg * 0.14;
    if (ws.blownOut) {
      const wobble = Math.sin(elapsedSec * 14 + i * 2.1) * 0.05;
      wRig.spinGroup.position.y = wobble * 0.25;
    } else {
      wRig.spinGroup.position.y = 0;
    }
  }

  // Silence unused THREE warning if tree-shaken
  void THREE;
}

/**
 * Updates per-frame headlight/taillight emissive intensities taking independent bulb damage
 * and subtle flicker on cracked lamps into account.
 */
export function updateDamagedLightOutputs(
  rig: VehicleVisualRig,
  damage: VehicleDamage | undefined,
  headlightsOn: boolean,
  braking: boolean,
  elapsedSec: number,
): void {
  const parts = rig.damageParts;
  if (!parts) {
    rig.headlightMat.emissiveIntensity = headlightsOn ? 3.2 : 0.75;
    rig.brakeLightMat.emissiveIntensity = braking ? 3.2 : 0.45;
    for (const spot of rig.headlights) {
      spot.intensity = headlightsOn ? 160 : 0;
    }
    return;
  }

  const flicker = (health: number, seed: number): number => {
    if (health <= 0.15) return 0; // shattered dead bulb
    if (health < 0.55) {
      const pulse = Math.sin(elapsedSec * 21 + seed * 7.3) * Math.sin(elapsedSec * 9.7 + seed);
      return pulse > -0.25 ? health : health * 0.15;
    }
    return 1;
  };

  const elecHealth = damage ? damage.mechanical.electrical : 1;
  const elecScale = elecHealth <= 0.1
    ? 0.08
    : elecHealth < 0.65
      ? (Math.sin(elapsedSec * 17.5) * Math.sin(elapsedSec * 6.3) > -0.3 ? elecHealth : elecHealth * 0.25)
      : 1;

  const hlL = (damage ? flicker(damage.body.headlightLeft, 1.1) : 1) * elecScale;
  const hlR = (damage ? flicker(damage.body.headlightRight, 2.3) : 1) * elecScale;
  const tlL = (damage ? (damage.body.taillightLeft <= 0.15 ? 0 : damage.body.taillightLeft < 0.55 ? 0.5 : 1) : 1) * Math.max(0.25, elecScale);
  const tlR = (damage ? (damage.body.taillightRight <= 0.15 ? 0 : damage.body.taillightRight < 0.55 ? 0.5 : 1) : 1) * Math.max(0.25, elecScale);

  rig.headlightMat.emissiveIntensity = (headlightsOn ? 3.2 : 0.75) * elecScale;
  parts.hlLeftMat.emissiveIntensity = (headlightsOn ? 3.2 : 0.75) * hlL;
  parts.hlRightMat.emissiveIntensity = (headlightsOn ? 3.2 : 0.75) * hlR;
  if (rig.headlights[0]) rig.headlights[0].intensity = headlightsOn ? 160 * hlL : 0;
  if (rig.headlights[1]) rig.headlights[1].intensity = headlightsOn ? 160 * hlR : 0;

  parts.tlLeftMat.emissiveIntensity = (braking ? 3.2 : 0.45) * tlL;
  parts.tlRightMat.emissiveIntensity = (braking ? 3.2 : 0.45) * tlR;
}
