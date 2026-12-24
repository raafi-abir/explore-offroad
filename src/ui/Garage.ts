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

export interface GarageCallbacks {
  onSelectPreview: (id: VehicleId) => void;
  onCustomizationChange: (id: VehicleId, cust: VehicleCustomization) => void;
  onConfirmAndDrive: (id: VehicleId) => void;
  onBack: () => void;
}

export class Garage {
  public readonly el: HTMLDivElement;
  private selectedId: VehicleId = 'pickup';
  private activeVehicleId: VehicleId = 'pickup';
  private activeTab: 'specs' | 'customize' | 'compare' = 'specs';
  private customizations!: Record<VehicleId, VehicleCustomization>;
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
        <button id="gar-back" class="pointer-events-auto sim-btn sim-btn-ghost">Back</button>
      </div>

      <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div id="gar-vehicles" class="pointer-events-auto flex items-center gap-2 flex-wrap"></div>
        <div id="gar-specs" class="pointer-events-auto sim-surface rounded-md p-5 w-full lg:w-[460px]"></div>
      </div>
    `;

    this.vehicleList = this.el.querySelector('#gar-vehicles')!;
    this.specContainer = this.el.querySelector('#gar-specs')!;
    this.el.querySelector('#gar-back')!.addEventListener('click', callbacks.onBack);
  }

  open(
    previewId: VehicleId,
    activeId: VehicleId,
    customizations: Record<VehicleId, VehicleCustomization>,
  ): void {
    this.selectedId = previewId;
    this.activeVehicleId = activeId;
    this.customizations = customizations;
    this.el.style.display = 'flex';
    this.render();
  }

  private render(): void {
    this.vehicleList.innerHTML = '';
    for (const id of VEHICLE_ORDER) {
      const cfg = VEHICLE_CONFIGS[id];
      const active = id === this.selectedId;
      const btn = document.createElement('button');
      btn.className = `px-4 py-3 rounded-md text-left cursor-pointer transition-colors border ${
        active
          ? 'bg-[#d97706] border-[#f59e0b] text-[#0e1012]'
          : 'bg-[#101215]/88 border-white/14 text-[#f2f0ec] hover:border-white/30'
      }`;
      btn.innerHTML = `
        <div class="text-sm font-bold leading-tight whitespace-nowrap">${cfg.name}</div>
        <div class="text-xs mt-0.5 ${active ? 'text-[#0e1012]/75' : 'text-[#f2f0ec]/55'} whitespace-nowrap">${cfg.drivetrainLabel} · ${cfg.wheels.length} Wheels</div>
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

    let tabBody = '';
    if (this.activeTab === 'specs') {
      const travelCm = Math.round((c.wheels[0].maxCompression + c.wheels[0].maxExtension) * 100);
      const springKNm = (c.wheels[0].springStiffness / 1000).toFixed(1);
      const groundCm = Math.round(c.appearance.groundClearance * 100);
      tabBody = `
        <p class="text-xs leading-relaxed text-[#f2f0ec]/70 mb-4">${c.description}</p>
        <div class="grid grid-cols-3 gap-x-4 gap-y-3 py-3 border-y border-white/10 text-xs mb-4">
          <div><div class="text-[#f2f0ec]/50">Weight</div><div class="font-mono-num font-semibold mt-0.5">${c.massKg.toLocaleString()} kg</div></div>
          <div><div class="text-[#f2f0ec]/50">Peak Torque</div><div class="font-mono-num font-semibold mt-0.5">${c.peakTorqueNm} N·m</div></div>
          <div><div class="text-[#f2f0ec]/50">Drivetrain</div><div class="font-mono-num font-semibold mt-0.5">${c.drivetrainLabel} (${c.wheels.length}×${c.wheels.length})</div></div>
          <div><div class="text-[#f2f0ec]/50">Clearance</div><div class="font-mono-num font-semibold mt-0.5">${groundCm} cm</div></div>
          <div><div class="text-[#f2f0ec]/50">Susp. Travel</div><div class="font-mono-num font-semibold mt-0.5">${travelCm} cm</div></div>
          <div><div class="text-[#f2f0ec]/50">Spring Rate</div><div class="font-mono-num font-semibold mt-0.5">${springKNm} kN/m</div></div>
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
              <div class="text-[#f2f0ec]/60 mb-1">Tire Tread</div>
              <div class="flex gap-1">
                ${([
                  ['all_terrain', 'AT'],
                  ['mud_terrain', 'MT'],
                  ['rock_crawler', 'RT'],
                ] as Array<[TireType, string]>)
                  .map(
                    ([tt, lbl]) => `<button data-tt="${tt}" class="px-2 py-1.5 rounded text-[11px] font-medium flex-1 cursor-pointer border ${cust.tireType === tt ? 'bg-[#d97706] text-[#0e1012] border-[#f59e0b]' : 'bg-white/6 text-[#f2f0ec]/80 border-white/12'}">${lbl}</button>`,
                  )
                  .join('')}
              </div>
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
      const rows: Array<[string, string, string]> = [
        ['Power', `${c.powerHp} HP`, `${ref.powerHp} HP`],
        ['Torque', `${c.peakTorqueNm} N·m`, `${ref.peakTorqueNm} N·m`],
        ['Weight', `${c.massKg} kg`, `${ref.massKg} kg`],
        ['Wheels', `${c.wheels.length} (${c.drivetrainLabel})`, `${ref.wheels.length} (${ref.drivetrainLabel})`],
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

    this.specContainer.innerHTML = `
      <div class="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 class="font-display text-3xl font-bold leading-none text-[#f2f0ec]">${c.name}</h3>
          <div class="text-xs text-[#f2f0ec]/60 mt-1">${c.className} · ${c.drivetrainLabel}</div>
        </div>
        <span class="font-mono-num text-sm text-[#f59e0b] font-semibold">${c.powerHp} HP</span>
      </div>

      <div class="flex items-center gap-1 p-1 bg-white/6 rounded mb-3 text-xs">
        <button data-tab="specs" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'specs' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Specs</button>
        <button data-tab="customize" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'customize' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Customize</button>
        <button data-tab="compare" class="flex-1 py-1.5 rounded font-medium cursor-pointer ${this.activeTab === 'compare' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60 hover:text-[#f2f0ec]'}">Compare</button>
      </div>

      ${tabBody}

      <button id="gar-drive" class="sim-btn sim-btn-primary w-full min-h-[44px]">
        Select &amp; Drive ${c.name}
      </button>
    `;

    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as 'specs' | 'customize' | 'compare';
        this.render();
      });
    });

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
    this.specContainer.querySelectorAll<HTMLButtonElement>('[data-tt]').forEach((b) => {
      b.addEventListener('click', () => emitCust({ tireType: b.dataset.tt as TireType }));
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
