/**
 * Lightweight typed event bus decoupling physics/simulation from UI and audio.
 */

export type EventMap = {
  screenChanged: { screen: string };
  vehicleChanged: { vehicleId: string };
  environmentChanged: { environmentId: string };
  cameraChanged: { mode: string };
  impact: {
    intensity: number;
    point: { x: number; y: number; z: number };
    material: string;
    deltaSpeed?: number;
    impulseNs?: number;
    localDir?: { x: number; y: number; z: number };
    localPos?: { x: number; y: number; z: number };
  };
  vehicleDamaged: { hitZone: string; severity: number; newlyDamagedParts: string[]; isMetal: boolean; point: { x: number; y: number; z: number } };
  vehicleRepaired: { vehicleId: string };
  gearShift: { from: number; to: number };
  checkpointReached: { index: number; total: number; missionId: string };
  missionStarted: { missionId: string };
  missionCompleted: { missionId: string; timeSec: number; reward: number; isNewBest: boolean };
  missionFailed: { missionId: string; reason: string };
  vehicleRecovered: { vehicleId: string };
  rolloverDetected: { rolled: boolean };
  toast: { message: string; kind?: 'info' | 'success' | 'warn' };
};

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof EventMap, Set<Listener<unknown>>>();

  on<K extends keyof EventMap>(event: K, listener: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<unknown>);
    return () => this.off(event, listener);
  }

  off<K extends keyof EventMap>(event: K, listener: Listener<EventMap[K]>): void {
    this.listeners.get(event)?.delete(listener as Listener<unknown>);
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      listener(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
