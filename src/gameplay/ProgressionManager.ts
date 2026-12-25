import type { GameState } from '../core/GameState';
import { SaveManager } from './SaveManager';

export function getExpeditionRank(completedCount: number, credits: number): string {
  if (completedCount >= 8 || credits >= 4200) return 'Summit Lead';
  if (completedCount >= 5 || credits >= 2200) return 'Overlander';
  if (completedCount >= 2 || credits >= 800) return 'Trailblazer';
  return 'Scout';
}

export class ProgressionManager {
  constructor(private readonly state: GameState) {}

  recordMissionComplete(missionId: string, timeSec: number, reward: number): boolean {
    const existing = this.state.completedMissions[missionId];
    const isNewBest = !existing || timeSec < existing.bestTimeSec;
    this.state.completedMissions[missionId] = {
      bestTimeSec: isNewBest ? timeSec : existing.bestTimeSec,
      completions: (existing?.completions ?? 0) + 1,
    };
    this.state.credits += reward;
    this.persist();
    return isNewBest;
  }

  recordDiscovery(checkpointId: string): boolean {
    if (this.state.discoveredCheckpoints.includes(checkpointId)) return false;
    this.state.discoveredCheckpoints.push(checkpointId);
    this.state.credits += 150;
    this.persist();
    return true;
  }

  persist(): void {
    SaveManager.save({
      selectedVehicle: this.state.vehicleId,
      unlockedVehicles: this.state.unlockedVehicles,
      selectedEnvironment: this.state.environmentId,
      credits: this.state.credits,
      completedMissions: this.state.completedMissions,
      discoveredCheckpoints: this.state.discoveredCheckpoints,
      customizations: this.state.customizations,
      builds: this.state.builds,
      settings: this.state.settings,
    });
  }

  resetAll(): void {
    const fresh = SaveManager.reset();
    this.state.vehicleId = fresh.selectedVehicle;
    this.state.unlockedVehicles = fresh.unlockedVehicles;
    this.state.environmentId = fresh.selectedEnvironment;
    this.state.credits = fresh.credits;
    this.state.completedMissions = fresh.completedMissions;
    this.state.discoveredCheckpoints = fresh.discoveredCheckpoints;
    this.state.customizations = fresh.customizations;
    this.state.builds = fresh.builds;
    this.state.settings = fresh.settings;
  }
}
