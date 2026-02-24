// ── Mobile on-screen controls ─────────────────────────────────────────────────
// Only shown on touch-capable devices. Provides Boost (hold), Select toggle,
// Mode switch (lasso / rect) buttons, and a virtual joystick for camera.

const JOYSTICK_SIZE = 90;    // outer ring diameter
const JOYSTICK_KNOB = 34;    // inner knob diameter
const JOYSTICK_MAX  = 30;    // max knob displacement from center

const CSS = /* css */ `
.touch-bar {
  position: fixed;
  z-index: 50;
  display: flex;
  gap: 10px;
  pointer-events: auto;
}
/* Left bar: sits above minimap (minimap = 110×110 on mobile at left:12, bottom:12) */
.touch-bar-left  { left: 12px; bottom: 138px; }
/* Right bar: sits above stamina gauge (gauge center ≈ W-75, bottom ~75, r=42) */
.touch-bar-right { right: 16px; bottom: 150px; }

.touch-btn {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 2px solid rgba(255,255,255,0.25);
  background: rgba(0,0,0,0.45);
  color: rgba(255,255,255,0.7);
  font-size: 11px;
  font-family: monospace;
  display: flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition: background 0.12s, border-color 0.12s;
}
.touch-btn.active {
  background: rgba(96,165,250,0.35);
  border-color: #60a5fa;
  color: #fff;
}
.touch-btn-boost {
  width: 64px;
  height: 64px;
  font-size: 12px;
}
.touch-btn-boost.active {
  background: rgba(251,191,36,0.3);
  border-color: #fbbf24;
  color: #fbbf24;
}

/* ── Virtual joystick ─────────────────────────────────────────────────────── */
.vjoystick {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  width: ${JOYSTICK_SIZE}px;
  height: ${JOYSTICK_SIZE}px;
  border-radius: 50%;
  border: 2px solid rgba(255,255,255,0.15);
  background: rgba(0,0,0,0.3);
  z-index: 50;
  pointer-events: auto;
  touch-action: none;
}
.vjoystick-knob {
  position: absolute;
  width: ${JOYSTICK_KNOB}px;
  height: ${JOYSTICK_KNOB}px;
  border-radius: 50%;
  background: rgba(255,255,255,0.25);
  border: 2px solid rgba(255,255,255,0.35);
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  transition: background 0.1s;
}
.vjoystick-knob.active {
  background: rgba(255,255,255,0.4);
}
`;

export interface TouchControlsState {
  isBoosting: boolean;
  isSelectMode: boolean;
}

export class TouchControls {
  private _isBoosting = false;
  private _isSelectMode = false;
  private selectBtn!: HTMLElement;
  private modeBtn!: HTMLElement;
  private boostBtn!: HTMLElement;
  private _onModeToggle: (() => void) | null = null;
  private _onSelectToggle: ((active: boolean) => void) | null = null;

  // Virtual joystick state
  private _joystickDX = 0;
  private _joystickDY = 0;
  private joystickEl!: HTMLElement;
  private joystickKnob!: HTMLElement;
  private joystickPointerId: number | null = null;
  private joystickCenterX = 0;
  private joystickCenterY = 0;

  get isBoosting()   { return this._isBoosting; }
  get isSelectMode() { return this._isSelectMode; }

  /** Normalized joystick offset (-1 to 1 on each axis). */
  get joystickDX() { return this._joystickDX; }
  get joystickDY() { return this._joystickDY; }

  /** Register a callback for when the mode button (lasso/rect) is tapped. */
  set onModeToggle(fn: () => void) { this._onModeToggle = fn; }

  /** Register a callback for when the select button is toggled. */
  set onSelectToggle(fn: (active: boolean) => void) { this._onSelectToggle = fn; }

  /** Call once at startup. Injects CSS + DOM. No-ops on non-touch devices. */
  init(): boolean {
    if (!('ontouchstart' in window)) return false;

    // Inject CSS
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    // Left bar: Select + Mode (above minimap)
    const leftBar = document.createElement("div");
    leftBar.className = "touch-bar touch-bar-left";

    this.selectBtn = this.makeButton("SEL", "touch-btn");
    this.modeBtn   = this.makeButton("LASSO", "touch-btn");

    leftBar.appendChild(this.selectBtn);
    leftBar.appendChild(this.modeBtn);

    // Right bar: Boost (above stamina gauge)
    const rightBar = document.createElement("div");
    rightBar.className = "touch-bar touch-bar-right";

    this.boostBtn = this.makeButton("BOOST", "touch-btn touch-btn-boost");
    rightBar.appendChild(this.boostBtn);

    document.body.appendChild(leftBar);
    document.body.appendChild(rightBar);

    // ── Virtual joystick ─────────────────────────────────────────────────
    this.joystickEl = document.createElement("div");
    this.joystickEl.className = "vjoystick";

    this.joystickKnob = document.createElement("div");
    this.joystickKnob.className = "vjoystick-knob";
    this.joystickEl.appendChild(this.joystickKnob);
    document.body.appendChild(this.joystickEl);

    this.setupJoystickEvents();

    // ── Button events ────────────────────────────────────────────────────

    // Select: tap to toggle
    this.selectBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._isSelectMode = !this._isSelectMode;
      this.selectBtn.classList.toggle("active", this._isSelectMode);
      this._onSelectToggle?.(this._isSelectMode);
    });

    // Mode: tap to toggle lasso/rect
    this.modeBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._onModeToggle?.();
    });

    // Boost: hold
    this.boostBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._isBoosting = true;
      this.boostBtn.classList.add("active");
    });
    const endBoost = () => {
      this._isBoosting = false;
      this.boostBtn.classList.remove("active");
    };
    this.boostBtn.addEventListener("pointerup", endBoost);
    this.boostBtn.addEventListener("pointercancel", endBoost);
    this.boostBtn.addEventListener("pointerleave", endBoost);

    return true;
  }

  /** Update the mode label text (called by Renderer when mode changes). */
  updateModeLabel(mode: "lasso" | "rect") {
    if (this.modeBtn) this.modeBtn.textContent = mode === "lasso" ? "LASSO" : "RECT";
  }

  /** Clear select mode (e.g. after selection is committed). */
  clearSelectMode() {
    this._isSelectMode = false;
    this.selectBtn?.classList.remove("active");
  }

  // ── Private: joystick ──────────────────────────────────────────────────

  private setupJoystickEvents() {
    const el = this.joystickEl;

    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.joystickPointerId = e.pointerId;
      el.setPointerCapture(e.pointerId);

      const rect = el.getBoundingClientRect();
      this.joystickCenterX = rect.left + rect.width / 2;
      this.joystickCenterY = rect.top + rect.height / 2;
      this.updateJoystick(e.clientX, e.clientY);
      this.joystickKnob.classList.add("active");
    });

    el.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      e.preventDefault();
      this.updateJoystick(e.clientX, e.clientY);
    });

    const endJoystick = (e: PointerEvent) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this.joystickPointerId = null;
      this._joystickDX = 0;
      this._joystickDY = 0;
      this.joystickKnob.style.transform = "translate(-50%, -50%)";
      this.joystickKnob.classList.remove("active");
    };

    el.addEventListener("pointerup", endJoystick);
    el.addEventListener("pointercancel", endJoystick);
  }

  private updateJoystick(clientX: number, clientY: number) {
    let dx = clientX - this.joystickCenterX;
    let dy = clientY - this.joystickCenterY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > JOYSTICK_MAX) {
      dx = (dx / dist) * JOYSTICK_MAX;
      dy = (dy / dist) * JOYSTICK_MAX;
    }

    this._joystickDX = dx / JOYSTICK_MAX;
    this._joystickDY = dy / JOYSTICK_MAX;

    // Move knob visually
    const knobX = dx - JOYSTICK_KNOB / 2;
    const knobY = dy - JOYSTICK_KNOB / 2;
    this.joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  private makeButton(label: string, className: string): HTMLElement {
    const btn = document.createElement("div");
    btn.className = className;
    btn.textContent = label;
    return btn;
  }
}
