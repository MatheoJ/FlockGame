import { Application, Container, Graphics, Sprite, Text } from "pixi.js";
import { GameState, BoidSchema } from "../../../server/src/schema/GameState";
import { Room } from "colyseus.js";
import { InputMode, PlayerInput, pointInPolygon } from "@flock/shared";
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  STAMINA_MAX,
  STAMINA_DRAIN_RATE,
  STAMINA_REGEN_RATE,
} from "@flock/shared";
import { VFX } from "./VFX";
import { createBoidTextures, BoidTextures, BOID_ANCHOR_X, BOID_ANCHOR_Y } from "./BoidTextures";

const EDGE_SIZE = 80;          // px band near screen edge that triggers scrolling
const EDGE_SCROLL_SPEED = 600; // px/sec at full edge

export class Renderer {
  private app: Application;
  private world: Container;
  private boidLayer: Container;
  private lassoGraphics: Graphics;
  private bgGraphics: Graphics;

  // Screen-space UI
  private staminaGfx: Graphics;
  private boostLabel: Text;
  private minimapGfx: Graphics;

  // Camera (edge-scroll, not boid-follow)
  private camX = WORLD_WIDTH / 2;
  private camY = WORLD_HEIGHT / 2;
  private hasSnappedToBoids = false;

  // Input state
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private isMouseDown = false;
  private lassoPoints: { x: number; y: number }[] = [];
  private isLassoing = false;
  private lassoCooldown = false;

  // Stamina
  private stamina = STAMINA_MAX;
  private isSpaceDown = false;

  // Lasso selection tracking (client-side for visuals)
  private selectedBoidIds = new Set<string>();

  // VFX
  private vfx!: VFX;

  // Boid textures (pre-rendered once)
  private boidTextures!: BoidTextures;

  // Boid sprite pool
  private boidSprites = new Map<string, Sprite>();

  // Player color cache
  private playerColors = new Map<string, number>();

  private mySessionId = "";
  private room: Room<GameState> | null = null;

  constructor() {
    this.app = new Application();
    this.world = new Container();
    this.boidLayer = new Container();
    this.lassoGraphics = new Graphics();
    this.bgGraphics = new Graphics();
    this.staminaGfx = new Graphics();
    this.minimapGfx = new Graphics();
    this.boostLabel = new Text({
      text: "BOOST",
      style: { fontFamily: "sans-serif", fontSize: 9, fill: 0x445566 },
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

    // World (scrollable)
    this.world.addChild(this.bgGraphics);
    this.world.addChild(this.boidLayer);
    this.world.addChild(this.lassoGraphics);
    this.vfx = new VFX(this.world);
    this.app.stage.addChild(this.world);

    // Pre-render boid textures and VFX particle texture
    this.boidTextures = createBoidTextures(this.app.renderer);
    this.vfx.init(this.app.renderer);

    // Screen-space UI (not part of world)
    this.app.stage.addChild(this.staminaGfx);
    this.app.stage.addChild(this.minimapGfx);
    this.boostLabel.anchor.set(0.5);
    this.app.stage.addChild(this.boostLabel);

    this.drawBackground();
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
        this.bgGraphics.setFillStyle({ color: 0x1a2a3a, alpha: 0.6 });
        this.bgGraphics.circle(gx, gy, 2);
        this.bgGraphics.fill();
      }
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private setupInput() {
    const canvas = this.app.canvas;

    canvas.addEventListener("mousemove", (e) => {
      this.mouseScreenX = e.clientX;
      this.mouseScreenY = e.clientY;
      if (this.isLassoing) {
        this.lassoPoints.push(this.screenToWorld(e.clientX, e.clientY));
      }
    });

    canvas.addEventListener("mousedown", (e) => {
      // Click on minimap → jump camera
      const minimapWorld = this.screenToMinimap(e.clientX, e.clientY);
      if (minimapWorld) {
        this.camX = minimapWorld.x;
        this.camY = minimapWorld.y;
        return; // don't trigger attract/lasso
      }

      if (e.button === 0) {
        this.isMouseDown = true;
        this.lassoCooldown = false;
        this.selectedBoidIds.clear();
      } else if (e.button === 2) {
        this.isLassoing = true;
        this.lassoPoints = [this.screenToWorld(e.clientX, e.clientY)];
      }
    });

    canvas.addEventListener("mouseup", (e) => {
      if (e.button === 0) {
        this.isMouseDown = false;
      } else if (e.button === 2 && this.isLassoing) {
        this.isLassoing = false;
        const lasso = [...this.lassoPoints];
        this.lassoPoints = [];
        this.lassoGraphics.clear();
        if (lasso.length > 2) {
          // Compute local selection for blue outlines
          this.selectedBoidIds.clear();
          const state = this.room?.state;
          if (state) {
            for (const boid of state.boids) {
              if (boid.ownerId === this.mySessionId && pointInPolygon(boid.x, boid.y, lasso)) {
                this.selectedBoidIds.add(boid.id);
              }
            }
          }
          // Downsample lasso before sending to avoid WebSocket payload limit
          const netLasso = this.downsampleLasso(lasso, 10);
          const MAX_LASSO_POINTS = 80;
          const capped = netLasso.length > MAX_LASSO_POINTS
            ? this.downsampleLasso(netLasso, Math.ceil(netLasso.length / MAX_LASSO_POINTS))
            : netLasso;
          const wp = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
          this.sendInput({ mode: "lasso", mouseX: wp.x, mouseY: wp.y, lasso: capped, isBoosting: false });
          this.lassoCooldown = true;
        }
      }
    });

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.isSpaceDown = true;
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.isSpaceDown = false;
    });
  }

  private screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: sx - this.world.x, y: sy - this.world.y };
  }

  /** If (sx,sy) is inside the minimap, return the corresponding world coords; else null. */
  private screenToMinimap(sx: number, sy: number): { x: number; y: number } | null {
    const H = window.innerHeight;
    const mapW = 160, mapH = 160;
    const mapX = 16, mapY = H - mapH - 16;
    if (sx >= mapX && sx <= mapX + mapW && sy >= mapY && sy <= mapY + mapH) {
      const worldX = ((sx - mapX) / mapW) * WORLD_WIDTH;
      const worldY = ((sy - mapY) / mapH) * WORLD_HEIGHT;
      return { x: worldX, y: worldY };
    }
    return null;
  }

  private setupVFXListener() {
    this.room?.onMessage("vfx", (events: { type: string; x: number; y: number; color: number }[]) => {
      for (const e of events) {
        if (e.type === "destroy") {
          this.vfx.spawnDestroy(e.x, e.y);
        } else if (e.type === "capture") {
          this.vfx.spawnCapture(e.x, e.y, e.color);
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

    // ── Edge-scroll camera ─────────────────────────────────────────────────
    let sdx = 0, sdy = 0;
    const mx = this.mouseScreenX, my = this.mouseScreenY;
    if (mx < EDGE_SIZE)      sdx -= (1 - mx / EDGE_SIZE) * EDGE_SCROLL_SPEED;
    if (mx > W - EDGE_SIZE)  sdx += (1 - (W - mx) / EDGE_SIZE) * EDGE_SCROLL_SPEED;
    if (my < EDGE_SIZE)      sdy -= (1 - my / EDGE_SIZE) * EDGE_SCROLL_SPEED;
    if (my > H - EDGE_SIZE)  sdy += (1 - (H - my) / EDGE_SIZE) * EDGE_SCROLL_SPEED;

    this.camX = Math.max(0, Math.min(WORLD_WIDTH, this.camX + sdx * dt));
    this.camY = Math.max(0, Math.min(WORLD_HEIGHT, this.camY + sdy * dt));
    this.world.x = W / 2 - this.camX;
    this.world.y = H / 2 - this.camY;

    // ── Stamina ────────────────────────────────────────────────────────────
    const isBoosting = this.isSpaceDown && this.stamina > 0;
    if (isBoosting) {
      this.stamina = Math.max(0, this.stamina - STAMINA_DRAIN_RATE * dt);
    } else {
      this.stamina = Math.min(STAMINA_MAX, this.stamina + STAMINA_REGEN_RATE * dt);
    }

    // ── Boid sprites ───────────────────────────────────────────────────────
    const currentIds = new Set<string>();
    for (const boid of state.boids) currentIds.add(boid.id);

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
    for (const boid of state.boids) {
      let spr = this.boidSprites.get(boid.id);
      if (!spr) {
        spr = new Sprite(tex.base);
        spr.anchor.set(BOID_ANCHOR_X, BOID_ANCHOR_Y);
        this.boidLayer.addChild(spr);
        this.boidSprites.set(boid.id, spr);
      }

      const color = this.playerColors.get(boid.ownerId) ?? 0xffffff;
      const isOwn = boid.ownerId === this.mySessionId;
      const isSelected = this.selectedBoidIds.has(boid.id);

      // Pick texture variant (no per-frame redraw, just a texture swap)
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
    const wp = this.screenToWorld(mx, my);
    let mode: InputMode = "idle";
    if (this.isMouseDown) mode = "attract";
    else if (this.isLassoing || this.lassoCooldown) mode = "lasso";
    this.sendInput({ mode, mouseX: wp.x, mouseY: wp.y, isBoosting });

    // ── Lasso visual (smooth spline, blue outline + white inner) ─────────
    if (this.isLassoing && this.lassoPoints.length > 2) {
      this.lassoGraphics.clear();
      // Downsample to avoid thousands of points
      const pts = this.downsampleLasso(this.lassoPoints, 6);
      // Outer blue glow
      this.lassoGraphics.setStrokeStyle({ width: 5, color: 0x3498db, alpha: 0.35 });
      this.drawSmoothPath(this.lassoGraphics, pts);
      this.lassoGraphics.stroke();
      // Inner white line
      this.lassoGraphics.setStrokeStyle({ width: 2, color: 0xffffff, alpha: 0.8 });
      this.drawSmoothPath(this.lassoGraphics, pts);
      this.lassoGraphics.stroke();
    }

    // ── Stamina gauge ──────────────────────────────────────────────────────
    this.drawStaminaGauge(isBoosting, W, H);

    // ── Minimap ──────────────────────────────────────────────────────────
    this.drawMinimap(state, W, H);

    // ── VFX particles ─────────────────────────────────────────────────────
    this.vfx.update(dt);

    // ── HUD ────────────────────────────────────────────────────────────────
    this.updateHUD(state);
  }

  // ── Lasso helpers ────────────────────────────────────────────────────────────

  /** Keep every N-th point so the spline isn't overly dense. */
  private downsampleLasso(pts: { x: number; y: number }[], skip: number): { x: number; y: number }[] {
    if (pts.length <= 4) return pts;
    const out: { x: number; y: number }[] = [pts[0]];
    for (let i = skip; i < pts.length - 1; i += skip) out.push(pts[i]);
    out.push(pts[pts.length - 1]); // always include last
    return out;
  }

  /** Draw a Catmull-Rom spline through the points. */
  private drawSmoothPath(gfx: Graphics, pts: { x: number; y: number }[]) {
    if (pts.length < 2) return;
    gfx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 2) {
      gfx.lineTo(pts[1].x, pts[1].y);
      return;
    }
    // Use quadratic curves through midpoints for smoothing
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midX = (p0.x + p1.x) / 2;
      const midY = (p0.y + p1.y) / 2;
      gfx.quadraticCurveTo(p0.x, p0.y, midX, midY);
    }
    // Finish at the last point
    const last = pts[pts.length - 1];
    gfx.lineTo(last.x, last.y);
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

    const mapW = 160, mapH = 160;
    const mapX = 16, mapY = H - mapH - 16;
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

  // ── HUD ────────────────────────────────────────────────────────────────────

  private updateHUD(state: GameState) {
    let myScore = 0, myBoids = 0;
    const rows: { name: string; score: number; color: number }[] = [];

    for (const [id, player] of state.players.entries()) {
      rows.push({ name: player.name, score: player.score, color: player.color });
      if (id === this.mySessionId) { myScore = player.score; myBoids = player.boidCount; }
    }

    rows.sort((a, b) => b.score - a.score);

    const boidEl = document.getElementById("boid-count");
    const scoreEl = document.getElementById("my-score");
    const listEl  = document.getElementById("score-list");

    if (boidEl)  boidEl.textContent  = `Boids: ${myBoids}`;
    if (scoreEl) scoreEl.textContent = `Score: ${myScore}`;
    if (listEl) {
      listEl.innerHTML = rows.slice(0, 8).map((r) =>
        `<div class="score-row">
          <span style="color:#${r.color.toString(16).padStart(6, "0")}">${r.name}</span>
          <span>${r.score}</span>
        </div>`
      ).join("");
    }
  }

  destroy() {
    this.app.destroy(true);
  }
}
