import { WEATHER_LABELS, type CameraMode, type EnvironmentId } from '../config/GameConfig';
import type { GameState } from '../core/GameState';
import { ENVIRONMENTS } from '../world/EnvironmentManager';

export interface HUDCallbacks {
  onPause: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onToggleDiffLock: () => void;
  onToggleHeadlights: () => void;
  onCycleWeather: () => void;
  onRecover: () => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  cockpit: 'Cockpit',
  free: 'Free Cam',
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export class HUD {
  public readonly el: HTMLDivElement;
  private speedVal: HTMLElement;
  private speedUnit: HTMLElement;
  private gearVal: HTMLElement;
  private rpmArc: SVGPathElement;
  private rpmNum: HTMLElement;
  private drivetrainEl: HTMLElement;
  private tempBar: HTMLElement;
  private tempVal: HTMLElement;
  private camBtn: HTMLButtonElement;
  private lightsBtn: HTMLButtonElement;
  private weatherBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;
  private diffBtn: HTMLButtonElement;
  private missionTitleEl: HTMLElement;
  private missionObjEl: HTMLElement;
  private missionMetaEl: HTMLElement;
  private compassArrow: SVGElement;
  private telemetryEl: HTMLElement;
  private wheelBarsEl: HTMLElement;
  private perfEl: HTMLElement;
  private damageEl: HTMLElement;
  private winchEl: HTMLElement;
  private rolloverBanner: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer = 0;

  constructor(callbacks: HUDCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-5';
    this.el.style.display = 'none';

    this.el.innerHTML = `
      <!-- Top Perimeter Row -->
      <div class="flex items-start justify-between gap-3">
        <div class="flex flex-col gap-2">
          <div class="sim-surface rounded-md px-4 py-2.5 max-w-sm">
            <div class="flex items-center gap-2.5">
              <svg id="hud-compass" width="16" height="16" viewBox="0 0 24 24" fill="none" class="shrink-0" style="display:none">
                <path d="M12 2L19 20L12 16L5 20L12 2Z" fill="#f59e0b"/>
              </svg>
              <div id="hud-mission-title" class="text-sm font-semibold text-[#f2f0ec] leading-tight">Green Wilderness</div>
            </div>
            <div id="hud-mission-obj" class="text-xs text-[#f2f0ec]/65 mt-0.5 leading-snug">Free Roam</div>
            <div id="hud-mission-meta" class="font-mono-num text-xs text-[#f59e0b] mt-1" style="display:none"></div>
          </div>

          <!-- Optional Performance Diagnostics Overlay (F3 or Settings) -->
          <div id="hud-perf" class="sim-surface rounded-md px-3 py-2 font-mono-num text-[10px] leading-snug text-[#f2f0ec]/80 w-[210px]" style="display:none"></div>
          <!-- Conditional Vehicle Damage Warning Strip (hidden when undamaged) -->
          <div id="hud-damage" class="sim-surface rounded-md px-3 py-1.5 font-mono-num text-[10px] font-semibold text-[#fca5a5] w-fit" style="display:none"></div>
          <!-- Contextual Winch & Recovery Board Readout (hidden when inactive) -->
          <div id="hud-winch" class="sim-surface rounded-md px-3 py-2 font-mono-num text-[10px] leading-snug text-[#f2f0ec]/90 w-[238px]" style="display:none"></div>
        </div>

        <div class="flex items-center gap-1.5 flex-wrap justify-end pointer-events-auto">
          <button id="hud-weather" class="sim-surface rounded-md px-2.5 h-9 text-[11px] font-medium text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer whitespace-nowrap" title="Cycle weather (V)">
            Clear
          </button>
          <button id="hud-lights" class="sim-surface rounded-md px-2.5 h-9 text-[11px] font-mono-num font-semibold text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer whitespace-nowrap" title="Toggle headlights (H)">
            LIGHTS
          </button>
          <button id="hud-diff" class="sim-surface rounded-md px-2.5 h-9 text-[11px] font-mono-num font-semibold text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer whitespace-nowrap" title="Toggle diff lock (L)">
            DIFF
          </button>
          <button id="hud-cam" class="sim-surface rounded-md px-2.5 h-9 text-[11px] font-medium text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer whitespace-nowrap" title="Cycle camera (C)">
            Chase
          </button>
          <button id="hud-recover" class="sim-surface rounded-md px-2.5 h-9 text-[11px] font-medium text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer whitespace-nowrap" title="Recover vehicle (R)">
            Recover
          </button>
          <button id="hud-mute" class="sim-surface rounded-md w-9 h-9 flex items-center justify-center text-[#f2f0ec]/85 hover:text-[#f2f0ec] cursor-pointer" title="Mute audio (M)" aria-label="Mute audio"></button>
          <button id="hud-pause" class="sim-surface rounded-md px-3 h-9 text-[11px] font-semibold text-[#f2f0ec] hover:border-white/30 cursor-pointer whitespace-nowrap">
            Pause
          </button>
        </div>
      </div>

      <!-- Transient Rollover Warning / Toast -->
      <div class="flex flex-col items-center gap-2">
        <div id="hud-rollover" class="sim-surface-strong rounded-md px-5 py-2.5 text-sm font-semibold text-[#f59e0b] pointer-events-auto cursor-pointer" style="display:none">
          Vehicle rolled over — Press R or click to recover
        </div>
        <div id="hud-toast" class="sim-surface rounded-md px-4 py-2 text-xs font-medium text-[#f2f0ec]" style="display:none"></div>
      </div>

      <!-- Bottom Perimeter Row -->
      <div class="flex items-end justify-between gap-4">
        <!-- Optional Wheel Suspension & Slip Telemetry -->
        <div id="hud-telemetry" class="sim-surface rounded-md px-3.5 py-2.5 w-[256px]">
          <div class="flex items-center justify-between text-[11px] text-[#f2f0ec]/55 mb-1.5">
            <span>Suspension &amp; Slip</span>
            <span id="hud-drive-mode" class="font-mono-num text-[#f59e0b] font-semibold">4WD</span>
          </div>
          <div id="hud-wheels" class="grid grid-cols-2 gap-x-3 gap-y-1.5"></div>
        </div>

        <!-- Instrument Cluster -->
        <div class="sim-surface rounded-md px-4 py-3 flex items-center gap-4">
          <div class="relative w-[108px] h-[74px]">
            <svg viewBox="0 0 120 82" class="w-full h-full">
              <path d="M 14 70 A 46 46 0 1 1 106 70" fill="none" stroke="rgba(242,240,236,0.14)" stroke-width="7" stroke-linecap="round"/>
              <path id="hud-rpm-arc" d="M 14 70 A 46 46 0 1 1 106 70" fill="none" stroke="#f59e0b" stroke-width="7" stroke-linecap="round" stroke-dasharray="212" stroke-dashoffset="160"/>
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-end pb-0.5">
              <div id="hud-speed" class="font-display text-4xl font-bold leading-none text-[#f2f0ec] font-mono-num">0</div>
              <div id="hud-unit" class="text-[10px] tracking-wider text-[#f2f0ec]/55 mt-0.5">KM/H</div>
            </div>
          </div>

          <div class="flex flex-col justify-between gap-2 min-w-[78px] border-l border-white/10 pl-3.5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[10px] text-[#f2f0ec]/50">Gear</span>
              <span id="hud-gear" class="font-display text-3xl font-bold leading-none text-[#f59e0b] font-mono-num">1</span>
            </div>
            <div class="flex items-baseline justify-between gap-2 text-[11px]">
              <span class="text-[#f2f0ec]/50">RPM</span>
              <span id="hud-rpm-num" class="font-mono-num text-[#f2f0ec]">850</span>
            </div>
            <div class="flex flex-col gap-0.5">
              <div class="flex justify-between text-[10px] text-[#f2f0ec]/50">
                <span>Temp</span>
                <span id="hud-temp-val" class="font-mono-num">84°C</span>
              </div>
              <div class="h-1 w-full bg-white/12 rounded overflow-hidden">
                <div id="hud-temp-bar" class="h-full bg-[#f59e0b]" style="width: 45%"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.speedVal = this.el.querySelector('#hud-speed')!;
    this.speedUnit = this.el.querySelector('#hud-unit')!;
    this.gearVal = this.el.querySelector('#hud-gear')!;
    this.rpmArc = this.el.querySelector('#hud-rpm-arc')!;
    this.rpmNum = this.el.querySelector('#hud-rpm-num')!;
    this.drivetrainEl = this.el.querySelector('#hud-drive-mode')!;
    this.tempBar = this.el.querySelector('#hud-temp-bar')!;
    this.tempVal = this.el.querySelector('#hud-temp-val')!;
    this.camBtn = this.el.querySelector('#hud-cam')!;
    this.lightsBtn = this.el.querySelector('#hud-lights')!;
    this.weatherBtn = this.el.querySelector('#hud-weather')!;
    this.muteBtn = this.el.querySelector('#hud-mute')!;
    this.diffBtn = this.el.querySelector('#hud-diff')!;
    this.missionTitleEl = this.el.querySelector('#hud-mission-title')!;
    this.missionObjEl = this.el.querySelector('#hud-mission-obj')!;
    this.missionMetaEl = this.el.querySelector('#hud-mission-meta')!;
    this.compassArrow = this.el.querySelector('#hud-compass')!;
    this.telemetryEl = this.el.querySelector('#hud-telemetry')!;
    this.wheelBarsEl = this.el.querySelector('#hud-wheels')!;
    this.perfEl = this.el.querySelector('#hud-perf')!;
    this.damageEl = this.el.querySelector('#hud-damage')!;
    this.winchEl = this.el.querySelector('#hud-winch')!;
    this.rolloverBanner = this.el.querySelector('#hud-rollover')!;
    this.toastEl = this.el.querySelector('#hud-toast')!;

    this.el.querySelector('#hud-pause')!.addEventListener('click', callbacks.onPause);
    this.camBtn.addEventListener('click', callbacks.onCycleCamera);
    this.lightsBtn.addEventListener('click', callbacks.onToggleHeadlights);
    this.weatherBtn.addEventListener('click', callbacks.onCycleWeather);
    this.muteBtn.addEventListener('click', callbacks.onToggleMute);
    this.diffBtn.addEventListener('click', callbacks.onToggleDiffLock);
    this.el.querySelector('#hud-recover')!.addEventListener('click', callbacks.onRecover);
    this.rolloverBanner.addEventListener('click', callbacks.onRecover);
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.style.display = 'block';
    this.toastTimer = 2.6;
  }

  update(state: GameState, dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.style.display = 'none';
      }
    }

    const t = state.telemetry;
    const isMph = state.settings.units === 'mph';
    const displaySpeed = Math.round(isMph ? t.speedKmh * 0.621371 : t.speedKmh);
    this.speedVal.textContent = String(displaySpeed);
    this.speedUnit.textContent = isMph ? 'MPH' : 'KM/H';

    this.gearVal.textContent = t.gear === -1 ? 'R' : t.gear === 0 ? 'N' : String(t.gear);
    const rpmRatio = Math.max(0, Math.min(1, t.rpm / Math.max(1000, t.maxRpm)));
    this.rpmArc.style.strokeDashoffset = String(212 - rpmRatio * 212);
    this.rpmArc.style.stroke = rpmRatio > 0.86 ? '#ef4444' : '#f59e0b';
    this.rpmNum.textContent = String(Math.round(t.rpm));
    this.drivetrainEl.textContent = t.drivetrainMode;

    this.tempVal.textContent = `${Math.round(t.engineTempC)}°C`;
    this.tempBar.style.width = `${Math.max(15, Math.min(100, ((t.engineTempC - 60) / 60) * 100))}%`;

    this.camBtn.textContent = CAMERA_LABELS[state.cameraMode];
    this.weatherBtn.textContent = WEATHER_LABELS[state.settings.weather];
    this.lightsBtn.style.color = t.headlightsOn ? '#f59e0b' : 'rgba(242,240,236,0.75)';
    this.lightsBtn.textContent = t.headlightsOn ? 'LIGHTS ON' : 'LIGHTS';
    this.diffBtn.textContent = t.diffLock ? 'DIFF LOCK' : 'DIFF';
    this.diffBtn.style.color = t.diffLock ? '#f59e0b' : 'rgba(242,240,236,0.78)';

    this.muteBtn.innerHTML = state.settings.audio.muted
      ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';

    if (state.mission.active) {
      this.missionTitleEl.textContent = state.mission.title;
      this.missionObjEl.textContent = `Checkpoint ${state.mission.checkpointIndex + 1} / ${state.mission.totalCheckpoints} · ${Math.round(state.mission.distanceMeters)} m`;
      this.missionMetaEl.style.display = 'block';
      this.missionMetaEl.textContent = `Time ${formatTime(state.mission.elapsedSec)}${state.mission.noRolloverRequired ? ' · No rollover' : ''}`;
      this.compassArrow.style.display = 'block';
      this.compassArrow.style.transform = `rotate(${(state.mission.bearingRad * 180) / Math.PI}deg)`;
    } else {
      const env = ENVIRONMENTS[state.environmentId as EnvironmentId];
      const hr = Math.floor(state.settings.timeOfDay);
      const min = Math.floor((state.settings.timeOfDay % 1) * 60);
      const timeStr = `${hr < 10 ? '0' : ''}${hr}:${min < 10 ? '0' : ''}${min}`;
      this.missionTitleEl.textContent = env.name;
      this.missionObjEl.textContent = `${timeStr} · ${WEATHER_LABELS[state.settings.weather]} · ${state.settings.transmission === 'manual' ? 'Manual' : 'Auto'}`;
      this.missionMetaEl.style.display = 'none';
      this.compassArrow.style.display = 'none';
    }

    this.rolloverBanner.style.display = t.isRolled ? 'block' : 'none';

    this.telemetryEl.style.display = state.settings.showTelemetry ? 'block' : 'none';
    if (state.settings.showTelemetry && t.wheels.length > 0) {
      let html = '';
      for (const w of t.wheels) {
        const pct = Math.round(w.compression * 100);
        const slipPct = Math.round(Math.min(100, Math.abs(w.slipRatio) * 100));
        const barCol = !w.grounded ? '#64748b' : w.inWater ? '#38bdf8' : pct > 82 ? '#ef4444' : '#f59e0b';
        html += `
          <div>
            <div class="flex justify-between text-[10px] font-mono-num leading-tight mb-0.5">
              <span class="text-[#f2f0ec]/75">${w.id} ${slipPct > 18 ? `<span class="text-[#f87171]">${slipPct}%</span>` : ''}</span>
              <span class="text-[#f2f0ec]/55 truncate max-w-[66px]">${w.grounded ? w.surface.replace('Packed ', '').replace('Shallow ', '').replace('Alpine ', '').replace('Meadow ', '').replace('Deep ', '').replace('Loose ', '') : 'Air'}</span>
            </div>
            <div class="h-1.5 w-full bg-white/12 rounded overflow-hidden">
              <div class="h-full" style="width:${pct}%;background:${barCol}"></div>
            </div>
          </div>
        `;
      }
      this.wheelBarsEl.innerHTML = html;
    }

    // Damage warning indicator strip (only visible when any component warns)
    if (t.damageWarnings && t.damageWarnings.length > 0) {
      this.damageEl.style.display = 'block';
      this.damageEl.textContent = `DMG ${Math.round(t.damageOverall * 100)}% · ${t.damageWarnings.join(' · ')}`;
    } else {
      this.damageEl.style.display = 'none';
    }

    // Contextual winch & recovery board readout
    if (t.winchMode || t.winchAttached || t.boardsDeployed > 0 || t.winchCableBroken) {
      this.winchEl.style.display = 'block';
      const statusLabel = t.winchCableBroken
        ? 'BROKEN'
        : t.winchStatus === 'overheated'
          ? 'OVERHEAT'
          : t.winchStatus === 'anchor_failed'
            ? 'ANCHOR FAIL'
            : t.winchStatus === 'retracting'
              ? 'REEL IN'
              : t.winchStatus === 'extending'
                ? 'PAY OUT'
                : t.winchAttached
                  ? 'ATTACHED'
                  : 'WINCH AIM';
      const statusColor =
        t.winchCableBroken || t.winchStatus === 'overheated' || t.winchStatus === 'anchor_failed'
          ? '#f87171'
          : t.winchAttached
            ? '#f59e0b'
            : '#e2e8f0';
      const targetLine = t.winchAttached
        ? `${t.winchAnchorLabel || 'Anchor'} (${t.winchEnd.toUpperCase()})`
        : t.winchTargetLabel
          ? `${t.winchTargetLabel} · ${t.winchTargetDist.toFixed(0)}m${t.winchTargetValid ? '' : ' (Blocked/Far)'}`
          : 'No anchor in sight';
      const heatPct = Math.round(t.winchMotorTemp * 100);
      this.winchEl.innerHTML = `
        <div class="flex items-center justify-between mb-1">
          <span style="color:${statusColor}" class="font-semibold">${statusLabel}</span>
          <span class="text-[#f2f0ec]/65">Boards ${t.boardsAvailable}/2</span>
        </div>
        <div class="text-[#f2f0ec]/80 truncate">${targetLine}</div>
        ${
          t.winchAttached
            ? `<div class="flex justify-between mt-1 text-[#f2f0ec]/75">
                <span>${t.winchCableLen.toFixed(1)}/${t.winchMaxLen.toFixed(0)}m</span>
                <span>${(t.winchTensionN / 1000).toFixed(1)} kN</span>
              </div>
              <div class="h-1 w-full bg-white/12 rounded overflow-hidden mt-1">
                <div class="h-full" style="width:${heatPct}%;background:${heatPct > 80 ? '#ef4444' : '#f59e0b'}"></div>
              </div>`
            : ''
        }
        ${
          t.winchMode
            ? `<div class="text-[9px] text-[#f2f0ec]/50 mt-1.5 font-sans">F exit · E hook · W/S reel · Q drop · T F/R · G next · B board</div>`
            : `<div class="text-[9px] text-[#f2f0ec]/50 mt-1 font-sans">Press F for winch controls · B board</div>`
        }
      `;
    } else {
      this.winchEl.style.display = 'none';
    }

    // Performance diagnostics overlay
    this.perfEl.style.display = state.settings.showPerfOverlay ? 'block' : 'none';
    if (state.settings.showPerfOverlay) {
      const p = state.perf;
      const winchDiag = t.winchAttached
        ? `${t.winchEnd[0].toUpperCase()} ${t.winchCableLen.toFixed(1)}m ${(t.winchTensionN / 1000).toFixed(1)}kN ${t.winchAnchorType} M${Math.round(t.winchMotorCondition * 100)}%`
        : t.winchCableBroken
          ? 'BROKEN'
          : `Idle M${Math.round(t.winchMotorCondition * 100)}%`;
      this.perfEl.innerHTML = `
        <div class="flex justify-between"><span>FPS</span><span>${p.fps}</span></div>
        <div class="flex justify-between"><span>Frame / Phys</span><span>${p.frameMs.toFixed(1)} / ${p.physicsMs.toFixed(2)} ms</span></div>
        <div class="flex justify-between"><span>Render</span><span>${p.renderMs.toFixed(1)} ms</span></div>
        <div class="flex justify-between"><span>Calls / Tris</span><span>${p.drawCalls} / ${Math.round(p.triangles / 1000)}k</span></div>
        <div class="flex justify-between"><span>Particles</span><span>${p.activeParticles}</span></div>
        <div class="flex justify-between"><span>Deform</span><span>${p.deformChunks} ch / ${p.deformMs.toFixed(2)} ms</span></div>
        <div class="flex justify-between"><span>Coll</span><span>${p.deformCollChunks} ch / ${p.deformCollMs.toFixed(2)} ms (#${p.deformCollRebuilds})</span></div>
        <div class="flex justify-between"><span>Belly</span><span>${t.underbodyContact ? `Hit (${Math.round(t.underbodyDragN)} N)` : 'Clear'}</span></div>
        <div class="flex justify-between"><span>Water</span><span>${t.waterDepth > 0.01 ? `${t.waterDepth.toFixed(2)}m ${Math.round(t.waterSubmerged * 100)}% ${Math.round(t.buoyancyForceN)}N` : 'Dry'}${t.engineFlood > 0.05 ? ` F:${Math.round(t.engineFlood * 100)}%` : ''}</span></div>
        <div class="flex justify-between"><span>Winch</span><span class="truncate max-w-[140px]">${winchDiag}</span></div>
        <div class="flex justify-between"><span>Boards</span><span>${t.boardsAvailable}/2 avail · ${t.boardsDeployed} out</span></div>
        <div class="flex justify-between"><span>Dmg</span><span>${p.damageImpacts} hits / ${p.damageCalcMs.toFixed(2)} ms</span></div>
        <div class="flex justify-between"><span>Res</span><span>${p.resolution}</span></div>
      `;
    }
  }

  show(): void {
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
