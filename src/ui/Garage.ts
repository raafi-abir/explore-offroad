import {
  PAINT_SWATCHES,
  type BumperStyle,
  type RoofAccessory,
  type TireType,
  type VehicleCustomization,
  type VehicleId,
  type WheelStyle,
} from '../config/GameConfig';
import { VEHICLE_CONFIGS, VEHICLE_ORDER } from '../vehicles/VehicleConfig';
import {
  PRESSURE_PRESET_LABELS,
  PRESSURE_PRESET_ORDER,
  TIRE_ORDER,
  TIRE_PROFILES,
  VEHICLE_TIRE_SPECS,
  type PressurePresetId,
} from '../vehicles/TireConfig';
import {
  computeUpgradeEffects,
  getNextUpgradeCost,
  UPGRADE_CATALOG,
  UPGRADE_ORDER,
  type UpgradeCategory,
  type VehicleBuildState,
} from '../vehicles/UpgradeSystem';
import type { DamageSnapshot } from '../vehicles/VehicleDamage';
import { buildWinchConfig } from '../vehicles/WinchSystem';

export interface RecoveryEquipmentSnapshot {
  maxPullKN: number;
  cableMaxLenM: number;
  cableCondition: number;
  cableBroken: boolean;
  motorCondition: number;
  boardsAvailable: number;
  boardsMax: number;
}

export interface GarageCallbacks {
  onSelectPreview: (id: VehicleId) => void;
  onCustomizationChange: (id: VehicleId, cust: VehicleCustomization) => void;
  onSelectOrBuyTire: (id: VehicleId, tireType: TireType) => void;
  onSetAxlePsi: (id: VehicleId, axleIndex: number, psi: number) => void;
  onApplyPressurePreset: (id: VehicleId, presetId: PressurePresetId) => void;
  onBuyUpgrade: (id: VehicleId, category: UpgradeCategory) => void;
  onRepairVehicle: (id: VehicleId) => void;
  onConfirmAndDrive: (id: VehicleId) => void;
  onBack: () => void;
}

type GarageTab = 'specs' | 'tires' | 'upgrades' | 'condition' | 'customize' | 'compare';

export class Garage {
  public readonly el: HTMLDivElement;
  private selectedId: VehicleId = 'pickup';
  private activeVehicleId: VehicleId = 'pickup';
  private activeTab: GarageTab = 'specs';
  private customizations!: Record<VehicleId, VehicleCustomization>;
  private builds!: Record<VehicleId, VehicleBuildState>;
  private damageSnapshots: Partial<Record<VehicleId, DamageSnapshot>> = {};
  private recoverySnapshots: Partial<Record<VehicleId, RecoveryEquipmentSnapshot>> = {};
  private credits = 0;
  private creditsEl: HTMLElement;
  private specContainer: HTMLElement;
  private vehicleList: HTMLElement;

  constructor(private readonly callbacks: GarageCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-8 pointer-events-none';
    this.el.style.display = 'none';
    this.el.innerHTML = `
      <div class="flex items-center justify-between">
        <div>
          <h2 class="font-display text-4xl font-bold tracking-wide text-[#f2f0ec]">Garage</h2>
          <p class="text-xs text-[#f2f0ec]/60">Drag to rotate preview · Scroll to zoom</p>
        </div>
        <div class="flex items-center gap-2.5 pointer-events-auto">
          <div class="px-3 py-1.5 rounded bg-[#101215]/88 border border-white/14 text-xs">
            <span class="text-[#f2f0ec]/55 mr-1.5">Credits</span>
            <span id="gar-credits" class="font-mono-num font-bold text-[#f59e0b]">0 CR</span>
          </div>
          <button id="gar-back" class="sim-btn sim-btn-ghost">Back</button>
        </div>
      </div>

      <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div id="gar-vehicles" class="pointer-events-auto flex items-center gap-2 flex-wrap"></div>
        <div id="gar-specs" class="pointer-events-auto sim-surface rounded-md p-5 w-full lg:w-[508px] max-h-[80vh] overflow-y-auto"></div>
      </div>
    `;

    this.creditsEl = this.el.querySelector('#gar-credits')!;
    this.vehicleList = this.el.querySelector('#gar-vehicles')!;
    this.specContainer = this.el.querySelector('#gar-specs')!;
    this.el.querySelector('#gar-back')!.addEventListener('click', callbacks.onBack);
  }

  open(
    previewId: VehicleId,
    activeId: VehicleId,
    customizations: Record<VehicleId, VehicleCustomization>,
    builds: Record<VehicleId, VehicleBuildState>,
    damageSnapshots: Partial<Record<VehicleId, DamageSnapshot>> = {},
    credits = 0,
    recoverySnapshots: Partial<Record<VehicleId, RecoveryEquipmentSnapshot>> = {},
  ): void {
    this.selectedId = previewId;
    this.activeVehicleId = activeId;
    this.customizations = customizations;
    this.builds = builds;
    this.damageSnapshots = damageSnapshots;
    this.recoverySnapshots = recoverySnapshots;
    this.credits = credits;
    this.el.style.display = 'flex';
    this.render();
  }

  updateCondition(
    damageSnapshots: Partial<Record<VehicleId, DamageSnapshot>>,
    credits: number,
    recoverySnapshots: Partial<Record<VehicleId, RecoveryEquipmentSnapshot>> = {},
  ): void {
    this.damageSnapshots = damageSnapshots;
    this.recoverySnapshots = recoverySnapshots;
    this.credits = credits;
    this.render();
  }

  updateBuild(
    builds: Record<VehicleId, VehicleBuildState>,
    credits: number,
    damageSnapshots?: Partial<Record<VehicleId, DamageSnapshot>>,
    recoverySnapshots?: Partial<Record<VehicleId, RecoveryEquipmentSnapshot>>,
  ): void {
    this.builds = builds;
    this.credits = credits;
    if (damageSnapshots) this.damageSnapshots = damageSnapshots;
    if (recoverySnapshots) this.recoverySnapshots = recoverySnapshots;
    this.render();
  }

  private renderBar(label: string, val: number, tag = ''): string {
    const pct = Math.round(Math.max(0, Math.min(1, val)) * 100);
    const col = pct <= 35 ? '#ef4444' : pct <= 70 ? '#f59e0b' : '#22c55e';
    return `
      <div>
        <div class="flex justify-between text-[10px] leading-tight mb-0.5">
          <span class="text-[#f2f0ec]/75">${label}${tag ? ` <span class="text-[#f87171] font-semibold">${tag}</span>` : ''}</span>
          <span class="font-mono-num text-[#f2f0ec]/85">${pct}%</span>
        </div>
        <div class="h-1.5 w-full bg-white/12 rounded overflow-hidden">
          <div class="h-full" style="width:${pct}%;background:${col}"></div>
        </div>
      </div>
    `;
  }

  private renderRatingBar(label: string, val: number): string {
    const pct = Math.round(Math.max(0, Math.min(100, val)));
    return `
      <div class="flex items-center gap-1.5 text-[10px]">
        <span class="text-[#f2f0ec]/55 w-7">${label}</span>
        <div class="h-1 flex-1 bg-white/10 rounded overflow-hidden">
          <div class="h-full bg-[#f59e0b]" style="width:${pct}%"></div>
        </div>
        <span class="font-mono-num text-[#f2f0ec]/70 w-6 text-right">${pct}</span>
      </div>
    `;
  }

  private render(): void {
    this.creditsEl.textContent = `${this.credits.toLocaleString()} CR`;

    this.vehicleList.innerHTML = '';
    for (const id of VEHICLE_ORDER) {
      const cfg = VEHICLE_CONFIGS[id];
      const active = id === this.selectedId;
      const snap = this.damageSnapshots[id];
      const condPct = snap ? Math.round(snap.overallCondition * 100) : 100;
      const btn = document.createElement('button');
      btn.className = `px-4 py-3 rounded-md text-left cursor-pointer transition-colors border ${
        active
          ? 'bg-[#d97706] border-[#f59e0b] text-[#0e1012]'
          : 'bg-[#101215]/88 border-white/14 text-[#f2f0ec] hover:border-white/30'
      }`;
      btn.innerHTML = `
        <div class="text-sm font-bold leading-tight whitespace-nowrap">${cfg.name}</div>
        <div class="text-xs mt-0.5 ${active ? 'text-[#0e1012]/75' : 'text-[#f2f0ec]/55'} whitespace-nowrap">${cfg.drivetrainLabel} · ${cfg.wheels.length}W${condPct < 100 ? ` · ${condPct}%` : ''}</div>
      `;
      btn.addEventListener('click', () => {
        this.selectedId = id;
        this.render();
        this.callbacks.onSelectPreview(id);
      });
      this.vehicleList.appendChild(btn);
    }

    const c = VEHICLE_CONFIGS[this.selectedId];
    const cust = this.customizations[this.selectedId];
    const build = this.builds[this.selectedId];
    const fx = computeUpgradeEffects(this.selectedId, build);
    const tireSpec = VEHICLE_TIRE_SPECS[this.selectedId];
    const equippedTire = TIRE_PROFILES[build.tireType];
    const liveMassKg = Math.round(c.massKg + fx.addedMassKg);
    const liveTorqueNm = Math.round(c.peakTorqueNm * fx.engineTorqueScale);
    const livePowerHp = Math.round(c.powerHp * fx.engineTorqueScale);
    const liveSpringKNm = ((c.wheels[0].springStiffness * fx.suspStiffnessScale) / 1000).toFixed(1);

    let tabBody = '';
    if (this.activeTab === 'specs') {
      const travelCm = Math.round((c.wheels[0].maxCompression + c.wheels[0].maxExtension) * 100);
      const groundCm = Math.round(c.appearance.groundClearance * 100);
      const totalUpgrades = UPGRADE_ORDER.reduce((sum, k) => sum + (build.upgrades[k] ?? 0), 0);
      const maxUpgrades = UPGRADE_ORDER.reduce((sum, k) => sum + UPGRADE_CATALOG[this.selectedId][k].maxLevel, 0);
      tabBody = `
        <p class="text-xs leading-relaxed text-[#f2f0ec]/70 mb-4">${c.description}</p>
        <div class="grid grid-cols-3 gap-x-4 gap-y-3 py-3 border-y border-white/10 text-xs mb-4">
          <div><div class="text-[#f2f0ec]/50">Weight</div><div class="font-mono-num font-semibold mt-0.5">${liveMassKg.toLocaleString()} kg${fx.addedMassKg > 0 ? ` <span class="text-[#f59e0b]/80 text-[10px]">+${fx.addedMassKg}</span>` : ''}</div></div>
          <div><div class="text-[#f2f0ec]/50">Peak Torque</div><div class="font-mono-num font-semibold mt-0.5">${liveTorqueNm} N·m</div></div>
          <div><div class="text-[#f2f0ec]/50">Drivetrain</div><div class="font-mono-num font-semibold mt-0.5">${c.drivetrainLabel} (${c.wheels.length}×${c.wheels.length})</div></div>
          <div><div class="text-[#f2f0ec]/50">Clearance</div><div class="font-mono-num font-semibold mt-0.5">${groundCm} cm</div></div>
          <div><div class="text-[#f2f0ec]/50">Susp. Travel</div><div class="font-mono-num font-semibold mt-0.5">${travelCm} cm</div></div>
          <div><div class="text-[#f2f0ec]/50">Spring Rate</div><div class="font-mono-num font-semibold mt-0.5">${liveSpringKNm} kN/m</div></div>
          <div><div class="text-[#f2f0ec]/50">Tire Setup</div><div class="font-mono-num font-semibold mt-0.5">${equippedTire.shortLabel} · ${build.axlePsi.join('/')} PSI</div></div>
          <div><div class="text-[#f2f0ec]/50">Snorkel</div><div class="font-mono-num font-semibold mt-0.5">${fx.snorkelLiftM > 0 ? `+${Math.round(fx.snorkelLiftM * 100)} cm` : 'Stock'}</div></div>
          <div><div class="text-[#f2f0ec]/50">Upgrades</div><div class="font-mono-num font-semibold mt-0.5">${totalUpgrades} / ${maxUpgrades}</div></div>
        </div>
      `;
    } else if (this.activeTab === 'tires') {
      const snap = this.damageSnapshots[this.selectedId];
      const wheelsDmg = snap?.wheels ?? c.wheels.map((w) => ({ id: w.id, tireHealth: 1, suspensionHealth: 1, punctured: false, blownOut: false }));
      const hasTireDamage = wheelsDmg.some((w) => w.tireHealth < 0.99 || w.punctured || w.blownOut);

      tabBody = `
        <div class="space-y-3 py-2.5 border-y border-white/10 mb-4 text-xs">
          <div class="space-y-2">
            ${TIRE_ORDER.map((tireId) => {
              const profile = TIRE_PROFILES[tireId];
              const equipped = build.tireType === tireId;
              const owned = build.ownedTires.includes(tireId);
              const affordable = this.credits >= profile.cost;
              const btnLabel = equipped ? 'Equipped' : owned ? 'Install (Free)' : `Buy & Install (${profile.cost} CR)`;
              const disabled = equipped || (!owned && !affordable);
              return `
                <div class="p-2.5 rounded border ${equipped ? 'bg-[#d97706]/12 border-[#f59e0b]/70' : 'bg-white/[0.03] border-white/10'}">
                  <div class="flex items-start justify-between gap-2 mb-1">
                    <div>
                      <div class="font-semibold text-[#f2f0ec] flex items-center gap-1.5">
                        ${profile.name}
                        ${equipped ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-[#f59e0b] text-[#0e1012] font-bold uppercase tracking-wide">Active</span>' : owned ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-white/14 text-[#f2f0ec]/80 uppercase tracking-wide">Owned</span>' : ''}
                      </div>
                      <div class="text-[10px] text-[#f2f0ec]/60 leading-snug mt-0.5">${profile.summary}</div>
                    </div>
                    <button data-buy-tire="${tireId}" class="shrink-0 px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors ${
                      equipped
                        ? 'bg-white/10 border-white/15 text-[#f2f0ec]/45 cursor-default'
                        : owned
                          ? 'bg-white/14 hover:bg-white/22 border-white/25 text-[#f2f0ec] cursor-pointer'
                          : affordable
                            ? 'bg-[#d97706] hover:bg-[#f59e0b] border-[#f59e0b] text-[#0e1012] cursor-pointer'
                            : 'bg-white/6 border-white/10 text-[#f2f0ec]/35 cursor-not-allowed'
                    }" ${disabled ? 'disabled' : ''}>${btnLabel}</button>
                  </div>
                  <div class="grid grid-cols-2 gap-x-3 gap-y-0.5 mt-1.5">
                    ${this.renderRatingBar('Dirt', profile.ratings.dirt)}
                    ${this.renderRatingBar('Mud', profile.ratings.mud)}
                    ${this.renderRatingBar('Rock', profile.ratings.rock)}
                    ${this.renderRatingBar('Eff', profile.ratings.efficiency)}
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="pt-2 border-t border-white/10">
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-[11px] font-semibold text-[#f2f0ec]/85">Tire Pressure (PSI)</span>
              <div class="flex gap-1">
                ${PRESSURE_PRESET_ORDER.map(
                  (presetId) => `<button data-psi-preset="${presetId}" class="px-2 py-0.5 rounded text-[10px] font-medium bg-white/8 hover:bg-white/16 border border-white/14 text-[#f2f0ec]/85 cursor-pointer">${PRESSURE_PRESET_LABELS[presetId]}</button>`,
                ).join('')}
              </div>
            </div>
            <div class="space-y-2">
              ${tireSpec.axleLabels
                .map((label, idx) => {
                  const val = build.axlePsi[idx] ?? tireSpec.defaultPsi;
                  return `
                    <div>
                      <div class="flex justify-between text-[10px] mb-0.5">
                        <span class="text-[#f2f0ec]/70">${label}</span>
                        <span data-psi-val="${idx}" class="font-mono-num font-semibold text-[#f59e0b]">${val} PSI <span class="text-[#f2f0ec]/40 font-normal">(${tireSpec.minPsi}–${tireSpec.maxPsi})</span></span>
                      </div>
                      <input type="range" data-psi-slider="${idx}" min="${tireSpec.minPsi}" max="${tireSpec.maxPsi}" step="1" value="${val}" class="w-full h-1.5 accent-[#f59e0b] cursor-pointer" />
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>

          <div class="pt-2 border-t border-white/10">
            <div class="flex items-center justify-between text-[10px] mb-1">
              <span class="text-[#f2f0ec]/55">Installed Tire Condition</span>
              ${hasTireDamage ? '<span class="text-[#f59e0b]">Swapping tires preserves damage</span>' : '<span class="text-[#4ade80]/80">All tires healthy</span>'}
            </div>
            <div class="grid ${wheelsDmg.length > 4 ? 'grid-cols-3' : 'grid-cols-4'} gap-1.5">
              ${wheelsDmg
                .map((w) => {
                  const pct = Math.round(w.tireHealth * 100);
                  const badge = w.blownOut ? 'BLOWN' : w.punctured ? 'FLAT' : `${pct}%`;
                  const tone = w.blownOut || w.punctured
                    ? 'border-[#ef4444]/60 text-[#f87171] bg-[#ef4444]/10'
                    : pct < 75
                      ? 'border-[#f59e0b]/50 text-[#f59e0b] bg-[#f59e0b]/10'
                      : 'border-white/12 text-[#f2f0ec]/75 bg-white/[0.03]';
                  return `<div class="px-1.5 py-1 rounded border text-[10px] flex justify-between font-mono-num ${tone}"><span>${w.id}</span><span>${badge}</span></div>`;
                })
                .join('')}
            </div>
          </div>
        </div>
      `;
    } else if (this.activeTab === 'upgrades') {
      const catalog = UPGRADE_CATALOG[this.selectedId];
      tabBody = `
        <div class="space-y-2 py-2.5 border-y border-white/10 mb-4 text-xs">
          ${UPGRADE_ORDER.map((cat) => {
            const meta = catalog[cat];
            const lvl = build.upgrades[cat] ?? 0;
            const maxed = lvl >= meta.maxLevel;
            const nextCost = getNextUpgradeCost(this.selectedId, build, cat);
            const affordable = nextCost !== null && this.credits >= nextCost;
            const nextBenefit = maxed ? meta.benefitLabels[meta.maxLevel - 1] : meta.benefitLabels[lvl];
            const pips = Array.from({ length: meta.maxLevel })
              .map((_, i) => `<span class="inline-block w-3.5 h-1.5 rounded-sm ${i < lvl ? 'bg-[#f59e0b]' : 'bg-white/14'}"></span>`)
              .join('');

            return `
              <div class="p-2.5 rounded border bg-white/[0.03] border-white/10 flex items-center justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="font-semibold text-[#f2f0ec] truncate">${meta.name}</span>
                    <div class="flex items-center gap-0.5 shrink-0">${pips}</div>
                    <span class="text-[10px] font-mono-num text-[#f2f0ec]/50">${lvl}/${meta.maxLevel}</span>
                  </div>
                  <div class="text-[10px] text-[#f2f0ec]/70 mt-0.5">
                    <span class="text-[#4ade80]/90">${maxed ? 'Active: ' : 'Next: '}${nextBenefit}</span>
                    <span class="text-[#f2f0ec]/40"> · ${meta.tradeOff}</span>
                  </div>
                </div>
                <button data-buy-upgrade="${cat}" class="shrink-0 px-2.5 py-1.5 rounded text-[11px] font-semibold border transition-colors ${
                  maxed
                    ? 'bg-white/8 border-white/12 text-[#f2f0ec]/40 cursor-default'
                    : affordable
                      ? 'bg-[#d97706] hover:bg-[#f59e0b] border-[#f59e0b] text-[#0e1012] cursor-pointer'
                      : 'bg-white/6 border-white/10 text-[#f2f0ec]/35 cursor-not-allowed'
                }" ${maxed || !affordable ? 'disabled' : ''}>
                  ${maxed ? 'Maxed' : `${nextCost} CR`}
                </button>
              </div>
            `;
          }).join('')}
          <div class="text-[10px] text-[#f2f0ec]/45 pt-1">
            Upgrades persist per vehicle and do not repair existing mechanical or tire damage.
          </div>
        </div>
      `;
    } else if (this.activeTab === 'condition') {
      const snap = this.damageSnapshots[this.selectedId];
      const overall = snap ? snap.overallCondition : 1;
      const bodyAvg = snap
        ? (
            snap.body.frontBumper +
            snap.body.rearBumper +
            snap.body.hood +
            snap.body.roof +
            snap.body.leftDoor +
            snap.body.rightDoor
          ) / 6
        : 1;
      const frontLights = snap ? Math.min(snap.body.headlightLeft, snap.body.headlightRight) : 1;
      const rearLights = snap ? Math.min(snap.body.taillightLeft, snap.body.taillightRight) : 1;
      const mech = snap?.mechanical ?? { engine: 1, transmission: 1, drivetrain: 1, steering: 1, electrical: 1, steeringBiasRad: 0 };
      const wheels = snap?.wheels ?? c.wheels.map((w) => ({ id: w.id, tireHealth: 1, suspensionHealth: 1, punctured: false, blownOut: false }));
      const defaultWinch = buildWinchConfig(c);
      const winchMult = 1 + fx.winchLevel * (this.selectedId === 'truck6x6' ? 0.12 : 0.14);
      const rec = this.recoverySnapshots[this.selectedId] ?? {
        maxPullKN: (defaultWinch.maxPullForceN * winchMult) / 1000,
        cableMaxLenM: Math.round(defaultWinch.cableMaxLength * (1 + fx.winchLevel * 0.08)),
        cableCondition: 1,
        cableBroken: false,
        motorCondition: 1,
        boardsAvailable: 2,
        boardsMax: 2,
      };
      const winchWear = rec.cableBroken ? 0.35 : (1 - rec.cableCondition) * 0.25 + (1 - rec.motorCondition) * 0.2;
      const wear = 1 - overall;
      const needsRepair = wear > 0.004 || rec.cableBroken || rec.cableCondition < 0.99 || rec.motorCondition < 0.99;
      const repairCost = needsRepair ? Math.max(25, Math.round(((wear * 480 + winchWear * 180) / 5)) * 5) : 0;
      const pullDeg = Math.abs((mech.steeringBiasRad * 180) / Math.PI);
      const canPay = this.credits >= repairCost;

      tabBody = `
        <div class="py-2.5 border-y border-white/10 mb-4 space-y-2.5 text-xs">
          <div class="flex items-center justify-between">
            <span class="text-[#f2f0ec]/70 font-medium">Overall Integrity</span>
            <span class="font-mono-num font-bold ${overall < 0.5 ? 'text-[#f87171]' : overall < 0.85 ? 'text-[#f59e0b]' : 'text-[#4ade80]'}">${Math.round(overall * 100)}%</span>
          </div>
          <div class="grid grid-cols-2 gap-x-3 gap-y-2">
            ${this.renderBar('Engine', mech.engine)}
            ${this.renderBar('Drivetrain', (mech.transmission + mech.drivetrain) * 0.5)}
            ${this.renderBar('Steering', mech.steering, pullDeg > 1.2 ? `Pull ${pullDeg.toFixed(0)}°` : '')}
            ${this.renderBar('Body Panels', bodyAvg)}
            ${this.renderBar('Headlights', frontLights)}
            ${this.renderBar('Taillights', rearLights)}
            ${this.renderBar('Electrical', mech.electrical ?? 1)}
          </div>
          <div class="pt-1 border-t border-white/8">
            <div class="text-[10px] text-[#f2f0ec]/50 mb-1.5">Wheels &amp; Suspension (${wheels.length})</div>
            <div class="grid ${wheels.length > 4 ? 'grid-cols-3' : 'grid-cols-2'} gap-x-2.5 gap-y-2">
              ${wheels
                .map((w) => {
                  const tag = w.blownOut ? 'BLOWN' : w.punctured ? 'FLAT' : '';
                  const worst = Math.min(w.tireHealth, w.suspensionHealth);
                  return this.renderBar(`${w.id} T${Math.round(w.tireHealth * 100)}/S${Math.round(w.suspensionHealth * 100)}`, worst, tag);
                })
                .join('')}
            </div>
          </div>
          <div class="pt-1.5 border-t border-white/8">
            <div class="flex justify-between text-[10px] text-[#f2f0ec]/50 mb-1.5">
              <span>Recovery Equipment</span>
              <span class="font-mono-num text-[#f2f0ec]/75">${rec.maxPullKN.toFixed(1)} kN · ${rec.cableMaxLenM}m · Boards ${rec.boardsAvailable}/${rec.boardsMax}</span>
            </div>
            <div class="grid grid-cols-2 gap-x-3 gap-y-2">
              ${this.renderBar('Winch Cable', rec.cableCondition, rec.cableBroken ? 'BROKEN' : '')}
              ${this.renderBar('Winch Motor', rec.motorCondition)}
            </div>
          </div>
          <button id="gar-repair" class="sim-btn w-full min-h-[38px] text-xs font-semibold ${
            needsRepair
              ? 'bg-[#22c55e]/90 hover:bg-[#22c55e] text-[#0e1012] cursor-pointer'
              : 'bg-white/8 text-[#f2f0ec]/40 cursor-default'
          }" ${needsRepair ? '' : 'disabled'}>
            ${
              needsRepair
                ? canPay
                  ? `Repair Vehicle (${repairCost} cr · Bal ${this.credits})`
                  : 'Repair Vehicle (Field Patch — Free)'
                : 'Vehicle in Pristine Condition'
            }
          </button>
        </div>
      `;
    } else if (this.activeTab === 'customize') {
      tabBody = `
        <div class="space-y-3.5 py-2 border-y border-white/10 mb-4 text-xs">
          <div>
            <div class="text-[#f2f0ec]/60 mb-1.5">Paint Finish</div>
            <div class="flex items-center gap-2 flex-wrap">
              ${PAINT_SWATCHES.map(
                (sw) => `<button data-paint="${sw.hex}" title="${sw.name}" class="w-7 h-7 rounded cursor-pointer border-2 ${cust.paintColor === sw.hex ? 'border-[#f59e0b] scale-110' : 'border-white/20'}" style="background:#${sw.hex.toString(16).padStart(6, '0')}"></button>`,
              ).join('')}
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <div class="text-[#f2f0ec]/60 mb-1">Wheel Style</div>
              <div class="flex gap-1">
                ${(['steel', 'alloy', 'beadlock'] as WheelStyle[])
                  .map(
                    (ws) => `<button data-ws="${ws}" class="px-2 py-1.5 rounded text-[11px] font-medium flex-1 cursor-pointer capitalize border ${cust.wheelStyle === ws ? 'bg-[#d97706] text-[#0e1012] border-[#f59e0b]' : 'bg-white/6 text-[#f2f0ec]/80 border-white/12'}">${ws}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <div>
              <div class="text-[#f2f0ec]/60 mb-1">Equipped Tires</div>
              <button id="gar-go-tires" class="w-full px-2.5 py-1.5 rounded text-[11px] font-medium flex items-center justify-between cursor-pointer border bg-white/6 hover:bg-white/12 text-[#f2f0ec]/85 border-white/14">
                <span>${equippedTire.shortLabel} · ${build.axlePsi.join('/')} PSI</span>
                <span class="text-[#f59e0b]">Tires →</span>
              </button>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <div class="text-[#f2f0ec]/60 mb-1">Roof Accessory</div>
              <div class="flex gap-1">
                ${([
                  ['none', 'None'],
                  ['rack', 'Rack'],
                  ['expedition', 'Full'],
                ] as Array<[RoofAccessory, string]>)
                  .map(
                    ([ra, lbl]) => `<button data-ra="${ra}" class="px-2 py-1.5 rounded text-[11px] font-medium flex-1 cursor-pointer border ${cust.roofAccessory === ra ? 'bg-[#d97706] text-[#0e1012] border-[#f59e0b]' : 'bg-white/6 text-[#f2f0ec]/80 border-white/12'}">${lbl}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <div>
              <div class="text-[#f2f0ec]/60 mb-1">Front Bumper</div>
              <div class="flex gap-1">
                ${([
                  ['standard', 'Stock'],
                  ['bullbar', 'Winch'],
                  ['heavy', 'Heavy'],
                ] as Array<[BumperStyle, string]>)
                  .map(
                    ([bs, lbl]) => `<button data-bs="${bs}" class="px-2 py-1.5 rounded text-[11px] font-medium flex-1 cursor-pointer border ${cust.bumperStyle === bs ? 'bg-[#d97706] text-[#0e1012] border-[#f59e0b]' : 'bg-white/6 text-[#f2f0ec]/80 border-white/12'}">${lbl}</button>`,
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </div>
      `;
    } else {
      const ref = VEHICLE_CONFIGS[this.activeVehicleId];
      const refFx = computeUpgradeEffects(this.activeVehicleId, this.builds[this.activeVehicleId]);
      const rows: Array<[string, string, string]> = [
        ['Power', `${livePowerHp} HP`, `${Math.round(ref.powerHp * refFx.engineTorqueScale)} HP`],
        ['Torque', `${liveTorqueNm} N·m`, `${Math.round(ref.peakTorqueNm * refFx.engineTorqueScale)} N·m`],
        ['Weight', `${liveMassKg} kg`, `${Math.round(ref.massKg + refFx.addedMassKg)} kg`],
        ['Wheels', `${c.wheels.length} (${c.drivetrainLabel})`, `${ref.wheels.length} (${ref.drivetrainLabel})`],
        ['Tires', `${equippedTire.shortLabel} (${build.axlePsi.join('/')})`, `${TIRE_PROFILES[this.builds[this.activeVehicleId].tireType].shortLabel} (${this.builds[this.activeVehicleId].axlePsi.join('/')})`],
        ['Clearance', `${Math.round(c.appearance.groundClearance * 100)} cm`, `${Math.round(ref.appearance.groundClearance * 100)} cm`],
      ];
      tabBody = `
        <div class="py-2 border-y border-white/10 mb-4 text-xs">
          <div class="grid grid-cols-3 text-[#f2f0ec]/50 pb-1.5 border-b border-white/10">
            <span>Metric</span>
            <span class="text-[#f59e0b] font-semibold">${c.name}</span>
            <span>${ref.name} (Active)</span>
          </div>
          ${rows
            .map(
              ([k, v1, v2]) => `
            <div class="grid grid-cols-3 py-1.5 border-b border-white/5 font-mono-num">
              <span class="text-[#f2f0ec]/65 font-sans">${k}</span>
              <span class="text-[#f2f0ec] font-semibold">${v1}</span>
              <span class="text-[#f2f0ec]/70">${v2}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      `;
    }

    const snap = this.damageSnapshots[this.selectedId];
    const dmgBadge = snap && snap.overallCondition < 0.995 ? ` · ${Math.round(snap.overallCondition * 100)}%` : '';

    this.specContainer.innerHTML = `
      <div class="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 class="font-display text-3xl font-bold leading-none text-[#f2f0ec]">${c.name}</h3>
          <div class="text-xs text-[#f2f0ec]/60 mt-1">${c.className} · ${c.drivetrainLabel}</div>
        </div>
        <span class="font-mono-num text-sm text-[#f59e0b] font-semibold">${livePowerHp} HP</span>
      </div>

      <div class="flex items-center gap-0.5 p-1 bg-white/6 rounded mb-3 text-[11px]">
        <button data-tab="specs" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'specs' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Specs</button>
        <button data-tab="tires" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'tires' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Tires</button>
        <button data-tab="upgrades" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'upgrades' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Upgrades</button>
        <button data-tab="condition" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'condition' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Repair${dmgBadge}</button>
        <button data-tab="customize" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'customize' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Look</button>
        <button data-tab="compare" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'compare' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Compare</button>
      </div>

      ${tabBody}

      <button id="gar-drive" class="sim-btn sim-btn-primary w-full min-h-[44px]">
        Select &amp; Drive ${c.name}
      </button>
    `;

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as GarageTab;
        this.render();
      });
    });

    const goTiresBtn = this.specContainer.querySelector<HTMLButtonElement>('#gar-go-tires');
    if (goTiresBtn) {
      goTiresBtn.addEventListener('click', () => {
        this.activeTab = 'tires';
        this.render();
      });
    }

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-buy-tire]').forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener('click', () => {
        this.callbacks.onSelectOrBuyTire(this.selectedId, btn.dataset.buyTire as TireType);
      });
    });

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-psi-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onApplyPressurePreset(this.selectedId, btn.dataset.psiPreset as PressurePresetId);
      });
    });

    this.specContainer.querySelectorAll<HTMLInputElement>('[data-psi-slider]').forEach((input) => {
      const idx = parseInt(input.dataset.psiSlider!, 10);
      const valSpan = this.specContainer.querySelector<HTMLElement>(`[data-psi-val="${idx}"]`);
      input.addEventListener('input', () => {
        const psi = parseInt(input.value, 10);
        if (valSpan) {
          valSpan.innerHTML = `${psi} PSI <span class="text-[#f2f0ec]/40 font-normal">(${tireSpec.minPsi}–${tireSpec.maxPsi})</span>`;
        }
      });
      input.addEventListener('change', () => {
        const psi = parseInt(input.value, 10);
        this.callbacks.onSetAxlePsi(this.selectedId, idx, psi);
      });
    });

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-buy-upgrade]').forEach((btn) => {
      if (btn.disabled) return;
      btn.addEventListener('click', () => {
        this.callbacks.onBuyUpgrade(this.selectedId, btn.dataset.buyUpgrade as UpgradeCategory);
      });
    });

    const repairBtn = this.specContainer.querySelector<HTMLButtonElement>('#gar-repair');
    if (repairBtn && !repairBtn.disabled) {
      repairBtn.addEventListener('click', () => {
        this.callbacks.onRepairVehicle(this.selectedId);
      });
    }

    const emitCust = (patch: Partial<VehicleCustomization>) => {
      this.customizations[this.selectedId] = { ...cust, ...patch };
      this.callbacks.onCustomizationChange(this.selectedId, this.customizations[this.selectedId]);
      this.render();
    };

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((b) => {
      b.addEventListener('click', () => emitCust({ paintColor: parseInt(b.dataset.paint!, 10) }));
    });
    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-ws]').forEach((b) => {
      b.addEventListener('click', () => emitCust({ wheelStyle: b.dataset.ws as WheelStyle }));
    });
    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-ra]').forEach((b) => {
      b.addEventListener('click', () => emitCust({ roofAccessory: b.dataset.ra as RoofAccessory }));
    });
    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-bs]').forEach((b) => {
      b.addEventListener('click', () => emitCust({ bumperStyle: b.dataset.bs as BumperStyle }));
    });

    this.specContainer.querySelector('#gar-drive')!.addEventListener('click', () => {
      this.callbacks.onConfirmAndDrive(this.selectedId);
    });
  }

  show(): void {
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
