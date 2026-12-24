import type { EnvironmentId } from '../config/GameConfig';
import { ENVIRONMENTS, ENVIRONMENT_ORDER } from '../world/EnvironmentManager';
import { MISSIONS, type MissionDefinition } from '../gameplay/MissionManager';
import { getExpeditionRank } from '../gameplay/ProgressionManager';

export interface MissionUICallbacks {
  onSelectEnvironment: (id: EnvironmentId) => void;
  onStartMission: (mission: MissionDefinition) => void;
  onBack: () => void;
  onContinueFreeRoam: () => void;
  onRetryMission: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export class MissionUI {
  public readonly el: HTMLDivElement;
  private content: HTMLElement;
  private filterTab: 'all' | 'mission' | 'challenge' = 'all';
  private lastCompleted: Record<string, { bestTimeSec: number; completions: number }> = {};
  private lastCredits = 0;

  constructor(private readonly callbacks: MissionUICallbacks) {
    this.el = document.createElement('div');
    this.el.className = 'fixed inset-0 z-30 flex items-center justify-center p-6 bg-black/55 pointer-events-auto';
    this.el.style.display = 'none';

    this.content = document.createElement('div');
    this.content.className = 'sim-surface-strong rounded-md w-full max-w-3xl max-h-[85vh] overflow-y-auto sim-scroll p-6 sm:p-7';
    this.el.appendChild(this.content);
  }

  openEnvironments(activeEnv: EnvironmentId): void {
    this.content.className = 'sim-surface-strong rounded-md w-full max-w-3xl max-h-[85vh] overflow-y-auto sim-scroll p-6 sm:p-7';
    this.content.innerHTML = `
      <div class="flex items-center justify-between mb-5">
        <div>
          <h2 class="font-display text-4xl font-bold text-[#f2f0ec]">Environments</h2>
          <p class="text-xs text-[#f2f0ec]/60 mt-0.5">Choose a terrain map for free roam and exploration</p>
        </div>
        <button id="env-back" class="sim-btn sim-btn-ghost">Back</button>
      </div>
      <div id="env-grid" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
    `;

    const grid = this.content.querySelector('#env-grid')!;
    for (const id of ENVIRONMENT_ORDER) {
      const info = ENVIRONMENTS[id];
      const active = id === activeEnv;
      const card = document.createElement('div');
      card.className = `rounded-md p-5 border flex flex-col justify-between ${
        active ? 'border-[#f59e0b] bg-[#1a1d22]' : 'border-white/12 bg-[#14171a]'
      }`;
      card.innerHTML = `
        <div>
          <div class="text-xs text-[#f2f0ec]/55">${info.region} · ${info.elevationRange}</div>
          <h3 class="font-display text-3xl font-bold text-[#f2f0ec] mt-1">${info.name}</h3>
          <p class="text-xs leading-relaxed text-[#f2f0ec]/70 mt-2 mb-3">${info.description}</p>
          <div class="text-xs text-[#f2f0ec]/50 mb-5">${info.surfaces}</div>
        </div>
        <button class="sim-btn ${active ? 'sim-btn-primary' : 'sim-btn-ghost'} w-full">
          ${active ? 'Enter ' : 'Load '}${info.name}
        </button>
      `;
      card.querySelector('button')!.addEventListener('click', () => this.callbacks.onSelectEnvironment(id));
      grid.appendChild(card);
    }

    this.content.querySelector('#env-back')!.addEventListener('click', this.callbacks.onBack);
    this.el.style.display = 'flex';
  }

  openMissions(completed: Record<string, { bestTimeSec: number; completions: number }>, credits: number): void {
    this.lastCompleted = completed;
    this.lastCredits = credits;
    this.renderMissions();
    this.el.style.display = 'flex';
  }

  private renderMissions(): void {
    const completedCount = Object.keys(this.lastCompleted).length;
    const rank = getExpeditionRank(completedCount, this.lastCredits);
    const items =
      this.filterTab === 'all' ? MISSIONS : MISSIONS.filter((m) => m.category === this.filterTab);

    this.content.className = 'sim-surface-strong rounded-md w-full max-w-3xl max-h-[85vh] overflow-y-auto sim-scroll p-6 sm:p-7';
    this.content.innerHTML = `
      <div class="flex items-center justify-between mb-4">
        <div>
          <h2 class="font-display text-4xl font-bold text-[#f2f0ec]">Missions &amp; Challenges</h2>
          <p class="text-xs text-[#f2f0ec]/60 mt-0.5 font-mono-num">Rank: ${rank} · ${completedCount}/${MISSIONS.length} Completed · ${this.lastCredits.toLocaleString()} cr</p>
        </div>
        <button id="mis-back" class="sim-btn sim-btn-ghost">Back</button>
      </div>
      <div class="flex items-center gap-1 p-1 bg-white/6 rounded w-fit mb-4 text-xs">
        <button data-ft="all" class="px-3 py-1.5 rounded font-medium cursor-pointer ${this.filterTab === 'all' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60'}">All (${MISSIONS.length})</button>
        <button data-ft="mission" class="px-3 py-1.5 rounded font-medium cursor-pointer ${this.filterTab === 'mission' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60'}">Missions (6)</button>
        <button data-ft="challenge" class="px-3 py-1.5 rounded font-medium cursor-pointer ${this.filterTab === 'challenge' ? 'bg-white/16 text-[#f2f0ec]' : 'text-[#f2f0ec]/60'}">Challenges (5)</button>
      </div>
      <div id="mis-list" class="grid grid-cols-1 md:grid-cols-2 gap-3.5"></div>
    `;

    this.content.querySelectorAll<HTMLButtonElement>('[data-ft]').forEach((b) => {
      b.addEventListener('click', () => {
        this.filterTab = b.dataset.ft as 'all' | 'mission' | 'challenge';
        this.renderMissions();
      });
    });

    const list = this.content.querySelector('#mis-list')!;
    for (const m of items) {
      const rec = this.lastCompleted[m.id];
      const envName = ENVIRONMENTS[m.environmentId].name;
      const card = document.createElement('div');
      card.className = 'rounded-md p-4 border border-white/12 bg-[#14171a] flex flex-col justify-between gap-3';
      card.innerHTML = `
        <div>
          <div class="flex items-center justify-between text-xs text-[#f2f0ec]/55">
            <span>${envName} · ${m.category === 'challenge' ? 'Challenge' : 'Mission'} · ${m.checkpoints.length} Gates</span>
            <span class="font-mono-num text-[#f59e0b]">+${m.reward} cr</span>
          </div>
          <h3 class="font-display text-2xl font-bold text-[#f2f0ec] mt-1">${m.title}</h3>
          <p class="text-xs text-[#f2f0ec]/68 mt-1 leading-relaxed">${m.objective}</p>
          <div class="text-[11px] text-[#f2f0ec]/50 mt-2 font-mono-num">
            ${rec ? `Best: ${formatTime(rec.bestTimeSec)} · ${rec.completions}×` : m.recommendedVehicle ? `Suggested: ${m.recommendedVehicle}` : 'Any vehicle'}
            ${m.noRolloverRequired ? ' · No rollover' : ''}
          </div>
        </div>
        <button class="sim-btn sim-btn-primary w-full min-h-[38px]">Start</button>
      `;
      card.querySelector('button')!.addEventListener('click', () => this.callbacks.onStartMission(m));
      list.appendChild(card);
    }

    this.content.querySelector('#mis-back')!.addEventListener('click', this.callbacks.onBack);
  }

  openMissionComplete(title: string, timeSec: number, reward: number, isNewBest: boolean): void {
    this.content.className = 'sim-surface-strong rounded-md w-full max-w-md p-7 text-center';
    this.content.innerHTML = `
      <div class="text-xs text-[#f59e0b] font-semibold tracking-wide mb-1">${isNewBest ? 'New Best Time' : 'Route Complete'}</div>
      <h2 class="font-display text-4xl font-bold text-[#f2f0ec]">${title}</h2>
      <div class="grid grid-cols-2 gap-4 py-5 my-5 border-y border-white/10">
        <div>
          <div class="text-xs text-[#f2f0ec]/55">Time</div>
          <div class="font-mono-num text-2xl font-bold text-[#f2f0ec] mt-0.5">${formatTime(timeSec)}</div>
        </div>
        <div>
          <div class="text-xs text-[#f2f0ec]/55">Reward</div>
          <div class="font-mono-num text-2xl font-bold text-[#f59e0b] mt-0.5">+${reward} cr</div>
        </div>
      </div>
      <div class="flex flex-col gap-2.5">
        <button id="mc-retry" class="sim-btn sim-btn-primary w-full">Drive Again</button>
        <button id="mc-free" class="sim-btn sim-btn-ghost w-full">Continue Free Roam</button>
      </div>
    `;
    this.content.querySelector('#mc-retry')!.addEventListener('click', this.callbacks.onRetryMission);
    this.content.querySelector('#mc-free')!.addEventListener('click', this.callbacks.onContinueFreeRoam);
    this.el.style.display = 'flex';
  }

  hide(): void {
    this.el.style.display = 'none';
  }
}
