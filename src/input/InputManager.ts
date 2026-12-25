import type { GrabType, InputState } from '../types';

export interface ActionCallbacks {
  onToggleCamera?: () => void;
  onCycleWeather?: () => void;
  onToggleMap?: () => void;
  onToggleHud?: () => void;
  onTogglePause?: () => void;
  onLiftFastForward?: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private jumpWasHeld = false;
  private interactQueued = false;
  private resetQueued = false;
  private callbacks: ActionCallbacks = {};

  // Mouse orbit drag (especially handy on chairlifts or orbit cam)
  private pointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private dragDeltaX = 0;
  private dragDeltaY = 0;

  // Gamepad previous button edge detection
  private prevPadButtons: boolean[] = [];

  // External scripted input override (optional, for automated demo/verification)
  public scriptedOverride: Partial<InputState> | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: ActionCallbacks = {}) {
    this.callbacks = callbacks;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.pointerDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.pointerDragging) return;
      this.dragDeltaX += (e.clientX - this.lastPointerX) * 0.0055;
      this.dragDeltaY += (e.clientY - this.lastPointerY) * 0.0045;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });
    window.addEventListener('pointerup', () => {
      this.pointerDragging = false;
    });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      [
        'Space',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
      ].includes(code)
    ) {
      e.preventDefault();
    }

    const firstPress = !this.keys.has(code);
    this.keys.add(code);

    if (!firstPress) return;
    if (code === 'KeyF' || code === 'Enter') this.interactQueued = true;
    if (code === 'KeyR') this.resetQueued = true;
    if (code === 'KeyC') this.callbacks.onToggleCamera?.();
    if (code === 'KeyV') this.callbacks.onCycleWeather?.();
    if (code === 'KeyM' || code === 'Tab') {
      e.preventDefault();
      this.callbacks.onToggleMap?.();
    }
    if (code === 'KeyH') this.callbacks.onToggleHud?.();
    if (code === 'KeyP' || code === 'Escape') this.callbacks.onTogglePause?.();
    if (code === 'KeyT') this.callbacks.onLiftFastForward?.();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public vibrate(durationMs: number, weak = 0.25, strong = 0.15): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const act = (pad as Gamepad & { vibrationActuator?: { playEffect?: (...a: unknown[]) => void } }).vibrationActuator;
      if (act && typeof act.playEffect === 'function') {
        try {
          act.playEffect('dual-rumble', {
            startDelay: 0,
            duration: durationMs,
            weakMagnitude: Math.min(1, Math.max(0, weak)),
            strongMagnitude: Math.min(1, Math.max(0, strong)),
          });
        } catch {
          // Ignore unsupported browser haptics
        }
      }
      break;
    }
  }

  public poll(): InputState {
    // Keyboard baseline
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer += 1;

    let tuck = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;

    let pitch = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) pitch += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) pitch -= 1;

    let jumpHeld = this.keys.has('Space');

    let grab: GrabType = 'none';
    if (this.keys.has('KeyQ') || this.keys.has('KeyJ')) grab = 'mute';
    else if (this.keys.has('KeyE') || this.keys.has('KeyK')) grab = 'indy';
    else if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) grab = 'tail';
    else if (this.keys.has('KeyZ')) grab = 'nose';
    else if (this.keys.has('KeyX')) grab = 'japan';

    let cameraOrbitX = this.dragDeltaX;
    let cameraOrbitY = this.dragDeltaY;
    this.dragDeltaX = 0;
    this.dragDeltaY = 0;

    let interactPressed = this.interactQueued;
    let resetPressed = this.resetQueued;
    this.interactQueued = false;
    this.resetQueued = false;

    // Poll HTML5 Gamepad API (Xbox / PlayStation / Standard mapping)
    let gamepadConnected = false;
    let gamepadName = '';
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      gamepadConnected = true;
      gamepadName = pad.id;

      const deadzone = (v: number, dz = 0.12) => {
        if (Math.abs(v) < dz) return 0;
        return ((Math.abs(v) - dz) / (1 - dz)) * Math.sign(v);
      };

      const lx = deadzone(pad.axes[0] ?? 0, 0.11);
      const ly = deadzone(pad.axes[1] ?? 0, 0.14);
      const rx = deadzone(pad.axes[2] ?? 0, 0.14);
      const ry = deadzone(pad.axes[3] ?? 0, 0.14);

      if (Math.abs(lx) > Math.abs(steer)) steer = lx;
      if (Math.abs(ly) > 0.05) pitch = -ly; // Push forward for frontflip, pull back for backflip

      // Right trigger (7) = Tuck, Left trigger (6) = Brake/Slash
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > tuck) tuck = rt;
      if (lt > brake) brake = lt;

      // Also support left stick forward/back for tuck/brake if triggers aren't pressed
      if (ly < -0.35 && tuck < -ly) tuck = Math.min(1, (-ly - 0.25) / 0.75);
      if (ly > 0.35 && brake < ly) brake = Math.min(1, (ly - 0.25) / 0.75);

      // A button (0) = Jump / Crouch pop
      if (pad.buttons[0]?.pressed) jumpHeld = true;

      // Grab buttons: LB (4) = Mute, RB (5) = Indy, B (1) = Tail, Y (3) = Nose
      if (pad.buttons[4]?.pressed) grab = 'mute';
      else if (pad.buttons[5]?.pressed) grab = 'indy';
      else if (pad.buttons[1]?.pressed) grab = 'tail';
      else if (pad.buttons[3]?.pressed) grab = 'nose';

      // Right stick camera orbit
      cameraOrbitX += rx * 0.045;
      cameraOrbitY += ry * 0.032;

      // Edge-triggered controller actions
      const justPressed = (idx: number) =>
        Boolean(pad.buttons[idx]?.pressed) && !this.prevPadButtons[idx];

      if (justPressed(2)) interactPressed = true; // X = Board/Skip Lift
      if (justPressed(8)) this.callbacks.onToggleMap?.(); // Select/Back = Trail Map
      if (justPressed(9)) this.callbacks.onTogglePause?.(); // Start = Pause/Controls
      if (justPressed(12)) this.callbacks.onToggleCamera?.(); // D-Pad Up = Camera
      if (justPressed(13)) this.callbacks.onCycleWeather?.(); // D-Pad Down = Weather
      if (justPressed(14)) resetPressed = true; // D-Pad Left = Quick Reset
      if (justPressed(15)) this.callbacks.onLiftFastForward?.(); // D-Pad Right = Lift Fast-Forward

      this.prevPadButtons = pad.buttons.map((b) => b.pressed);
      break;
    }

    const jumpJustPressed = jumpHeld && !this.jumpWasHeld;
    const jumpJustReleased = !jumpHeld && this.jumpWasHeld;
    this.jumpWasHeld = jumpHeld;

    const state: InputState = {
      steer,
      tuck,
      brake,
      pitch,
      jumpHeld,
      jumpJustPressed,
      jumpJustReleased,
      grab,
      interactPressed,
      resetPressed,
      cameraOrbitX,
      cameraOrbitY,
      gamepadConnected,
      gamepadName,
    };

    if (this.scriptedOverride) {
      return { ...state, ...this.scriptedOverride };
    }
    return state;
  }
}
