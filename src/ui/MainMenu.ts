import type { EnvironmentId } from '../config/GameConfig';
import { ENVIRONMENTS } from '../world/EnvironmentManager';

export interface MainMenuCallbacks {
  onPlay: () => void;
  onOpenGarage: () => void;
  onOpenEnvironments: () => void;
  onOpenMissions: () => void;
  onOpenSettings: () => void;
}

export class MainMenu {
  public readonly el: HTMLDivElement;
  private envLabel: HTMLSpanElement;

  constructor(callbacks: MainMenuCallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'fixed inset-0 z-20 flex flex-col justify-between pointer-events-none';
    this.el.innerHTML = `
      <div class="title-scrim-left absolute inset-0 pointer-events-none"></div>
      <div class="title-scrim-bottom absolute inset-0 pointer-events-none"></div>

      <div class="relative z-10 flex items-center justify-between px-10 pt-8">
        <div class="flex items-center gap-3 text-xs tracking-wide text-[#f2f0ec]/70 font-medium">
          <span id="mm-env-label">Green Wilderness</span>
          <span aria-hidden="true">·</span>
          <span>Free Roam &amp; Missions</span>
        </div>
        <button id="mm-settings-top" class="pointer-events-auto sim-btn sim-btn-text text-xs">Settings</button>
      </div>

      <div class="relative z-10 px-10 pb-4 max-w-xl">
        <div class="flex items-center gap-4 mb-3">
          <svg width="44" height="44" viewBox="0 0 44 44" fill="none" aria-hidden="true">
            <rect x="2" y="2" width="40" height="40" rx="6" fill="#d97706" fill-opacity="0.16" stroke="#f59e0b" stroke-width="1.5"/>
            <path d="M8 29L17 17L24 25L29 19L36 29H8Z" stroke="#f59e0b" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="15" cy="31" r="2.2" fill="#f2f0ec"/>
            <circle cx="29" cy="31" r="2.2" fill="#f2f0ec"/>
          </svg>
          <h1 class="font-display text-7xl sm:text-8xl font-bold tracking-[0.04em] leading-none text-[#f2f0ec]">
            OFFROAD
          </h1>
        </div>
        <p class="text-[15px] leading-relaxed text-[#f2f0ec]/72 mb-8 max-w-md">
          Independent raycast suspension, multi-surface tire physics, 4×4 and 6×6 rigs across natural wilderness and alpine passes.
        </p>

        <div class="flex flex-wrap items-center gap-3 pointer-events-auto mb-5">
          <button id="mm-play" class="sim-btn sim-btn-primary text-base px-8 min-h-[48px]">
            Play Free Roam
          </button>
          <button id="mm-missions" class="sim-btn sim-btn-ghost min-h-[48px]">
            Missions
          </button>
        </div>

        <nav class="flex items-center gap-6 pointer-events-auto text-sm font-medium text-[#f2f0ec]/78">
          <button id="mm-garage" class="hover:text-[#f59e0b] transition-colors cursor-pointer py-1 whitespace-nowrap">Garage</button>
          <button id="mm-envs" class="hover:text-[#f59e0b] transition-colors cursor-pointer py-1 whitespace-nowrap">Environments</button>
          <button id="mm-settings" class="hover:text-[#f59e0b] transition-colors cursor-pointer py-1 whitespace-nowrap">Settings</button>
        </nav>
      </div>

      <div class="relative z-10 px-10 pb-7 flex items-center justify-between text-xs text-[#f2f0ec]/58">
        <span class="font-mono-num">WASD / Arrows Drive · Space Handbrake · C Camera · L Diff Lock · H Lights · V Weather · R Recover · F3 Perf · Esc Pause</span>
        <span class="hidden sm:inline">Enter to start</span>
      </div>
    `;

    this.envLabel = this.el.querySelector('#mm-env-label')!;
    this.el.querySelector('#mm-play')!.addEventListener('click', callbacks.onPlay);
    this.el.querySelector('#mm-garage')!.addEventListener('click', callbacks.onOpenGarage);
    this.el.querySelector('#mm-envs')!.addEventListener('click', callbacks.onOpenEnvironments);
    this.el.querySelector('#mm-missions')!.addEventListener('click', callbacks.onOpenMissions);
    this.el.querySelector('#mm-settings')!.addEventListener('click', callbacks.onOpenSettings);
    this.el.querySelector('#mm-settings-top')!.addEventListener('click', callbacks.onOpenSettings);
  }

  setEnvironment(envId: EnvironmentId): void {
    this.envLabel.textContent = ENVIRONMENTS[envId].name;
  }

  show(): void {
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
