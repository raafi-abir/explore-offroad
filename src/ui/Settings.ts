import {
  TIME_PRESET_HOURS,
  WEATHER_LABELS,
  type GameSettings,
  type QualityPreset,
  type TimeOfDayPreset,
  type WeatherType,
} from '../config/GameConfig';

export interface SettingsCallbacks {
  onChange: (settings: GameSettings) => void;
  onResetSave: () => void;
  onBack: () => void;
  onResume?: () => void;
  onMainMenu?: () => void;
  onOpenGarage?: () => void;
  onOpenMissions?: () => void;
}

const WEATHER_OPTIONS: WeatherType[] = ['clear', 'cloudy', 'light_rain', 'heavy_rain', 'fog', 'mist'];

export class Settings {
  public readonly el: HTMLDivElement;
  private card: HTMLDivElement;

  constructor(private readonly callbacks: SettingsCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'fixed inset-0 z-30 flex items-center justify-center p-6 bg-black/58 pointer-events-auto';
    this.el.style.display = 'none';
    this.card = document.createElement('div');
    this.card.className = 'sim-surface-strong rounded-md w-full max-w-xl max-h-[88vh] overflow-y-auto sim-scroll p-6 sm:p-7';
    this.el.appendChild(this.card);
  }

  openSettings(settings: GameSettings): void {
    const s: GameSettings = { ...settings, audio: { ...settings.audio } };
    this.card.className = 'sim-surface-strong rounded-md w-full max-w-xl max-h-[88vh] overflow-y-auto sim-scroll p-6 sm:p-7';
    this.card.innerHTML = `
      <div class="flex items-center justify-between mb-5">
        <h2 class="font-display text-4xl font-bold text-[#f2f0ec]">Settings</h2>
        <button id="set-back" class="sim-btn sim-btn-ghost">Done</button>
      </div>

      <div class="space-y-5 text-sm">
        <!-- Weather & Atmosphere -->
        <div>
          <div class="text-xs text-[#f2f0ec]/60 mb-2">Weather (affects terrain grip &amp; visibility)</div>
          <div class="grid grid-cols-3 gap-1.5">
            ${WEATHER_OPTIONS.map(
              (w) => `<button data-w="${w}" class="sim-btn min-h-[34px] text-xs ${s.weather === w ? 'sim-btn-primary' : 'sim-btn-ghost'}">${WEATHER_LABELS[w]}</button>`,
            ).join('')}
          </div>
          <div class="mt-3">
            <div class="flex items-center justify-between text-xs text-[#f2f0ec]/60 mb-1.5">
              <span>Time of Day</span>
              <span id="set-tod-val" class="font-mono-num text-[#f2f0ec]/80">${String(Math.floor(s.timeOfDay)).padStart(2, '0')}:${String(Math.floor((s.timeOfDay % 1) * 60)).padStart(2, '0')}</span>
            </div>
            <div class="grid grid-cols-4 gap-1.5 mb-2">
              ${(['sunrise', 'day', 'sunset', 'night'] as TimeOfDayPreset[])
                .map(
                  (tp) => `<button data-tp="${tp}" class="sim-btn min-h-[32px] text-[11px] sim-btn-ghost capitalize">${tp}</button>`,
                )
                .join('')}
            </div>
            <input id="set-tod" type="range" min="0" max="23.9" step="0.1" value="${s.timeOfDay}" class="sim-slider"/>
            <label class="flex items-center gap-2.5 text-xs text-[#f2f0ec]/72 mt-2 cursor-pointer">
              <input id="set-dyntime" type="checkbox" ${s.dynamicTime ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Dynamic day / night cycle</span>
            </label>
          </div>
        </div>

        <!-- Graphics & Quality -->
        <div class="pt-3 border-t border-white/10">
          <div class="text-xs text-[#f2f0ec]/60 mb-2">Graphics Preset</div>
          <div class="grid grid-cols-3 gap-2 mb-2.5">
            ${(['low', 'medium', 'high'] as QualityPreset[])
              .map(
                (p) => `<button data-q="${p}" class="sim-btn min-h-[36px] ${s.quality === p ? 'sim-btn-primary' : 'sim-btn-ghost'} capitalize">${p}</button>`,
              )
              .join('')}
          </div>
          <div class="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <label class="flex items-center gap-2 text-[#f2f0ec]/78 cursor-pointer">
              <input id="set-shadows" type="checkbox" ${s.shadowsEnabled ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Shadows</span>
            </label>
            <label class="flex items-center gap-2 text-[#f2f0ec]/78 cursor-pointer">
              <input id="set-autoq" type="checkbox" ${s.autoQuality ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Auto-scale quality</span>
            </label>
          </div>
          <div class="space-y-2 mt-2.5 text-xs">
            <div class="flex items-center gap-3">
              <span class="w-28 text-[#f2f0ec]/72">Particles</span>
              <input id="set-part" type="range" min="0.35" max="1.25" step="0.1" value="${s.particleDensity}" class="sim-slider flex-1"/>
              <span id="set-part-val" class="w-10 text-right font-mono-num text-[#f2f0ec]/60">${Math.round(s.particleDensity * 100)}%</span>
            </div>
            <div class="pt-1">
              <div class="text-[#f2f0ec]/60 mb-1.5">Terrain Deformation</div>
              <div class="grid grid-cols-3 gap-1.5">
                ${(['low', 'medium', 'high'] as QualityPreset[])
                  .map(
                    (dq) => `<button data-dq="${dq}" class="sim-btn min-h-[30px] text-[11px] ${s.deformationQuality === dq ? 'sim-btn-primary' : 'sim-btn-ghost'} capitalize">${dq}</button>`,
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </div>

        <!-- Controls & HUD -->
        <div class="grid grid-cols-2 gap-4 pt-3 border-t border-white/10">
          <div>
            <div class="text-xs text-[#f2f0ec]/60 mb-2">Transmission</div>
            <div class="flex gap-1.5">
              <button data-tx="auto" class="sim-btn min-h-[34px] flex-1 ${s.transmission === 'auto' ? 'sim-btn-primary' : 'sim-btn-ghost'} text-xs">Auto</button>
              <button data-tx="manual" class="sim-btn min-h-[34px] flex-1 ${s.transmission === 'manual' ? 'sim-btn-primary' : 'sim-btn-ghost'} text-xs">Manual</button>
            </div>
          </div>
          <div>
            <div class="text-xs text-[#f2f0ec]/60 mb-2">Speed Units</div>
            <div class="flex gap-1.5">
              <button data-u="kmh" class="sim-btn min-h-[34px] flex-1 ${s.units === 'kmh' ? 'sim-btn-primary' : 'sim-btn-ghost'} text-xs">km/h</button>
              <button data-u="mph" class="sim-btn min-h-[34px] flex-1 ${s.units === 'mph' ? 'sim-btn-primary' : 'sim-btn-ghost'} text-xs">mph</button>
            </div>
          </div>
        </div>

        <!-- Independent Audio Mixer -->
        <div class="space-y-2.5 pt-3 border-t border-white/10">
          <div class="flex items-center justify-between text-xs text-[#f2f0ec]/60">
            <span>Audio Levels</span>
            <label class="flex items-center gap-2 cursor-pointer text-[#f2f0ec]/80">
              <input id="set-mute" type="checkbox" ${s.audio.muted ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Mute all</span>
            </label>
          </div>
          ${[
            ['masterVolume', 'Master'],
            ['engineVolume', 'Engine'],
            ['effectsVolume', 'Tires & Impacts'],
            ['ambienceVolume', 'Environment'],
            ['musicVolume', 'Music'],
          ]
            .map(
              ([k, label]) => `
            <div class="flex items-center gap-3 text-xs">
              <span class="w-28 text-[#f2f0ec]/72">${label}</span>
              <input type="range" min="0" max="1" step="0.05" value="${(s.audio as unknown as Record<string, number>)[k]}" data-aud="${k}" class="sim-slider flex-1"/>
              <span class="w-10 text-right font-mono-num text-[#f2f0ec]/60" data-aud-val="${k}">${Math.round((s.audio as unknown as Record<string, number>)[k] * 100)}%</span>
            </div>
          `,
            )
            .join('')}
        </div>

        <div class="pt-3 border-t border-white/10 space-y-2.5 text-xs">
          <div class="flex items-center gap-3">
            <span class="w-28 text-[#f2f0ec]/72">Camera Shake</span>
            <input id="set-shake" type="range" min="0" max="1.2" step="0.1" value="${s.cameraShake}" class="sim-slider flex-1"/>
            <span id="set-shake-val" class="w-10 text-right font-mono-num text-[#f2f0ec]/60">${Math.round(s.cameraShake * 100)}%</span>
          </div>
          <div class="flex flex-wrap gap-5 pt-1">
            <label class="flex items-center gap-2 text-[#f2f0ec]/78 cursor-pointer">
              <input id="set-tele" type="checkbox" ${s.showTelemetry ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Wheel telemetry</span>
            </label>
            <label class="flex items-center gap-2 text-[#f2f0ec]/78 cursor-pointer">
              <input id="set-perf" type="checkbox" ${s.showPerfOverlay ? 'checked' : ''} class="accent-[#d97706]"/>
              <span>Performance overlay (F3)</span>
            </label>
          </div>
        </div>

        <div class="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
          <span class="text-xs text-[#f2f0ec]/50">Stored locally in browser</span>
          <button id="set-reset" class="sim-btn sim-btn-ghost text-xs text-[#f87171]">Reset Save</button>
        </div>
      </div>
    `;

    const emit = () => this.callbacks.onChange({ ...s, audio: { ...s.audio } });

    this.card.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.weather = btn.dataset.w as WeatherType;
        emit();
        this.openSettings(s);
      });
    });
    this.card.querySelectorAll<HTMLButtonElement>('[data-tp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.timeOfDay = TIME_PRESET_HOURS[btn.dataset.tp as TimeOfDayPreset];
        emit();
        this.openSettings(s);
      });
    });
    const todInp = this.card.querySelector<HTMLInputElement>('#set-tod')!;
    todInp.addEventListener('input', () => {
      s.timeOfDay = parseFloat(todInp.value);
      const hr = Math.floor(s.timeOfDay);
      const min = Math.floor((s.timeOfDay % 1) * 60);
      this.card.querySelector('#set-tod-val')!.textContent = `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      emit();
    });
    this.card.querySelector('#set-dyntime')!.addEventListener('change', (e) => {
      s.dynamicTime = (e.target as HTMLInputElement).checked;
      emit();
    });

    this.card.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.quality = btn.dataset.q as QualityPreset;
        s.deformationQuality = s.quality;
        s.shadowsEnabled = s.quality !== 'low';
        s.particleDensity = s.quality === 'low' ? 0.45 : s.quality === 'medium' ? 0.85 : 1.15;
        s.vegetationDensity = s.quality === 'low' ? 0.45 : s.quality === 'medium' ? 0.82 : 1.05;
        emit();
        this.openSettings(s);
      });
    });
    this.card.querySelectorAll<HTMLButtonElement>('[data-dq]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.deformationQuality = btn.dataset.dq as QualityPreset;
        emit();
        this.openSettings(s);
      });
    });
    this.card.querySelector('#set-shadows')!.addEventListener('change', (e) => {
      s.shadowsEnabled = (e.target as HTMLInputElement).checked;
      emit();
    });
    this.card.querySelector('#set-autoq')!.addEventListener('change', (e) => {
      s.autoQuality = (e.target as HTMLInputElement).checked;
      emit();
    });
    const partInp = this.card.querySelector<HTMLInputElement>('#set-part')!;
    partInp.addEventListener('input', () => {
      s.particleDensity = parseFloat(partInp.value);
      this.card.querySelector('#set-part-val')!.textContent = `${Math.round(s.particleDensity * 100)}%`;
      emit();
    });

    this.card.querySelectorAll<HTMLButtonElement>('[data-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.transmission = btn.dataset.tx as 'auto' | 'manual';
        emit();
        this.openSettings(s);
      });
    });
    this.card.querySelectorAll<HTMLButtonElement>('[data-u]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.units = btn.dataset.u as 'kmh' | 'mph';
        emit();
        this.openSettings(s);
      });
    });
    this.card.querySelector('#set-mute')!.addEventListener('change', (e) => {
      s.audio.muted = (e.target as HTMLInputElement).checked;
      emit();
    });
    this.card.querySelectorAll<HTMLInputElement>('[data-aud]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.aud!;
        const val = parseFloat(inp.value);
        (s.audio as unknown as Record<string, number>)[key] = val;
        const lbl = this.card.querySelector(`[data-aud-val="${key}"]`);
        if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
        emit();
      });
    });
    const shakeInp = this.card.querySelector<HTMLInputElement>('#set-shake')!;
    shakeInp.addEventListener('input', () => {
      s.cameraShake = parseFloat(shakeInp.value);
      this.card.querySelector('#set-shake-val')!.textContent = `${Math.round(s.cameraShake * 100)}%`;
      emit();
    });
    this.card.querySelector('#set-tele')!.addEventListener('change', (e) => {
      s.showTelemetry = (e.target as HTMLInputElement).checked;
      emit();
    });
    this.card.querySelector('#set-perf')!.addEventListener('change', (e) => {
      s.showPerfOverlay = (e.target as HTMLInputElement).checked;
      emit();
    });
    this.card.querySelector('#set-reset')!.addEventListener('click', () => {
      this.callbacks.onResetSave();
    });
    this.card.querySelector('#set-back')!.addEventListener('click', this.callbacks.onBack);

    this.el.style.display = 'flex';
  }

  openPause(): void {
    this.card.className = 'sim-surface-strong rounded-md w-full max-w-sm p-6 text-center';
    this.card.innerHTML = `
      <h2 class="font-display text-4xl font-bold text-[#f2f0ec] mb-5">Paused</h2>
      <div class="flex flex-col gap-2.5">
        <button id="pz-resume" class="sim-btn sim-btn-primary w-full">Resume Driving</button>
        <button id="pz-garage" class="sim-btn sim-btn-ghost w-full">Garage</button>
        <button id="pz-missions" class="sim-btn sim-btn-ghost w-full">Missions &amp; Challenges</button>
        <button id="pz-settings" class="sim-btn sim-btn-ghost w-full">Settings &amp; Weather</button>
        <button id="pz-menu" class="sim-btn sim-btn-text w-full mt-1">Main Menu</button>
      </div>
    `;
    this.card.querySelector('#pz-resume')!.addEventListener('click', () => this.callbacks.onResume?.());
    this.card.querySelector('#pz-garage')!.addEventListener('click', () => this.callbacks.onOpenGarage?.());
    this.card.querySelector('#pz-missions')!.addEventListener('click', () => this.callbacks.onOpenMissions?.());
    this.card.querySelector('#pz-settings')!.addEventListener('click', this.callbacks.onBack);
    this.card.querySelector('#pz-menu')!.addEventListener('click', () => this.callbacks.onMainMenu?.());
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
