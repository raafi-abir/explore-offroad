import { createEmptyVehicleInput, type VehicleInput } from './VehicleInput';

/**
 * Keyboard & mouse input manager separating continuous held states from
 * edge-triggered just-pressed actions. Clears held keys on window blur.
 */
export class InputManager {
  private held = new Set<string>();
  private justPressed = new Set<string>();
  private mouseDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  public mouseDeltaX = 0;
  public mouseDeltaY = 0;
  public wheelDelta = 0;
  public readonly vehicleInput: VehicleInput = createEmptyVehicleInput();

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;
  private onWheelBound: (e: WheelEvent) => void;

  private listenersElement: HTMLElement | null = null;
  public onCameraToggle?: () => void;
  public onPauseToggle?: () => void;
  public onStartOrConfirm?: () => void;
  public onMuteToggle?: () => void;
  public onHeadlightToggle?: () => void;
  public onWeatherCycle?: () => void;
  public onPerfToggle?: () => void;
  public onWinchToggle?: () => void;
  public onBoardToggle?: () => void;
  public onWinchEndToggle?: () => void;
  public onWinchCycleAnchor?: () => void;
  public winchModeActive = false;

  constructor() {
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onBlurBound = () => this.clearAll();
    this.onPointerDownBound = (e) => this.handlePointerDown(e);
    this.onPointerMoveBound = (e) => this.handlePointerMove(e);
    this.onPointerUpBound = () => { this.mouseDragging = false; };
    this.onWheelBound = (e) => { this.wheelDelta += e.deltaY * 0.002; };
  }

  attach(element: HTMLElement): void {
    this.listenersElement = element;
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    element.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    element.addEventListener('wheel', this.onWheelBound, { passive: true });
  }

  detach(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    if (this.listenersElement) {
      this.listenersElement.removeEventListener('pointerdown', this.onPointerDownBound);
      this.listenersElement.removeEventListener('wheel', this.onWheelBound);
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
  }

  clearAll(): void {
    this.held.clear();
    this.justPressed.clear();
    this.mouseDragging = false;
  }

  clearJustPressed(): void {
    this.justPressed.clear();
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!this.held.has(code)) {
      this.justPressed.add(code);
      if (code === 'KeyC') this.onCameraToggle?.();
      if (code === 'Escape' || code === 'KeyP') this.onPauseToggle?.();
      if (code === 'KeyM') this.onMuteToggle?.();
      if (code === 'KeyH') this.onHeadlightToggle?.();
      if (code === 'KeyV') this.onWeatherCycle?.();
      if (code === 'KeyF') this.onWinchToggle?.();
      if (code === 'KeyB') this.onBoardToggle?.();
      if (code === 'KeyT' && this.winchModeActive) this.onWinchEndToggle?.();
      if (code === 'KeyG' && this.winchModeActive) this.onWinchCycleAnchor?.();
      if (code === 'F3') {
        e.preventDefault();
        this.onPerfToggle?.();
      }
      if (code === 'Enter') this.onStartOrConfirm?.();
    }
    this.held.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.held.delete(e.code);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button === 0 || e.button === 2) {
      this.mouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.mouseDragging) return;
    this.mouseDeltaX += e.clientX - this.lastMouseX;
    this.mouseDeltaY += e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  }

  isHeld(code: string): boolean {
    return this.held.has(code);
  }

  consumeJustPressed(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  isWinchAttachPressed(): boolean {
    return this.winchModeActive && this.consumeJustPressed('KeyE');
  }

  isWinchDetachPressed(): boolean {
    return this.winchModeActive && this.consumeJustPressed('KeyQ');
  }

  getWinchReelCommand(): number {
    if (!this.winchModeActive) return 0;
    const retract = this.held.has('KeyW') || this.held.has('ArrowUp');
    const extend = this.held.has('KeyS') || this.held.has('ArrowDown');
    if (retract && !extend) return -1;
    if (extend && !retract) return 1;
    return 0;
  }

  pollVehicleInput(): VehicleInput {
    const inWinch = this.winchModeActive;
    const forward = !inWinch && (this.held.has('KeyW') || this.held.has('ArrowUp'));
    const backward = !inWinch && (this.held.has('KeyS') || this.held.has('ArrowDown'));
    const left = this.held.has('KeyA') || this.held.has('ArrowLeft');
    const right = this.held.has('KeyD') || this.held.has('ArrowRight');

    this.vehicleInput.throttle = forward ? 1 : 0;
    this.vehicleInput.brake = backward ? 1 : 0;
    this.vehicleInput.steer = (left ? 1 : 0) - (right ? 1 : 0);
    this.vehicleInput.handbrake = this.held.has('Space');

    const sL = this.consumeJustPressed('ShiftLeft');
    const sR = this.consumeJustPressed('ShiftRight');
    const eKey = !inWinch && this.consumeJustPressed('KeyE');
    this.vehicleInput.shiftUpPressed = sL || sR || eKey;

    const cL = this.consumeJustPressed('ControlLeft');
    const cR = this.consumeJustPressed('ControlRight');
    const qKey = !inWinch && this.consumeJustPressed('KeyQ');
    this.vehicleInput.shiftDownPressed = cL || cR || qKey;
    this.vehicleInput.diffLockTogglePressed = this.consumeJustPressed('KeyL');
    this.vehicleInput.recoverPressed = this.consumeJustPressed('KeyR');

    return this.vehicleInput;
  }

  pollFreeCamMove(): { forward: number; right: number; up: number } {
    return {
      forward: (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0) - (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0),
      right: (this.held.has('KeyD') || this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('KeyA') || this.held.has('ArrowLeft') ? 1 : 0),
      up: (this.held.has('KeyE') ? 1 : 0) - (this.held.has('KeyQ') ? 1 : 0),
    };
  }

  consumeMouseDrag(): { dx: number; dy: number; wheel: number; dragging: boolean } {
    const dx = this.mouseDeltaX;
    const dy = this.mouseDeltaY;
    const wheel = this.wheelDelta;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    return { dx, dy, wheel, dragging: this.mouseDragging };
  }
}
