// ── Mobile on-screen controls ─────────────────────────────────────────────────
// Only shown on touch-capable devices. Provides Boost (hold), Select toggle,
// and Mode switch (lasso / rect) buttons.

const CSS = /* css */ `
.touch-bar {
  position: fixed;
  bottom: 28px;
  z-index: 50;
  display: flex;
  gap: 10px;
  pointer-events: auto;
}
.touch-bar-left  { left: 16px; }
.touch-bar-right { right: 16px; }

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

  get isBoosting()   { return this._isBoosting; }
  get isSelectMode() { return this._isSelectMode; }

  /** Register a callback for when the mode button (lasso/rect) is tapped. */
  set onModeToggle(fn: () => void) { this._onModeToggle = fn; }

  /** Call once at startup. Injects CSS + DOM. No-ops on non-touch devices. */
  init(): boolean {
    if (!('ontouchstart' in window)) return false;

    // Inject CSS
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    // Left bar: Select + Mode
    const leftBar = document.createElement("div");
    leftBar.className = "touch-bar touch-bar-left";

    this.selectBtn = this.makeButton("SEL", "touch-btn");
    this.modeBtn   = this.makeButton("LASSO", "touch-btn");

    leftBar.appendChild(this.selectBtn);
    leftBar.appendChild(this.modeBtn);

    // Right bar: Boost
    const rightBar = document.createElement("div");
    rightBar.className = "touch-bar touch-bar-right";

    this.boostBtn = this.makeButton("BOOST", "touch-btn touch-btn-boost");
    rightBar.appendChild(this.boostBtn);

    document.body.appendChild(leftBar);
    document.body.appendChild(rightBar);

    // Select: tap to toggle
    this.selectBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._isSelectMode = !this._isSelectMode;
      this.selectBtn.classList.toggle("active", this._isSelectMode);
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

  private makeButton(label: string, className: string): HTMLElement {
    const btn = document.createElement("div");
    btn.className = className;
    btn.textContent = label;
    return btn;
  }
}
