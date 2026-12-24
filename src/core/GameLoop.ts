import { PHYSICS_CONFIG } from '../config/GameConfig';

/**
 * Decoupled fixed-timestep simulation loop with render interpolation
 * and software-WebGL frame pacing (`afterDraw`) so headless browsers never starve.
 */
export class GameLoop {
  private running = false;
  private rafId = 0;
  private timeoutId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private fpsSamples: number[] = [];
  private currentFps = 60;
  private gl: WebGL2RenderingContext | null = null;

  constructor(
    private readonly onFixedUpdate: (dt: number) => void,
    private readonly onRender: (alpha: number, frameDt: number) => void,
    private readonly isSoftwareGl: boolean,
    private readonly getContext: () => WebGL2RenderingContext | null,
  ) {}

  get fps(): number {
    return this.currentFps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.gl = this.getContext();
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = 0;
    }
  }

  private scheduleNext(): void {
    if (!this.running) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.gl;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.timeoutId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (!this.running) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.timeoutId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(cb, 80);
      }
    };
    this.timeoutId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (!this.running) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // Track smoothed FPS
    const instFps = 1 / rawDt;
    this.fpsSamples.push(instFps);
    if (this.fpsSamples.length > 30) this.fpsSamples.shift();
    let sum = 0;
    for (let i = 0; i < this.fpsSamples.length; i++) sum += this.fpsSamples[i];
    this.currentFps = Math.round(sum / this.fpsSamples.length);

    // Clamp frame delta to avoid spiral of death on tab switch
    const frameDt = Math.min(rawDt, PHYSICS_CONFIG.maxDeltaTime);
    this.accumulator += frameDt;

    const fixedDt = PHYSICS_CONFIG.fixedTimeStep;
    let steps = 0;
    while (this.accumulator >= fixedDt && steps < PHYSICS_CONFIG.maxSubSteps) {
      this.onFixedUpdate(fixedDt);
      this.accumulator -= fixedDt;
      steps++;
    }
    // Discard excess debt if frame spiked
    if (this.accumulator > fixedDt * 2) {
      this.accumulator = 0;
    }

    const alpha = Math.min(1, Math.max(0, this.accumulator / fixedDt));
    this.onRender(alpha, frameDt);

    this.scheduleNext();
  }
}
