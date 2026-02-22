import { Graphics } from "pixi.js";
import { pointInPolygon } from "@flock/shared";

export type SelectionMode = "lasso" | "rect";

/** Minimal boid interface required for hit-testing. Keeps SelectionTool decoupled from Colyseus schema. */
interface SelectableBoid {
  id: string;
  ownerId: string;
  x: number;
  y: number;
}

/**
 * Manages the player's selection tool (lasso or rectangle).
 *
 * Responsibilities:
 *  - Track which mode is active and toggle between them.
 *  - Accumulate drag points during a selection gesture.
 *  - Hit-test boids against the completed shape to build selectedBoidIds.
 *  - Render the in-progress selection shape onto a given Graphics layer.
 *  - Return a network-ready polygon for sending to the server.
 *
 * This class owns no PixiJS display objects; the caller provides the Graphics
 * instance to draw into, so lifecycle management stays in the Renderer.
 */
export class SelectionTool {
  private mode: SelectionMode = "lasso";
  private active = false;

  // Lasso drag state
  private lassoPoints: { x: number; y: number }[] = [];

  // Rect drag state
  private rectStart: { x: number; y: number } | null = null;
  private rectCurrent: { x: number; y: number } | null = null;

  // Boids inside the last completed selection shape
  private selectedBoidIds = new Set<string>();

  // ── Mode ──────────────────────────────────────────────────────────────────

  toggleMode(): void {
    this.mode = this.mode === "lasso" ? "rect" : "lasso";
    // Cancel any in-progress drag so the new mode starts clean
    this.cancel();
  }

  getMode(): SelectionMode {
    return this.mode;
  }

  // ── Drag lifecycle ────────────────────────────────────────────────────────

  startSelection(worldPos: { x: number; y: number }): void {
    this.active = true;
    if (this.mode === "lasso") {
      this.lassoPoints = [{ ...worldPos }];
    } else {
      this.rectStart = { ...worldPos };
      this.rectCurrent = { ...worldPos };
    }
  }

  updateSelection(worldPos: { x: number; y: number }): void {
    if (!this.active) return;
    if (this.mode === "lasso") {
      this.lassoPoints.push({ ...worldPos });
    } else {
      this.rectCurrent = { ...worldPos };
    }
  }

  /**
   * Finalise the selection gesture.
   *
   * Hit-tests every boid against the full shape, then returns a
   * network-ready polygon (downsampled for lasso; 4 corners for rect).
   * Returns null if the shape was too small to be meaningful.
   */
  endSelection(
    boids: Iterable<SelectableBoid>,
    mySessionId: string,
  ): { x: number; y: number }[] | null {
    if (!this.active) return null;
    this.active = false;

    // Build both the full polygon (for accurate hit-testing) and the
    // network polygon (downsampled lasso, or the same 4-point rect).
    let hitPolygon: { x: number; y: number }[] | null;
    let netPolygon: { x: number; y: number }[] | null;

    if (this.mode === "lasso") {
      if (this.lassoPoints.length <= 2) {
        this.clearDragState();
        return null;
      }
      hitPolygon = [...this.lassoPoints];
      netPolygon = this.downsampleForNetwork(hitPolygon);
    } else {
      hitPolygon = this.buildRectPolygon();
      netPolygon = hitPolygon; // rect is already just 4 points
    }

    this.clearDragState();
    if (!hitPolygon || !netPolygon) return null;

    // Compute which of the player's boids fall inside the shape
    this.selectedBoidIds.clear();
    for (const boid of boids) {
      if (boid.ownerId === mySessionId && pointInPolygon(boid.x, boid.y, hitPolygon)) {
        this.selectedBoidIds.add(boid.id);
      }
    }

    return netPolygon;
  }

  isSelecting(): boolean {
    return this.active;
  }

  /** Cancel an in-progress drag without committing a selection. */
  cancel(): void {
    this.active = false;
    this.clearDragState();
  }

  // ── Selection state ───────────────────────────────────────────────────────

  getSelectedBoidIds(): ReadonlySet<string> {
    return this.selectedBoidIds;
  }

  clearSelection(): void {
    this.selectedBoidIds.clear();
  }

  // ── Rendering ─────────────────────────────────────────────────────────────

  /** Draw the current in-progress selection shape into `gfx`. Call every frame. */
  draw(gfx: Graphics): void {
    gfx.clear();
    if (!this.active) return;

    if (this.mode === "lasso" && this.lassoPoints.length > 2) {
      this.drawLasso(gfx);
    } else if (this.mode === "rect" && this.rectStart && this.rectCurrent) {
      this.drawRect(gfx);
    }
  }

  // ── Private: polygon builders ─────────────────────────────────────────────

  private buildRectPolygon(): { x: number; y: number }[] | null {
    if (!this.rectStart || !this.rectCurrent) return null;
    const { x: x1, y: y1 } = this.rectStart;
    const { x: x2, y: y2 } = this.rectCurrent;
    if (Math.abs(x2 - x1) < 5 && Math.abs(y2 - y1) < 5) return null; // too small
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
    return [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
  }

  /**
   * Downsample a lasso polygon for network transmission.
   * Reduces payload size while keeping the shape recognisable server-side.
   */
  private downsampleForNetwork(pts: { x: number; y: number }[]): { x: number; y: number }[] {
    const MAX_POINTS = 80;
    const coarse = this.downsample(pts, 10);
    return coarse.length > MAX_POINTS
      ? this.downsample(coarse, Math.ceil(coarse.length / MAX_POINTS))
      : coarse;
  }

  // ── Private: rendering helpers ────────────────────────────────────────────

  private drawLasso(gfx: Graphics): void {
    const pts = this.downsample(this.lassoPoints, 6);
    // Outer blue glow
    gfx.setStrokeStyle({ width: 5, color: 0x3498db, alpha: 0.35 });
    this.drawSmoothPath(gfx, pts);
    gfx.stroke();
    // Inner white line
    gfx.setStrokeStyle({ width: 2, color: 0xffffff, alpha: 0.8 });
    this.drawSmoothPath(gfx, pts);
    gfx.stroke();
  }

  private drawRect(gfx: Graphics): void {
    const { x: x1, y: y1 } = this.rectStart!;
    const { x: x2, y: y2 } = this.rectCurrent!;
    const x = Math.min(x1, x2), y = Math.min(y1, y2);
    const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    // Faint fill
    gfx.setFillStyle({ color: 0x3498db, alpha: 0.08 });
    gfx.rect(x, y, w, h);
    gfx.fill();
    // Outer blue glow
    gfx.setStrokeStyle({ width: 3, color: 0x3498db, alpha: 0.35 });
    gfx.rect(x, y, w, h);
    gfx.stroke();
    // Inner white line
    gfx.setStrokeStyle({ width: 1.5, color: 0xffffff, alpha: 0.8 });
    gfx.rect(x, y, w, h);
    gfx.stroke();
  }

  // ── Private: geometry utilities ───────────────────────────────────────────

  private clearDragState(): void {
    this.lassoPoints = [];
    this.rectStart = null;
    this.rectCurrent = null;
  }

  /** Keep every `skip`-th point, always preserving first and last. */
  private downsample(pts: { x: number; y: number }[], skip: number): { x: number; y: number }[] {
    if (pts.length <= 4) return pts;
    const out: { x: number; y: number }[] = [pts[0]];
    for (let i = skip; i < pts.length - 1; i += skip) out.push(pts[i]);
    out.push(pts[pts.length - 1]);
    return out;
  }

  /** Draw a Catmull-Rom spline through `pts` using quadratic midpoint curves. */
  private drawSmoothPath(gfx: Graphics, pts: { x: number; y: number }[]): void {
    if (pts.length < 2) return;
    gfx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 2) {
      gfx.lineTo(pts[1].x, pts[1].y);
      return;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      gfx.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
    }
    gfx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  }
}
