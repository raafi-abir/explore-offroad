import * as THREE from 'three';
import type { VehicleConfig } from './VehicleConfig';
import type { TireType, VehicleCustomization } from '../config/GameConfig';
import { DEFAULT_CUSTOMIZATIONS } from '../config/GameConfig';

import type { BodyZoneId } from './VehicleDamage';

export interface DamagePartRef {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  baseScale: THREE.Vector3;
}

export interface ScuffDecalRef {
  zone: BodyZoneId;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

export interface VehicleDamageParts {
  zones: Partial<Record<BodyZoneId, DamagePartRef[]>>;
  scuffDecals: ScuffDecalRef[];
  hlLeftMat: THREE.MeshStandardMaterial;
  hlRightMat: THREE.MeshStandardMaterial;
  tlLeftMat: THREE.MeshStandardMaterial;
  tlRightMat: THREE.MeshStandardMaterial;
}

export interface WheelVisualRig {
  pivot: THREE.Group;
  spinGroup: THREE.Group;
  strut: THREE.Mesh;
  tireMesh: THREE.Mesh;
  mountLocal: THREE.Vector3;
}

export interface CockpitClusterController {
  group: THREE.Group;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  throttlePedal: THREE.Mesh;
  brakePedal: THREE.Mesh;
  update: (speedKmh: number, rpm: number, maxRpm: number, gear: number, throttle: number, brake: number) => void;
}

export interface VehicleVisualRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheels: WheelVisualRig[];
  steeringWheel: THREE.Object3D | null;
  paintMat: THREE.MeshPhysicalMaterial;
  lowerMudMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlights: THREE.SpotLight[];
  brakeLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  leftBlinkMat: THREE.MeshStandardMaterial;
  rightBlinkMat: THREE.MeshStandardMaterial;
  cockpit: CockpitClusterController;
  debugLines: THREE.LineSegments | null;
  damageParts: VehicleDamageParts;
}

const tireTexCache = new Map<TireType, { map: THREE.CanvasTexture; bump: THREE.CanvasTexture }>();
let sharedScuffTex: THREE.CanvasTexture | null = null;

function getScuffTexture(): THREE.CanvasTexture {
  if (sharedScuffTex) return sharedScuffTex;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft dark dent smudge + metallic edge scrapes
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.46);
  grad.addColorStop(0, 'rgba(18,16,15,0.88)');
  grad.addColorStop(0.55, 'rgba(38,34,30,0.52)');
  grad.addColorStop(1, 'rgba(38,34,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Horizontal scrape scratches
  for (let i = 0; i < 14; i++) {
    const y = 26 + ((i * 37) % 76);
    const x = 14 + ((i * 23) % 34);
    const len = 32 + ((i * 19) % 52);
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(190,196,204,0.72)' : 'rgba(16,15,14,0.75)';
    ctx.lineWidth = i % 3 === 0 ? 1.4 : 2.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + ((i % 2 === 0 ? 1 : -1) * 4));
    ctx.stroke();
  }

  sharedScuffTex = new THREE.CanvasTexture(c);
  sharedScuffTex.colorSpace = THREE.SRGBColorSpace;
  sharedScuffTex.userData.shared = true;
  return sharedScuffTex;
}

function getTireTextures(tireType: TireType): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const existing = tireTexCache.get(tireType);
  if (existing) return existing;

  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#191b1d';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#202020';
  bCtx.fillRect(0, 0, size, size);

  const rows = tireType === 'all_terrain' ? 20 : tireType === 'mud_terrain' ? 14 : 11;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const shift = (r % 2) * (tireType === 'rock_crawler' ? 18 : 12);
    for (let x = -24; x < size + 24; x += tireType === 'all_terrain' ? 38 : 48) {
      const lugW = tireType === 'rock_crawler' ? 26 : tireType === 'mud_terrain' ? 21 : 17;
      const lugH = Math.max(4, rowH - (tireType === 'mud_terrain' ? 4 : 3));
      cCtx.fillStyle = tireType === 'rock_crawler' ? '#2c2b29' : '#262726';
      cCtx.fillRect(x + shift, y + 1.5, lugW, lugH);
      bCtx.fillStyle = '#f2f2f2';
      bCtx.fillRect(x + shift, y + 1.5, lugW, lugH);

      cCtx.fillStyle = '#222322';
      cCtx.fillRect(x + shift + lugW + 4, y + 2, lugW * 0.8, lugH - 1);
      bCtx.fillStyle = '#dcdcdc';
      bCtx.fillRect(x + shift + lugW + 4, y + 2, lugW * 0.8, lugH - 1);
    }
    cCtx.fillStyle = 'rgba(110, 92, 70, 0.22)';
    cCtx.fillRect(0, y, size, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(1, 2);
  map.userData.shared = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(1, 2);
  bump.userData.shared = true;

  const pack = { map, bump };
  tireTexCache.set(tireType, pack);
  return pack;
}

function createCockpitCluster(
  width: number,
  dashY: number,
  dashZ: number,
  driverX: number,
): CockpitClusterController {
  const group = new THREE.Group();
  group.name = 'cockpit_interior';
  group.visible = false; // hidden outside cockpit cam to save draw calls!

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.84 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.6, metalness: 0.35 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.92 });
  const gaugeMat = new THREE.MeshBasicMaterial({ map: texture });

  // Sculpted dashboard cowling & passenger grab handle
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.28, 0.44), dashMat);
  cowl.position.set(0, dashY, dashZ);
  group.add(cowl);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.26), dashMat);
  hood.position.set(driverX, dashY + 0.16, dashZ - 0.04);
  group.add(hood);

  // Live canvas instrument cluster screen
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), gaugeMat);
  screen.position.set(driverX, dashY + 0.13, dashZ + 0.23);
  group.add(screen);

  // Center console & gear lever
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.85), dashMat);
  consoleBox.position.set(0, dashY - 0.18, dashZ + 0.52);
  group.add(consoleBox);

  const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.26, 6), trimMat);
  shifter.position.set(0.02, dashY - 0.02, dashZ + 0.32);
  shifter.rotation.x = 0.18;
  group.add(shifter);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), trimMat);
  knob.position.set(0.02, dashY + 0.11, dashZ + 0.34);
  group.add(knob);

  // Passenger grab handle
  const grab = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.05), trimMat);
  grab.position.set(-driverX, dashY + 0.04, dashZ + 0.25);
  group.add(grab);

  // Driver & passenger seat backs/bolsters
  for (const sx of [driverX, -driverX]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.44), seatMat);
    base.position.set(sx, dashY - 0.28, dashZ + 0.72);
    group.add(base);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.12), seatMat);
    back.position.set(sx, dashY + 0.04, dashZ + 0.94);
    back.rotation.x = -0.14;
    group.add(back);
  }

  // Animated pedals (throttle & brake)
  const pedalMat = new THREE.MeshStandardMaterial({ color: 0x555b62, metalness: 0.7, roughness: 0.45 });
  const throttlePedal = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.02), pedalMat);
  throttlePedal.position.set(driverX + 0.12, dashY - 0.24, dashZ + 0.12);
  group.add(throttlePedal);

  const brakePedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.02), pedalMat);
  brakePedal.position.set(driverX - 0.02, dashY - 0.22, dashZ + 0.12);
  group.add(brakePedal);

  // Windshield A-pillar framing
  for (const s of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.72, 0.08), dashMat);
    pillar.position.set(s * width * 0.42, dashY + 0.34, dashZ + 0.08);
    pillar.rotation.x = -0.28;
    group.add(pillar);
  }

  let lastDraw = -1;
  const update = (speedKmh: number, rpm: number, maxRpm: number, gear: number, throttle: number, brake: number) => {
    throttlePedal.rotation.x = -throttle * 0.38;
    brakePedal.rotation.x = -brake * 0.34;

    const now = performance.now();
    if (now - lastDraw < 65) return; // ~15Hz canvas redraw inside cockpit is crisp & cheap
    lastDraw = now;

    ctx.fillStyle = '#0e1114';
    ctx.fillRect(0, 0, 256, 96);

    // Subtle divider borders
    ctx.strokeStyle = 'rgba(242,240,236,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 252, 92);

    // Left dial: RPM
    ctx.beginPath();
    ctx.arc(54, 54, 34, Math.PI * 0.75, Math.PI * 2.25);
    ctx.strokeStyle = 'rgba(242,240,236,0.2)';
    ctx.lineWidth = 6;
    ctx.stroke();

    const rpmFrac = Math.max(0, Math.min(1, rpm / Math.max(1000, maxRpm)));
    ctx.beginPath();
    ctx.arc(54, 54, 34, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * rpmFrac));
    ctx.strokeStyle = rpmFrac > 0.85 ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#f2f0ec';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(rpm / 100) / 10), 54, 59);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#9aa0a6';
    ctx.fillText('RPM×1k', 54, 74);

    // Center gear box
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(gear === -1 ? 'R' : gear === 0 ? 'N' : String(gear), 128, 60);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#9aa0a6';
    ctx.fillText('GEAR', 128, 76);

    // Right dial: Speed
    ctx.beginPath();
    ctx.arc(202, 54, 34, Math.PI * 0.75, Math.PI * 2.25);
    ctx.strokeStyle = 'rgba(242,240,236,0.2)';
    ctx.lineWidth = 6;
    ctx.stroke();

    const spdFrac = Math.max(0, Math.min(1, speedKmh / 140));
    ctx.beginPath();
    ctx.arc(202, 54, 34, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * spdFrac));
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#f2f0ec';
    ctx.font = 'bold 20px monospace';
    ctx.fillText(String(Math.round(speedKmh)), 202, 59);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = '#9aa0a6';
    ctx.fillText('KM/H', 202, 74);

    texture.needsUpdate = true;
  };

  return { group, canvas, ctx, texture, throttlePedal, brakePedal, update };
}

/**
 * Upgraded Phase 2 composite PBR vehicle builder with customization support
 * (paint color, wheel style, tire tread, roof accessories, bumper style),
 * working headlights, turn indicators, mud flaps, door handles, exhaust, and cockpit interior.
 */
export class VehicleFactory {
  static build(
    config: VehicleConfig,
    includeDebugLines = true,
    customization?: VehicleCustomization,
  ): VehicleVisualRig {
    const cust = customization ?? DEFAULT_CUSTOMIZATIONS[config.id];
    const root = new THREE.Group();
    root.name = `vehicle_${config.id}`;

    const chassisGroup = new THREE.Group();
    chassisGroup.name = 'chassis';
    root.add(chassisGroup);

    const ap = config.appearance;
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: cust.paintColor,
      metalness: 0.28,
      roughness: 0.36,
      clearcoat: 0.68,
      clearcoatRoughness: 0.24,
    });
    const lowerMudMat = new THREE.MeshStandardMaterial({
      color: cust.paintColor,
      metalness: 0.14,
      roughness: 0.72,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: ap.accentColor,
      metalness: 0.58,
      roughness: 0.62,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: ap.trimColor,
      metalness: 0.22,
      roughness: 0.84,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x7c8288,
      metalness: 0.86,
      roughness: 0.3,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xbac0c7,
      metalness: 0.92,
      roughness: 0.18,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x16222c,
      metalness: 0.15,
      roughness: 0.08,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
    });
    const jerryCanMat = new THREE.MeshStandardMaterial({ color: 0xa62c22, roughness: 0.58, metalness: 0.1 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x735234, roughness: 0.88, metalness: 0.05 });
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff7e2,
      emissive: 0xffe4a3,
      emissiveIntensity: 1.4,
      roughness: 0.18,
    });
    const brakeLightMat = new THREE.MeshStandardMaterial({
      color: 0x8f1812,
      emissive: 0xd9261c,
      emissiveIntensity: 0.55,
      roughness: 0.22,
    });
    const reverseLightMat = new THREE.MeshStandardMaterial({
      color: 0xd4d4d4,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
      roughness: 0.24,
    });
    const leftBlinkMat = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    const rightBlinkMat = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });

    const hlLeftMat = headlightMat.clone();
    const hlRightMat = headlightMat.clone();
    const tlLeftMat = brakeLightMat.clone();
    const tlRightMat = brakeLightMat.clone();

    const zones: Partial<Record<BodyZoneId, DamagePartRef[]>> = {};
    const scuffDecals: ScuffDecalRef[] = [];
    const registerZonePart = (zone: BodyZoneId, mesh: THREE.Mesh): THREE.Mesh => {
      if (!zones[zone]) zones[zone] = [];
      zones[zone]!.push({
        mesh,
        basePos: mesh.position.clone(),
        baseRot: mesh.rotation.clone(),
        baseScale: mesh.scale.clone(),
      });
      return mesh;
    };
    const scuffTex = getScuffTexture();
    const addScuffDecal = (
      zone: BodyZoneId,
      pw: number,
      ph: number,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const mat = new THREE.MeshBasicMaterial({
        map: scuffTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.visible = false;
      chassisGroup.add(m);
      scuffDecals.push({ zone, mesh: m, material: mat });
    };

    const addPart = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0,
      castShadow = true,
      zone?: BodyZoneId,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      chassisGroup.add(m);
      if (zone) registerZonePart(zone, m);
      return m;
    };

    const w = ap.bodyWidth;
    const l = ap.bodyLength;

    // 1. Ladder frame rails, crossmembers & front/rear skid plates
    addPart(new THREE.BoxGeometry(w * 0.62, 0.16, l * 0.92), trimMat, 0, -0.22, 0);
    addPart(new THREE.BoxGeometry(w * 0.58, 0.06, 0.92), metalMat, 0, -0.28, -l * 0.42, 0.28, 0, 0);
    addPart(new THREE.BoxGeometry(w * 0.48, 0.05, 0.68), metalMat, 0, -0.28, l * 0.34, -0.2, 0, 0);

    // 2. Rock sliders / tubular side steps
    for (const s of [-1, 1]) {
      addPart(new THREE.BoxGeometry(0.14, 0.07, l * 0.48), accentMat, s * (w * 0.51), -0.26, -0.05);
      // Mud flaps behind rear axle(s)
      const rearWheel = config.wheels[config.wheels.length - 1];
      addPart(new THREE.BoxGeometry(rearWheel.width * 1.15, 0.34, 0.04), trimMat, s * rearWheel.localX, rearWheel.localY - 0.18, rearWheel.localZ + rearWheel.radius + 0.08);
    }

    let steeringWheel: THREE.Object3D | null = null;
    let cockpit: CockpitClusterController;

    if (ap.style === 'pickup') {
      // Lower mud-splashed rocker skirt + main painted hull
      addPart(new THREE.BoxGeometry(w + 0.01, 0.2, l * 0.99), lowerMudMat, 0, -0.08, 0);
      addPart(new THREE.BoxGeometry(w, 0.46, l), paintMat, 0, 0.22, 0);
      // Hood contour + raised power dome + crease vents
      addPart(new THREE.BoxGeometry(w * 0.9, 0.12, 1.52), paintMat, 0, 0.48, -1.55, 0.03, 0, 0, true, 'hood');
      addPart(new THREE.BoxGeometry(0.66, 0.09, 0.72), trimMat, 0, 0.55, -1.48, 0, 0, 0, true, 'hood');
      addPart(new THREE.BoxGeometry(0.16, 0.04, 0.28), accentMat, -0.58, 0.54, -1.35, 0, 0, 0, true, 'hood');
      addPart(new THREE.BoxGeometry(0.16, 0.04, 0.28), accentMat, 0.58, 0.54, -1.35, 0, 0, 0, true, 'hood');
      // Cab greenhouse + roof drip rails
      addPart(new THREE.BoxGeometry(w * 0.9, 0.66, 1.72), paintMat, 0, 0.74, -0.18);
      addPart(new THREE.BoxGeometry(w * 0.88, 0.05, 1.66), accentMat, 0, 1.07, -0.18, 0, 0, 0, true, 'roof');
      // Windows
      addPart(new THREE.BoxGeometry(w * 0.82, 0.52, 0.05), glassMat, 0, 0.74, -1.06, -0.32, 0, 0, false);
      addPart(new THREE.BoxGeometry(w * 0.78, 0.44, 0.05), glassMat, 0, 0.74, 0.68, 0, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.44, 1.38), glassMat, -w * 0.455, 0.74, -0.18, 0, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.44, 1.38), glassMat, w * 0.455, 0.74, -0.18, 0, 0, 0, false);
      // Door handles & subtle body seam trim
      for (const s of [-1, 1]) {
        const doorZ: BodyZoneId = s < 0 ? 'leftDoor' : 'rightDoor';
        const sideZ: BodyZoneId = s < 0 ? 'leftSide' : 'rightSide';
        addPart(new THREE.BoxGeometry(0.04, 0.05, 0.22), chromeMat, s * (w * 0.51), 0.38, -0.12, 0, 0, 0, true, doorZ);
        addPart(new THREE.BoxGeometry(0.04, 0.05, 0.2), chromeMat, s * (w * 0.51), 0.38, 0.48, 0, 0, 0, true, doorZ);
        addPart(new THREE.BoxGeometry(0.03, 0.04, l * 0.65), trimMat, s * (w * 0.505), 0.28, 0.15, 0, 0, 0, true, sideZ);
      }
      addScuffDecal('hood', w * 0.68, 0.96, 0, 0.56, -1.62, -Math.PI / 2 + 0.03, 0, 0);
      addScuffDecal('roof', w * 0.66, 1.15, 0, 1.11, -0.18, -Math.PI / 2, 0, 0);
      addScuffDecal('leftDoor', 1.25, 0.46, -w * 0.512, 0.22, -0.05, 0, -Math.PI / 2, 0);
      addScuffDecal('rightDoor', 1.25, 0.46, w * 0.512, 0.22, -0.05, 0, Math.PI / 2, 0);
      // Front slatted grille with chrome frame
      addPart(new THREE.BoxGeometry(w * 0.54, 0.3, 0.08), chromeMat, 0, 0.22, -l * 0.5 - 0.01);
      for (let gy = -0.09; gy <= 0.09; gy += 0.06) {
        addPart(new THREE.BoxGeometry(w * 0.48, 0.025, 0.09), trimMat, 0, 0.22 + gy, -l * 0.5 - 0.02);
      }
      // Bed liner, sport roll bar, spare wheel & jerry can
      addPart(new THREE.BoxGeometry(w * 0.88, 0.12, 1.65), trimMat, 0, 0.38, 1.54);
      addPart(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 10), accentMat, -w * 0.4, 0.72, 0.92);
      addPart(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 10), accentMat, w * 0.4, 0.72, 0.92);
      addPart(new THREE.CylinderGeometry(0.045, 0.045, w * 0.82, 10), accentMat, 0, 1.02, 0.92, 0, 0, Math.PI / 2);
      const spare = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.38, 0.25, 18),
        new THREE.MeshStandardMaterial({ color: 0x202224, roughness: 0.92 }),
      );
      spare.position.set(0, 0.56, 1.65);
      spare.rotation.set(0.28, 0, 0);
      spare.castShadow = true;
      chassisGroup.add(spare);
      addPart(new THREE.BoxGeometry(0.24, 0.36, 0.34), jerryCanMat, -0.58, 0.62, 1.32);

      // Exhaust tailpipe & air snorkel
      addPart(new THREE.CylinderGeometry(0.045, 0.05, 0.96, 8), trimMat, w * 0.48, 0.66, -0.95);
      addPart(new THREE.BoxGeometry(0.11, 0.12, 0.18), trimMat, w * 0.48, 1.16, -0.98);
      addPart(new THREE.CylinderGeometry(0.045, 0.045, 0.58, 8), chromeMat, w * 0.34, -0.18, l * 0.48, Math.PI / 2, 0.25, 0);

      // Roof rack options
      if (cust.roofAccessory !== 'none') {
        addPart(new THREE.BoxGeometry(w * 0.78, 0.06, 1.25), accentMat, 0, 1.12, -0.16);
        if (cust.roofAccessory === 'expedition') {
          addPart(new THREE.BoxGeometry(w * 0.7, 0.07, 0.1), headlightMat, 0, 1.13, -0.82, 0, 0, 0, false);
          addPart(new THREE.BoxGeometry(0.68, 0.15, 0.52), trimMat, 0.18, 1.22, -0.08);
          addPart(new THREE.BoxGeometry(0.24, 0.11, 0.82), jerryCanMat, -0.44, 1.2, -0.16);
        }
      }

      steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 18), trimMat);
      steeringWheel.position.set(-0.44, 0.62, -0.62);
      steeringWheel.rotation.x = 0.4;
      chassisGroup.add(steeringWheel);
      cockpit = createCockpitCluster(w, 0.48, -0.84, -0.44);
      chassisGroup.add(cockpit.group);
    } else if (ap.style === 'suv') {
      // Lower mud-splashed rocker skirt + boxy overland wagon hull
      addPart(new THREE.BoxGeometry(w + 0.01, 0.22, l * 0.99), lowerMudMat, 0, -0.06, 0);
      addPart(new THREE.BoxGeometry(w, 0.48, l), paintMat, 0, 0.24, 0);
      addPart(new THREE.BoxGeometry(w * 0.92, 0.1, 1.22), paintMat, 0, 0.52, -1.42, 0, 0, 0, true, 'hood');
      addPart(new THREE.BoxGeometry(w * 0.92, 0.72, 2.75), paintMat, 0, 0.82, 0.38);
      // Contrast white/cream alpine roof cap
      addPart(new THREE.BoxGeometry(w * 0.94, 0.09, 2.8), new THREE.MeshStandardMaterial({ color: 0xded9cf, roughness: 0.52 }), 0, 1.22, 0.38, 0, 0, 0, true, 'roof');
      // Pinstripe accent
      addPart(new THREE.BoxGeometry(w + 0.02, 0.08, l * 0.92), new THREE.MeshStandardMaterial({ color: ap.accentColor, roughness: 0.45 }), 0, 0.28, 0);
      // Windows
      addPart(new THREE.BoxGeometry(w * 0.84, 0.52, 0.05), glassMat, 0, 0.82, -1.01, -0.22, 0, 0, false);
      addPart(new THREE.BoxGeometry(w * 0.84, 0.48, 0.05), glassMat, 0, 0.82, 1.77, 0, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.46, 2.38), glassMat, -w * 0.465, 0.82, 0.38, 0, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.46, 2.38), glassMat, w * 0.465, 0.82, 0.38, 0, 0, 0, false);
      // Door handles & rear ladder
      for (const s of [-1, 1]) {
        const doorZ: BodyZoneId = s < 0 ? 'leftDoor' : 'rightDoor';
        addPart(new THREE.BoxGeometry(0.04, 0.05, 0.2), chromeMat, s * (w * 0.51), 0.42, -0.1, 0, 0, 0, true, doorZ);
        addPart(new THREE.BoxGeometry(0.04, 0.05, 0.2), chromeMat, s * (w * 0.51), 0.42, 0.65, 0, 0, 0, true, doorZ);
      }
      addScuffDecal('hood', w * 0.68, 0.88, 0, 0.585, -1.42, -Math.PI / 2, 0, 0);
      addScuffDecal('roof', w * 0.7, 1.85, 0, 1.275, 0.38, -Math.PI / 2, 0, 0);
      addScuffDecal('leftDoor', 1.4, 0.48, -w * 0.512, 0.24, 0.2, 0, -Math.PI / 2, 0);
      addScuffDecal('rightDoor', 1.4, 0.48, w * 0.512, 0.24, 0.2, 0, Math.PI / 2, 0);
      addPart(new THREE.BoxGeometry(w * 0.54, 0.28, 0.08), chromeMat, 0, 0.26, -l * 0.5 - 0.01);
      for (let gx = -0.35; gx <= 0.35; gx += 0.14) {
        addPart(new THREE.BoxGeometry(0.03, 0.24, 0.09), trimMat, gx, 0.26, -l * 0.5 - 0.02);
      }
      // Rear ladder & mounted spare tire
      addPart(new THREE.BoxGeometry(0.05, 0.92, 0.08), accentMat, 0.54, 0.72, l * 0.5 + 0.08);
      addPart(new THREE.BoxGeometry(0.05, 0.92, 0.08), accentMat, 0.78, 0.72, l * 0.5 + 0.08);
      const spare = new THREE.Mesh(
        new THREE.CylinderGeometry(0.39, 0.39, 0.26, 18),
        new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.92 }),
      );
      spare.position.set(-0.1, 0.52, l * 0.5 + 0.14);
      spare.rotation.x = Math.PI / 2;
      spare.castShadow = true;
      chassisGroup.add(spare);
      // Snorkel + exhaust
      addPart(new THREE.CylinderGeometry(0.045, 0.05, 1.0, 8), trimMat, w * 0.48, 0.72, -0.9);
      addPart(new THREE.CylinderGeometry(0.045, 0.045, 0.54, 8), chromeMat, -w * 0.32, -0.18, l * 0.48, Math.PI / 2, -0.2, 0);

      if (cust.roofAccessory !== 'none') {
        addPart(new THREE.BoxGeometry(w * 0.8, 0.07, 2.15), trimMat, 0, 1.32, 0.35);
        if (cust.roofAccessory === 'expedition') {
          addPart(new THREE.BoxGeometry(0.82, 0.2, 0.95), accentMat, -0.2, 1.44, 0.55);
          addPart(new THREE.BoxGeometry(0.22, 0.16, 0.44), jerryCanMat, 0.48, 1.42, 0.55);
          addPart(new THREE.BoxGeometry(w * 0.68, 0.06, 0.09), headlightMat, 0, 1.29, -0.78, 0, 0, 0, false);
        }
      }

      steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 18), trimMat);
      steeringWheel.position.set(-0.43, 0.65, -0.58);
      steeringWheel.rotation.x = 0.4;
      chassisGroup.add(steeringWheel);
      cockpit = createCockpitCluster(w, 0.5, -0.78, -0.43);
      chassisGroup.add(cockpit.group);
    } else {
      // Heavy 6x6 Expedition Truck
      addPart(new THREE.BoxGeometry(w + 0.01, 0.34, 2.22), lowerMudMat, 0, 0.14, -1.96);
      addPart(new THREE.BoxGeometry(w, 1.08, 2.2), paintMat, 0, 0.82, -1.96);
      // Armored front grille & intake vents
      addPart(new THREE.BoxGeometry(w * 0.9, 0.48, 0.1), trimMat, 0, 0.38, -3.08, 0, 0, 0, true, 'hood');
      for (let gy = -0.14; gy <= 0.14; gy += 0.07) {
        addPart(new THREE.BoxGeometry(w * 0.72, 0.03, 0.12), metalMat, 0, 0.38 + gy, -3.09, 0, 0, 0, true, 'hood');
      }
      // Cab windows
      addPart(new THREE.BoxGeometry(w * 0.88, 0.58, 0.05), glassMat, 0, 0.96, -3.06, -0.06, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.52, 1.32), glassMat, -w * 0.505, 0.96, -2.18, 0, 0, 0, false);
      addPart(new THREE.BoxGeometry(0.05, 0.52, 1.32), glassMat, w * 0.505, 0.96, -2.18, 0, 0, 0, false);
      // Door handles & grab steps
      for (const s of [-1, 1]) {
        const doorZ: BodyZoneId = s < 0 ? 'leftDoor' : 'rightDoor';
        const sideZ: BodyZoneId = s < 0 ? 'leftSide' : 'rightSide';
        addPart(new THREE.BoxGeometry(0.05, 0.06, 0.24), chromeMat, s * (w * 0.51), 0.62, -1.85, 0, 0, 0, true, doorZ);
        addPart(new THREE.BoxGeometry(0.08, 0.42, 0.14), accentMat, s * (w * 0.5), 0.05, -2.25, 0, 0, 0, true, sideZ);
      }
      addScuffDecal('hood', w * 0.76, 0.58, 0, 0.42, -3.14, 0, Math.PI, 0);
      addScuffDecal('roof', w * 0.76, 1.5, 0, 1.38, -1.96, -Math.PI / 2, 0, 0);
      addScuffDecal('leftDoor', 1.35, 0.64, -w * 0.512, 0.48, -1.96, 0, -Math.PI / 2, 0);
      addScuffDecal('rightDoor', 1.35, 0.64, w * 0.512, 0.48, -1.96, 0, Math.PI / 2, 0);
      // Twin vertical exhaust stacks behind cab
      addPart(new THREE.CylinderGeometry(0.06, 0.065, 1.72, 10), chromeMat, -w * 0.46, 1.05, -0.78);
      addPart(new THREE.CylinderGeometry(0.06, 0.065, 1.72, 10), chromeMat, w * 0.46, 1.05, -0.78);
      // Flatbed, heavy timber expedition habitat crate, strapping, storage lockers & jerry cans
      addPart(new THREE.BoxGeometry(w * 1.02, 0.22, 3.8), trimMat, 0, 0.16, 1.18);
      addPart(new THREE.BoxGeometry(w * 0.92, 1.18, 2.6), woodMat, 0, 0.86, 1.38);
      addPart(new THREE.BoxGeometry(w * 0.95, 0.08, 2.64), accentMat, 0, 1.46, 1.38);
      addPart(new THREE.BoxGeometry(w * 0.95, 0.08, 2.64), accentMat, 0, 0.42, 1.38);
      addPart(new THREE.BoxGeometry(0.32, 0.46, 1.25), accentMat, -w * 0.36, -0.18, -0.22);
      addPart(new THREE.BoxGeometry(0.32, 0.46, 1.25), accentMat, w * 0.36, -0.18, -0.22);
      addPart(new THREE.BoxGeometry(0.28, 0.42, 0.36), jerryCanMat, -0.75, 0.56, -0.42);
      addPart(new THREE.BoxGeometry(0.28, 0.42, 0.36), jerryCanMat, 0.75, 0.56, -0.42);
      const spare = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.52, 0.36, 18),
        new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.92 }),
      );
      spare.position.set(0, 0.84, 2.92);
      spare.rotation.x = Math.PI / 2;
      spare.castShadow = true;
      chassisGroup.add(spare);

      if (cust.roofAccessory !== 'none') {
        addPart(new THREE.BoxGeometry(w * 0.82, 0.08, 1.65), trimMat, 0, 1.39, -1.94);
        if (cust.roofAccessory === 'expedition') {
          addPart(new THREE.BoxGeometry(w * 0.74, 0.09, 0.1), headlightMat, 0, 1.4, -2.78, 0, 0, 0, false);
          addPart(new THREE.BoxGeometry(0.95, 0.22, 0.72), accentMat, 0, 1.54, -1.8);
        }
      }

      steeringWheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 18), trimMat);
      steeringWheel.position.set(-0.52, 0.88, -2.42);
      steeringWheel.rotation.x = 0.52;
      chassisGroup.add(steeringWheel);
      cockpit = createCockpitCluster(w, 0.72, -2.75, -0.52);
      chassisGroup.add(cockpit.group);
    }

    // Customizable front bumper options (registered for localized front impact deformation!)
    addPart(new THREE.BoxGeometry(w * 1.02, 0.24, 0.26), accentMat, 0, -0.05, -l * 0.5 - 0.06, 0, 0, 0, true, 'frontBumper');
    if (cust.bumperStyle === 'bullbar' || cust.bumperStyle === 'heavy') {
      addPart(new THREE.BoxGeometry(w * 0.62, 0.36, 0.08), accentMat, 0, 0.22, -l * 0.5 - 0.16, 0, 0, 0, true, 'frontBumper');
      addPart(new THREE.BoxGeometry(0.32, 0.14, 0.18), metalMat, 0, 0.04, -l * 0.5 - 0.18, 0, 0, 0, true, 'frontBumper');
      // Red tow shackles
      addPart(new THREE.BoxGeometry(0.08, 0.12, 0.08), jerryCanMat, -0.45, -0.08, -l * 0.5 - 0.22, 0, 0, 0, true, 'frontBumper');
      addPart(new THREE.BoxGeometry(0.08, 0.12, 0.08), jerryCanMat, 0.45, -0.08, -l * 0.5 - 0.22, 0, 0, 0, true, 'frontBumper');
    }
    if (cust.bumperStyle === 'heavy') {
      addPart(new THREE.BoxGeometry(w * 1.04, 0.42, 0.08), trimMat, 0, 0.26, -l * 0.5 - 0.19, 0, 0, 0, true, 'frontBumper');
      addPart(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), accentMat, -w * 0.45, 0.32, -l * 0.5 - 0.16, 0, 0, 0, true, 'frontBumper');
      addPart(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), accentMat, w * 0.45, 0.32, -l * 0.5 - 0.16, 0, 0, 0, true, 'frontBumper');
    }
    addPart(new THREE.BoxGeometry(w * 1.02, 0.2, 0.22), accentMat, 0, -0.08, l * 0.5 + 0.04, 0, 0, 0, true, 'rearBumper');
    addScuffDecal('frontBumper', w * 0.72, 0.26, 0, -0.03, -l * 0.5 - 0.2, 0, Math.PI, 0);
    addScuffDecal('rearBumper', w * 0.72, 0.22, 0, -0.06, l * 0.5 + 0.16, 0, 0, 0);

    // Side mirrors with mounting stalks
    const mirrorZ = ap.style === 'truck6x6' ? -2.45 : -0.78;
    const mirrorY = ap.style === 'truck6x6' ? 0.95 : 0.65;
    for (const s of [-1, 1]) {
      const mZone: BodyZoneId = s < 0 ? 'leftMirror' : 'rightMirror';
      addPart(new THREE.BoxGeometry(0.18, 0.14, 0.09), trimMat, s * (w * 0.58), mirrorY, mirrorZ, 0, 0, 0, true, mZone);
      addPart(new THREE.BoxGeometry(0.14, 0.04, 0.04), accentMat, s * (w * 0.5), mirrorY - 0.02, mirrorZ, 0, 0, 0, true, mZone);
    }

    // Headlights (independent L/R materials!), working SpotLights, turn indicators, brake & reverse lights
    const hlY = 0.22;
    addPart(new THREE.BoxGeometry(0.32, 0.16, 0.07), hlLeftMat, -w * 0.35, hlY, -l * 0.5 - 0.02, 0, 0, 0, false, 'headlightLeft');
    addPart(new THREE.BoxGeometry(0.32, 0.16, 0.07), hlRightMat, w * 0.35, hlY, -l * 0.5 - 0.02, 0, 0, 0, false, 'headlightRight');

    // Turn indicator amber corner lenses
    addPart(new THREE.BoxGeometry(0.12, 0.12, 0.08), leftBlinkMat, -w * 0.46, hlY, -l * 0.5 - 0.01, 0, 0, 0, false);
    addPart(new THREE.BoxGeometry(0.12, 0.12, 0.08), rightBlinkMat, w * 0.46, hlY, -l * 0.5 - 0.01, 0, 0, 0, false);
    addPart(new THREE.BoxGeometry(0.1, 0.1, 0.07), leftBlinkMat, -w * 0.46, hlY - 0.02, l * 0.5 + 0.01, 0, 0, 0, false);
    addPart(new THREE.BoxGeometry(0.1, 0.1, 0.07), rightBlinkMat, w * 0.46, hlY - 0.02, l * 0.5 + 0.01, 0, 0, 0, false);

    // Working forward headlight cones (active at sunset/night or manual H toggle)
    const headlights: THREE.SpotLight[] = [];
    for (const s of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff1cc, 0, 68, Math.PI * 0.24, 0.55, 1.35);
      spot.position.set(s * w * 0.34, hlY + 0.08, -l * 0.5 - 0.15);
      spot.target.position.set(s * w * 0.25, -0.5, -l * 0.5 - 24);
      spot.castShadow = false;
      chassisGroup.add(spot);
      chassisGroup.add(spot.target);
      headlights.push(spot);
    }

    // Brake & reverse lights (independent L/R taillight materials!)
    addPart(new THREE.BoxGeometry(0.28, 0.18, 0.06), tlLeftMat, -w * 0.36, hlY, l * 0.5 + 0.01, 0, 0, 0, false, 'taillightLeft');
    addPart(new THREE.BoxGeometry(0.28, 0.18, 0.06), tlRightMat, w * 0.36, hlY, l * 0.5 + 0.01, 0, 0, 0, false, 'taillightRight');
    addPart(new THREE.BoxGeometry(0.16, 0.08, 0.06), reverseLightMat, -w * 0.36, hlY - 0.14, l * 0.5 + 0.01, 0, 0, 0, false);
    addPart(new THREE.BoxGeometry(0.16, 0.08, 0.06), reverseLightMat, w * 0.36, hlY - 0.14, l * 0.5 + 0.01, 0, 0, 0, false);

    // Wheel arch fender flares mapped to front/rear left/right fender zones
    const flareMat = new THREE.MeshStandardMaterial({ color: 0x1e2022, roughness: 0.85, metalness: 0.15 });
    for (const wc of config.wheels) {
      const sign = wc.isLeft ? -1 : 1;
      const fZone: BodyZoneId = wc.axleIndex === 0
        ? (wc.isLeft ? 'frontLeftFender' : 'frontRightFender')
        : (wc.isLeft ? 'rearLeftFender' : 'rearRightFender');
      addPart(new THREE.BoxGeometry(0.14, 0.12, wc.radius * 2.15), flareMat, sign * (w * 0.49), wc.localY + wc.radius + 0.14, wc.localZ, 0, 0, 0, true, fZone);
    }

    // Wheels & tires with customization (Steel / Alloy / Beadlock, AT / MT / Rock Crawler)
    const tireTextures = getTireTextures(cust.tireType);
    const tireMat = new THREE.MeshStandardMaterial({
      map: tireTextures.map,
      bumpMap: tireTextures.bump,
      bumpScale: cust.tireType === 'rock_crawler' ? 0.065 : cust.tireType === 'mud_terrain' ? 0.05 : 0.03,
      roughness: 0.88,
      metalness: 0.04,
    });
    const rimColor =
      cust.wheelStyle === 'steel' ? 0x26292e : cust.wheelStyle === 'beadlock' ? 0x3b3f44 : 0x9aa0a6;
    const rimMat = new THREE.MeshStandardMaterial({
      color: rimColor,
      metalness: cust.wheelStyle === 'steel' ? 0.55 : 0.86,
      roughness: cust.wheelStyle === 'steel' ? 0.52 : 0.28,
    });
    const beadlockMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.55, roughness: 0.38 });
    const rotorMat = new THREE.MeshStandardMaterial({ color: 0x777d84, metalness: 0.88, roughness: 0.28 });
    const caliperMat = new THREE.MeshStandardMaterial({ color: 0xb83324, metalness: 0.35, roughness: 0.45 });
    const springMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.45, roughness: 0.38 });

    const wheels: WheelVisualRig[] = [];
    for (const wc of config.wheels) {
      const pivot = new THREE.Group();
      pivot.position.set(wc.localX, wc.localY - wc.restLength * 0.65, wc.localZ);

      const spinGroup = new THREE.Group();
      pivot.add(spinGroup);

      const tireGeo = new THREE.CylinderGeometry(wc.radius, wc.radius, wc.width, 24, 1);
      tireGeo.rotateZ(Math.PI / 2);
      const tireMesh = new THREE.Mesh(tireGeo, tireMat);
      tireMesh.castShadow = true;
      tireMesh.receiveShadow = true;
      spinGroup.add(tireMesh);

      const rimR = wc.radius * 0.56;
      const rimGeo = new THREE.CylinderGeometry(rimR, rimR, wc.width + 0.02, 16);
      rimGeo.rotateZ(Math.PI / 2);
      spinGroup.add(new THREE.Mesh(rimGeo, rimMat));

      const sign = wc.isLeft ? -1 : 1;
      const spokeCount = cust.wheelStyle === 'steel' ? 8 : cust.wheelStyle === 'alloy' ? 6 : 5;
      for (let s = 0; s < spokeCount; s++) {
        const angle = (s / spokeCount) * Math.PI * 2;
        const spoke = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, rimR * 0.86, cust.wheelStyle === 'steel' ? 0.08 : 0.055),
          cust.wheelStyle === 'steel' ? rimMat : metalMat,
        );
        spoke.position.set(
          sign * (wc.width * 0.52),
          Math.cos(angle) * (rimR * 0.42),
          Math.sin(angle) * (rimR * 0.42),
        );
        spoke.rotation.x = angle;
        spinGroup.add(spoke);
      }

      if (cust.wheelStyle === 'beadlock') {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.94, 0.026, 8, 20), beadlockMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = sign * (wc.width * 0.525);
        spinGroup.add(ring);
      }

      const hubCap = new THREE.Mesh(
        new THREE.CylinderGeometry(wc.radius * 0.16, wc.radius * 0.18, 0.08, 10),
        metalMat,
      );
      hubCap.rotation.z = Math.PI / 2;
      hubCap.position.x = sign * (wc.width * 0.53);
      spinGroup.add(hubCap);

      const rotor = new THREE.Mesh(
        new THREE.CylinderGeometry(wc.radius * 0.42, wc.radius * 0.42, 0.04, 14),
        rotorMat,
      );
      rotor.rotation.z = Math.PI / 2;
      rotor.position.x = -sign * (wc.width * 0.34);
      pivot.add(rotor);

      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.1), caliperMat);
      caliper.position.set(-sign * (wc.width * 0.32), wc.radius * 0.14, 0.14);
      pivot.add(caliper);

      root.add(pivot);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 1.0, 8), springMat);
      root.add(strut);

      wheels.push({
        pivot,
        spinGroup,
        strut,
        tireMesh,
        mountLocal: new THREE.Vector3(wc.localX * 0.82, wc.localY + 0.18, wc.localZ),
      });
    }

    let debugLines: THREE.LineSegments | null = null;
    if (includeDebugLines) {
      const positions = new Float32Array(config.wheels.length * 2 * 3);
      const colors = new Float32Array(config.wheels.length * 2 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 });
      debugLines = new THREE.LineSegments(geo, mat);
      debugLines.visible = false;
      debugLines.frustumCulled = false;
      root.add(debugLines);
    }

    return {
      root,
      chassisGroup,
      wheels,
      steeringWheel,
      paintMat,
      lowerMudMat,
      headlightMat,
      headlights,
      brakeLightMat,
      reverseLightMat,
      leftBlinkMat,
      rightBlinkMat,
      cockpit,
      debugLines,
      damageParts: {
        zones,
        scuffDecals,
        hlLeftMat,
        hlRightMat,
        tlLeftMat,
        tlRightMat,
      },
    };
  }
}
