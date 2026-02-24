import { Application, Container, Graphics, Sprite, Text } from "pixi.js";
import { GameState, BoidSchema } from "../../../server/src/schema/GameState";
import { Room } from "colyseus.js";
import { InputMode, PlayerInput } from "@flock/shared";
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  STAMINA_MAX,
  STAMINA_DRAIN_RATE,
  STAMINA_REGEN_RATE,
} from "@flock/shared";
import { VFX } from "./VFX";
import { createBoidTextures, BoidTextures, BOID_ANCHOR_X, BOID_ANCHOR_Y } from "./BoidTextures";
import { SelectionTool } from "./SelectionTool";
import { ScreenEffects } from "./ScreenEffects";
import { ClientPredictor } from "./ClientPredictor";
import { TouchControls } from "../ui/TouchControls";

const EDGE_SIZE = 80;          // px band near screen edge that triggers scrolling
const EDGE_SCROLL_SPEED = 600; // px/sec at full edge

export class Renderer {
  private app: Application;
  private world: Container;
  private boidLayer: Container;
  private selectionGraphics: Graphics;
  private bgGraphics: Graphics;

  // Screen-space UI
  private staminaGfx: Graphics;
  private boostLabel: Text;
  private minimapGfx: Graphics;
  private selectionModeLabel: Text;

  // Camera (edge-scroll, not boid-follow)
  private camX = WORLD_WIDTH / 2;
  private camY = WORLD_HEIGHT / 2;
  private hasSnappedToBoids = false;

  // Input state
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private isMouseDown = false;

  // Selection tool (owns lasso/rect state, hit-testing, and shape rendering)
  private selectionTool = new SelectionTool();

  // True after a selection is committed; keeps server mode="lasso" until left-click
  private hasActiveSelection = false;

  // Stamina
  private stamina = STAMINA_MAX;
  private isSpaceDown = false;

  // Touch support
  private isMobile = false;
  private touchControls = new TouchControls();
  private primaryPointerId: number | null = null;

  // VFX
  private vfx!: VFX;
  private screenEffects!: ScreenEffects;

  // Boid textures (pre-rendered once)
  private boidTextures!: BoidTextures;

  // Boid sprite pool
  private boidSprites = new Map<string, Sprite>();

  // Client-side prediction & reconciliation
  private predictor = new ClientPredictor();

  // Player color cache
  private playerColors = new Map<string, number>();

  private mySessionId = "";
  private room: Room<GameState> | null = null;

  constructor() {
    this.app = new Application();
    this.world = new Container();
    this.boidLayer = new Container();
    this.selectionGraphics = new Graphics();
    this.bgGraphics = new Graphics();
    this.staminaGfx = new Graphics();
    this.minimapGfx = new Graphics();
    this.boostLabel = new Text({
      text: "BOOST",
      style: { fontFamily: "sans-serif", fontSize: 9, fill: 0x445566 },
    });
    this.selectionModeLabel = new Text({
      text: "",
      style: { fontFamily: "sans-serif", fontSize: 10, fill: 0x8899aa },
    });
  }

  async init(room: Room<GameState>, sessionId: string) {
    this.room = room;
    this.mySessionId = sessionId;

    await this.app.init({
      resizeTo: window,
      backgroundColor: 0x0a0a0f,
      antialias: true,
    });

    document.body.appendChild(this.app.canvas);

    // World (scrollable) — layer order matters for blend modes:
    //   bgGraphics → boidLayer → bloom glow → selectionGraphics → VFX particles
    this.world.addChild(this.bgGraphics);
    this.world.addChild(this.boidLayer);
    this.screenEffects = new ScreenEffects(this.world); // adds bloom container here
    this.world.addChild(this.selectionGraphics);
    this.vfx = new VFX(this.world);
    this.app.stage.addChild(this.world);

    // Pre-render boid textures and VFX particle texture
    this.boidTextures = createBoidTextures(this.app.renderer);
    this.vfx.init(this.app.renderer);
    // ScreenEffects.init() must run after the renderer is ready and after
    // world is added to stage (so damage flash is drawn on top of world).
    this.screenEffects.init(this.app.renderer, this.app.stage);

    // Screen-space UI (not part of world)
    this.app.stage.addChild(this.staminaGfx);
    this.app.stage.addChild(this.minimapGfx);
    this.boostLabel.anchor.set(0.5);
    this.app.stage.addChild(this.boostLabel);
    this.selectionModeLabel.anchor.set(0.5);
    this.app.stage.addChild(this.selectionModeLabel);

    this.drawBackground();
    this.isMobile = this.touchControls.init();
    if (this.isMobile) {
      this.touchControls.onModeToggle = () => this.selectionTool.toggleMode();
      this.touchControls.onSelectToggle = (active) => {
        if (!active) {
          // SEL toggled off → clear selection and return to normal attract
          this.hasActiveSelection = false;
          this.selectionTool.clearSelection();
        }
      };
      this.app.canvas.style.touchAction = "none";
    }
    this.setupInput();
    this.setupVFXListener();

    this.app.ticker.add(() => this.tick());
  }

  // ── Background ─────────────────────────────────────────────────────────────

  private drawBackground() {
    this.bgGraphics.clear();
    this.bgGraphics.setStrokeStyle({ width: 3, color: 0x223344, alpha: 0.8 });
    this.bgGraphics.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.bgGraphics.stroke();

    const step = 150;
    for (let gx = 0; gx <= WORLD_WIDTH; gx += step) {
      for (let gy = 0; gy <= WORLD_HEIGHT; gy += step) {
        this.bgGraphics.setFillStyle({ color: 0x2a3d52, alpha: 0.85 });
        this.bgGraphics.circle(gx, gy, 2);
        this.bgGraphics.fill();
      }
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private setupInput() {
    const canvas = this.app.canvas;

    // ── Pointer events (work for both mouse and touch) ────────────────────

    canvas.addEventListener("pointermove", (e) => {
      // Primary pointer — track screen position + update selection drag
      if (!this.isMobile || e.pointerId === this.primaryPointerId) {
        this.mouseScreenX = e.clientX;
        this.mouseScreenY = e.clientY;
        this.selectionTool.updateSelection(this.screenToWorld(e.clientX, e.clientY));
      }
    });

    canvas.addEventListener("pointerdown", (e) => {
      // Click on minimap → jump camera
      const minimapWorld = this.screenToMinimap(e.clientX, e.clientY);
      if (minimapWorld) {
        this.camX = minimapWorld.x;
        this.camY = minimapWorld.y;
        return;
      }

      if (this.isMobile) {
        this.primaryPointerId = e.pointerId;
        this.mouseScreenX = e.clientX;
        this.mouseScreenY = e.clientY;

        if (this.touchControls.isSelectMode && !this.hasActiveSelection) {
          // SEL is active, no selection yet → start selection drag
          this.selectionTool.startSelection(this.screenToWorld(e.clientX, e.clientY));
        } else if (this.hasActiveSelection) {
          // Selection exists — finger down just tracks position; mode stays "lasso"
          // (isMouseDown stays false so mode won't override to "attract")
        } else {
          // Normal attract all boids
          this.isMouseDown = true;
        }
      } else {
        // Desktop: left = attract, right = selection
        if (e.button === 0) {
          this.isMouseDown = true;
          this.hasActiveSelection = false;
          this.selectionTool.clearSelection();
        } else if (e.button === 2) {
          this.selectionTool.startSelection(this.screenToWorld(e.clientX, e.clientY));
        }
      }
    });

    canvas.addEventListener("pointerup", (e) => {
      if (this.isMobile) {
        if (e.pointerId !== this.primaryPointerId) return;
        this.primaryPointerId = null;

        if (this.selectionTool.isSelecting()) {
          this.finishSelection();
          // SEL stays active (blue) — next touch will attract selected boids
        } else {
          this.isMouseDown = false;
        }
      } else {
        if (e.button === 0) {
          this.isMouseDown = false;
        } else if (e.button === 2 && this.selectionTool.isSelecting()) {
          this.finishSelection();
        }
      }
    });

    canvas.addEventListener("pointercancel", (e) => {
      if (e.pointerId === this.primaryPointerId) {
        this.primaryPointerId = null;
        this.isMouseDown = false;
      }
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    // ── Keyboard (desktop only, still works alongside pointer events) ─────

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.isSpaceDown = true;
      }
      if (e.code === "KeyS" && !e.repeat) {
        this.selectionTool.toggleMode();
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.isSpaceDown = false;
    });
  }

  /** Finalise a selection drag and send to server. */
  private finishSelection() {
    const state = this.room?.state;
    const polygon = this.selectionTool.endSelection(
      state?.boids ?? [],
      this.mySessionId,
    );
    this.selectionGraphics.clear();
    if (polygon) {
      const wp = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
      this.sendInput({ mode: "lasso", mouseX: wp.x, mouseY: wp.y, lasso: polygon, isBoosting: false });
      this.hasActiveSelection = true;
    }
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: sx - this.world.x, y: sy - this.world.y };
  }

  /** If (sx,sy) is inside the minimap, return the corresponding world coords; else null. */
  private screenToMinimap(sx: number, sy: number): { x: number; y: number } | null {
    const H = window.innerHeight;
    const mapSize = this.isMobile ? 110 : 160;
    const mapW = mapSize, mapH = mapSize;
    const mapPad = this.isMobile ? 12 : 16;
    const mapX = mapPad, mapY = H - mapH - mapPad;
    if (sx >= mapX && sx <= mapX + mapW && sy >= mapY && sy <= mapY + mapH) {
      const worldX = ((sx - mapX) / mapW) * WORLD_WIDTH;
      const worldY = ((sy - mapY) / mapH) * WORLD_HEIGHT;
      return { x: worldX, y: worldY };
    }
    return null;
  }

  private setupVFXListener() {
    type VfxEvent = { type: string; x: number; y: number; color: number; oldOwner?: string; newOwner?: string };
    this.room?.onMessage("vfx", (events: VfxEvent[]) => {
      for (const e of events) {
        if (e.type === "destroy") {
          this.vfx.spawnDestroy(e.x, e.y);
          if (e.oldOwner === this.mySessionId) {
            this.screenEffects.triggerDamageFeedback();
          }
        } else if (e.type === "capture") {
          this.vfx.spawnCapture(e.x, e.y, e.color);
          if (e.oldOwner === this.mySessionId) {
            // Enemy flanked one of our boids
            this.screenEffects.triggerDamageFeedback();
          } else if (e.newOwner === this.mySessionId) {
            // We converted an enemy boid — show floating +1
            this.vfx.spawnGainLabel(e.x, e.y, e.color);
          }
        }
      }
    });
  }

  private sendInput(input: PlayerInput) {
    this.room?.send("input", input);
  }

  // ── Game tick ──────────────────────────────────────────────────────────────

  private tick() {
    const state = this.room?.state;
    if (!state) return;

    const dt = this.app.ticker.deltaMS / 1000;
    const W = window.innerWidth;
    const H = window.innerHeight;

    // ── One-time snap to own boids ─────────────────────────────────────────
    if (!this.hasSnappedToBoids) {
      let cx = 0, cy = 0, count = 0;
      for (const boid of state.boids) {
        if (boid.ownerId === this.mySessionId) {
          cx += boid.x; cy += boid.y; count++;
        }
      }
      if (count > 0) {
        this.camX = cx / count;
        this.camY = cy / count;
        this.hasSnappedToBoids = true;
      }
    }

    // ── Camera movement ────────────────────────────────────────────────────
    const mx = this.mouseScreenX, my = this.mouseScreenY;
    if (this.isMobile) {
      // Virtual joystick drives camera on mobile (slower than desktop edge-scroll)
      const jx = this.touchControls.joystickDX;
      const jy = this.touchControls.joystickDY;
      if (jx !== 0 || jy !== 0) {
        this.camX += jx * EDGE_SCROLL_SPEED * 0.5 * dt;
        this.camY += jy * EDGE_SCROLL_SPEED * 0.5 * dt;
      }
    } else {
      // Edge-scroll on desktop
      let sdx = 0, sdy = 0;
      if (mx < EDGE_SIZE)      sdx -= (1 - mx / EDGE_SIZE) * EDGE_SCROLL_SPEED;
      if (mx > W - EDGE_SIZE)  sdx += (1 - (W - mx) / EDGE_SIZE) * EDGE_SCROLL_SPEED;
      if (my < EDGE_SIZE)      sdy -= (1 - my / EDGE_SIZE) * EDGE_SCROLL_SPEED;
      if (my > H - EDGE_SIZE)  sdy += (1 - (H - my) / EDGE_SIZE) * EDGE_SCROLL_SPEED;

      this.camX += sdx * dt;
      this.camY += sdy * dt;
    }
    this.camX = Math.max(0, Math.min(WORLD_WIDTH, this.camX));
    this.camY = Math.max(0, Math.min(WORLD_HEIGHT, this.camY));
    this.world.x = W / 2 - this.camX;
    this.world.y = H / 2 - this.camY;

    // ── Stamina ────────────────────────────────────────────────────────────
    const isBoosting = (this.isSpaceDown || this.touchControls.isBoosting) && this.stamina > 0;
    if (isBoosting) {
      this.stamina = Math.max(0, this.stamina - STAMINA_DRAIN_RATE * dt);
    } else {
      this.stamina = Math.min(STAMINA_MAX, this.stamina + STAMINA_REGEN_RATE * dt);
    }

    // ── Client-side prediction ─────────────────────────────────────────────
    const selectedIds = this.selectionTool.getSelectedBoidIds();
    const wp = this.screenToWorld(mx, my);
    let mode: InputMode = "idle";
    if (this.isMouseDown) mode = "attract";
    else if (this.selectionTool.isSelecting()) mode = "lasso";
    else if (this.hasActiveSelection && (this.isMobile ? this.primaryPointerId !== null : true)) mode = "lasso";

    // 1. Reconcile: blend predicted state toward latest server state
    this.predictor.reconcile(state.boids);

    // 2. Predict: run local physics for this frame
    this.predictor.predict(dt, this.mySessionId, mode, wp.x, wp.y, isBoosting, selectedIds);

    // ── Boid sprites ───────────────────────────────────────────────────────
    const currentIds = new Set<string>();
    for (const boid of this.predictor.values()) currentIds.add(boid.id);

    for (const [id, spr] of this.boidSprites) {
      if (!currentIds.has(id)) {
        this.boidLayer.removeChild(spr);
        spr.destroy();
        this.boidSprites.delete(id);
      }
    }

    for (const [id, player] of state.players.entries()) {
      this.playerColors.set(id, player.color);
    }

    const tex = this.boidTextures;
    for (const boid of this.predictor.values()) {
      let spr = this.boidSprites.get(boid.id);
      if (!spr) {
        spr = new Sprite(tex.base);
        spr.anchor.set(BOID_ANCHOR_X, BOID_ANCHOR_Y);
        this.boidLayer.addChild(spr);
        this.boidSprites.set(boid.id, spr);
      }

      const color = this.playerColors.get(boid.ownerId) ?? 0xffffff;
      const isOwn = boid.ownerId === this.mySessionId;
      const isSelected = selectedIds.has(boid.id);

      if (isSelected) {
        spr.texture = tex.selected;
      } else if (isOwn && isBoosting) {
        spr.texture = tex.boosting;
      } else if (isOwn) {
        spr.texture = tex.ownDefault;
      } else {
        spr.texture = tex.base;
      }

      spr.tint = color;
      spr.alpha = isOwn ? 1 : 0.85;
      spr.x = boid.x;
      spr.y = boid.y;
      spr.rotation = Math.atan2(boid.vy, boid.vx);
    }

    // ── Send input ─────────────────────────────────────────────────────────
    this.sendInput({ mode, mouseX: wp.x, mouseY: wp.y, isBoosting });

    // ── Selection visual ───────────────────────────────────────────────────
    this.selectionTool.draw(this.selectionGraphics);

    // ── Bloom glow + damage flash ──────────────────────────────────────────
    this.screenEffects.update(dt, state.boids, this.playerColors, W, H);

    // ── Stamina gauge ──────────────────────────────────────────────────────
    this.drawStaminaGauge(isBoosting, W, H);

    // ── Minimap ──────────────────────────────────────────────────────────
    this.drawMinimap(state, W, H);

    // ── Selection mode label ───────────────────────────────────────────────
    this.updateSelectionModeLabel(W, H);

    // ── VFX particles ─────────────────────────────────────────────────────
    this.vfx.update(dt);

    // ── HUD ────────────────────────────────────────────────────────────────
    this.updateHUD(state);
  }

  // ── Stamina gauge ──────────────────────────────────────────────────────────

  private drawStaminaGauge(isBoosting: boolean, W: number, H: number) {
    const gfx = this.staminaGfx;
    gfx.clear();

    const cx = W - 75;
    const cy = H - 75;
    const radius = 42;
    const strokeW = 7;

    // Arc spans 300° with a 60° gap at the bottom-center
    // In screen space (y-down), 90° points down.
    // Gap centered at 90°: starts at 120°, goes clockwise 300° to 60°.
    const DEG = Math.PI / 180;
    const startAngle = 120 * DEG;
    const totalSpan = 300 * DEG;

    // Background track
    gfx.setStrokeStyle({ width: strokeW, color: 0x1a2a3a, alpha: 1 });
    gfx.arc(cx, cy, radius, startAngle, startAngle + totalSpan, false);
    gfx.stroke();

    // Stamina fill
    if (this.stamina > 0) {
      const fillSpan = (this.stamina / STAMINA_MAX) * totalSpan;
      const color =
        this.stamina > 60 ? 0x4ade80 :
        this.stamina > 30 ? 0xfbbf24 : 0xf87171;
      gfx.setStrokeStyle({ width: strokeW, color, alpha: 1 });
      gfx.arc(cx, cy, radius, startAngle, startAngle + fillSpan, false);
      gfx.stroke();
    }

    // Gold dot in center when boosting
    if (isBoosting) {
      gfx.setFillStyle({ color: 0xffd700, alpha: 0.9 });
      gfx.circle(cx, cy, 5);
      gfx.fill();
    }

    // Label
    this.boostLabel.x = cx;
    this.boostLabel.y = cy + 16;
    this.boostLabel.style.fill = isBoosting ? 0xffd700 : 0x445566;
  }

  // ── Minimap ──────────────────────────────────────────────────────────────────

  private drawMinimap(state: GameState, W: number, H: number) {
    const gfx = this.minimapGfx;
    gfx.clear();

    const mapSize = this.isMobile ? 110 : 160;
    const mapW = mapSize, mapH = mapSize;
    const mapPad = this.isMobile ? 12 : 16;
    const mapX = mapPad, mapY = H - mapH - mapPad;
    const scaleX = mapW / WORLD_WIDTH;
    const scaleY = mapH / WORLD_HEIGHT;

    // Background
    gfx.setFillStyle({ color: 0x0a0a0f, alpha: 0.8 });
    gfx.rect(mapX, mapY, mapW, mapH);
    gfx.fill();

    // Border
    gfx.setStrokeStyle({ width: 1, color: 0x334455, alpha: 0.8 });
    gfx.rect(mapX, mapY, mapW, mapH);
    gfx.stroke();

    // Boid dots
    for (const boid of state.boids) {
      const color = this.playerColors.get(boid.ownerId) ?? 0xffffff;
      const isOwn = boid.ownerId === this.mySessionId;
      gfx.setFillStyle({ color, alpha: isOwn ? 1 : 0.6 });
      gfx.circle(mapX + boid.x * scaleX, mapY + boid.y * scaleY, isOwn ? 2 : 1.5);
      gfx.fill();
    }

    // Camera viewport rectangle
    const vpLeft = Math.max(0, this.camX - W / 2);
    const vpTop  = Math.max(0, this.camY - H / 2);
    const vpW    = Math.min(W, WORLD_WIDTH - vpLeft);
    const vpH    = Math.min(H, WORLD_HEIGHT - vpTop);
    gfx.setStrokeStyle({ width: 1, color: 0xffffff, alpha: 0.4 });
    gfx.rect(mapX + vpLeft * scaleX, mapY + vpTop * scaleY, vpW * scaleX, vpH * scaleY);
    gfx.stroke();
  }

  // ── Selection mode label ──────────────────────────────────────────────────────

  private updateSelectionModeLabel(W: number, H: number) {
    const mode = this.selectionTool.getMode();
    if (this.isMobile) {
      this.selectionModeLabel.text = "";
      this.touchControls.updateModeLabel(mode);
    } else {
      this.selectionModeLabel.text = mode === "lasso" ? "[S] LASSO" : "[S] RECT";
    }
    this.selectionModeLabel.x = W / 2;
    this.selectionModeLabel.y = H - 12;
  }

  // ── HUD ────────────────────────────────────────────────────────────────────

  private updateHUD(state: GameState) {
    let myScore = 0, myBoids = 0, myColor = 0xffffff;
    const rows: { name: string; score: number; color: number; isMe: boolean }[] = [];

    for (const [id, player] of state.players.entries()) {
      const isMe = id === this.mySessionId;
      rows.push({ name: player.name, score: player.score, color: player.color, isMe });
      if (isMe) { myScore = player.score; myBoids = player.boidCount; myColor = player.color; }
    }

    rows.sort((a, b) => b.score - a.score);

    const boidEl = document.getElementById("boid-count");
    const scoreEl = document.getElementById("my-score");
    const listEl  = document.getElementById("score-list");

    const hex = myColor.toString(16).padStart(6, "0");
    const dot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#${hex};margin-right:6px;vertical-align:middle"></span>`;
    if (boidEl)  boidEl.innerHTML  = `${dot}Boids: ${myBoids}`;
    if (scoreEl) scoreEl.innerHTML = `${dot}Score: ${myScore}`;

    if (listEl) {
      listEl.innerHTML = rows.slice(0, 8).map((r) => {
        const c = r.color.toString(16).padStart(6, "0");
        const bold = r.isMe ? "font-weight:bold;" : "";
        return `<div class="score-row">
          <span style="color:#${c};${bold}">${r.name}</span>
          <span style="${bold}">${r.score}</span>
        </div>`;
      }).join("");
    }
  }

  destroy() {
    this.app.destroy(true);
  }
}
