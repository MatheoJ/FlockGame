import { BlurFilter, Container, Graphics, Renderer, RenderTexture, Sprite } from "pixi.js";

// ── Tuning constants ───────────────────────────────────────────────────────────

/** Radius of the pre-rendered circle used as each boid's glow disc. */
const GLOW_RADIUS = 11;

/** Alpha of each glow sprite before the BlurFilter blends them together. */
const GLOW_ALPHA = 0.5;

/**
 * Blur spread in pixels (quality is fixed at 1 pass for performance).
 * Higher = wider, softer bloom; lower = tighter, more crisp.
 */
const BLOOM_BLUR = 7;

/**
 * Only re-sync glow sprite positions every N rendered frames.
 *
 * The server sends boid positions at 20 Hz; at 60 fps that is one server
 * update per 3 render frames. Updating positions on every render frame
 * just re-writes the same values and marks sprites dirty for no reason.
 * Setting this to 3 means the bloom position is always within one server
 * tick of being correct, with no visible lag (blur radius is ~18 px).
 */
const BLOOM_UPDATE_INTERVAL = 3;

/**
 * Extra margin (world-units) around the viewport used when deciding whether
 * to hide a glow sprite. Sized to GLOW_RADIUS so half-visible circles are
 * never culled early.
 */
const CULL_MARGIN = GLOW_RADIUS;

/** How quickly the red damage flash decays (full fade in this many seconds). */
const DAMAGE_FADE_SECS = 0.55;

// ── ScreenEffects ─────────────────────────────────────────────────────────────

/**
 * Two screen-polish effects:
 *
 *  1. Bloom layer  — world-space glow discs rendered additively behind the
 *     selection/VFX layers. A single BlurFilter pass on the whole container
 *     costs one GPU pass and gives soft light bleed between nearby boids.
 *     Off-screen boids are culled and positions are only re-synced every
 *     BLOOM_UPDATE_INTERVAL frames to avoid redundant GPU dirty-marking.
 *
 *  2. Damage flash — screen-space red border vignette that appears when the
 *     player loses a boid, then decays smoothly.
 *
 * Call order each frame:
 *   update(dt, boids, playerColors, W, H)
 */
export class ScreenEffects {
  // ── Bloom ──────────────────────────────────────────────────────────────────
  private worldRef: Container;         // read-only reference for camera offset
  private glowContainer: Container;
  private glowPool = new Map<string, Sprite>(); // boidId → glow sprite
  private glowTexture!: RenderTexture;
  private bloomFrame = 0;

  // ── Damage flash ───────────────────────────────────────────────────────────
  private damageAlpha = 0;
  private damageFeedbackGfx!: Graphics; // added to screenStage in init()

  constructor(world: Container) {
    this.worldRef = world;

    // Bloom container sits directly above the boid layer in world-space.
    // Additive blend means the glow brightens what is already drawn beneath it.
    this.glowContainer = new Container();
    this.glowContainer.blendMode = "add";
    this.glowContainer.filters = [new BlurFilter({ strength: BLOOM_BLUR, quality: 1 })];
    world.addChild(this.glowContainer);
  }

  /**
   * Must be called once the PixiJS renderer is ready.
   * Creates GPU textures and adds the screen-space overlay to the stage.
   */
  init(renderer: Renderer, screenStage: Container): void {
    // Pre-render a solid white circle for glow sprites.
    // The blur filter on the parent container does the actual softening,
    // so no per-sprite radial gradient is needed.
    const gfx = new Graphics();
    gfx.setFillStyle({ color: 0xffffff, alpha: 1 });
    gfx.circle(GLOW_RADIUS, GLOW_RADIUS, GLOW_RADIUS);
    gfx.fill();
    this.glowTexture = RenderTexture.create({ width: GLOW_RADIUS * 2, height: GLOW_RADIUS * 2 });
    renderer.render({ container: gfx, target: this.glowTexture });
    gfx.destroy();

    // Screen-space overlay for the damage vignette.
    // Added after the world so it renders on top.
    this.damageFeedbackGfx = new Graphics();
    screenStage.addChild(this.damageFeedbackGfx);
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  /** Trigger the red damage flash (e.g. when the player loses a boid). */
  triggerDamageFeedback(): void {
    // Don't reduce alpha if already mid-flash (multiple losses in rapid succession).
    this.damageAlpha = Math.max(this.damageAlpha, 1.0);
  }

  /** Call every frame, before or after boid sprite updates. */
  update(
    dt: number,
    boids: Iterable<{ id: string; ownerId: string; x: number; y: number }>,
    playerColors: Map<string, number>,
    W: number,
    H: number,
  ): void {
    this.updateGlowLayer(boids, playerColors, W, H);
    this.updateDamageFeedback(dt, W, H);
  }

  destroy(): void {
    for (const spr of this.glowPool.values()) spr.destroy();
    this.glowPool.clear();
    this.glowTexture?.destroy(true);
    this.glowContainer.destroy();
    this.damageFeedbackGfx?.destroy();
  }

  // ── Private: bloom glow ────────────────────────────────────────────────────

  private updateGlowLayer(
    boids: Iterable<{ id: string; ownerId: string; x: number; y: number }>,
    playerColors: Map<string, number>,
    W: number,
    H: number,
  ): void {
    // Throttle: skip position re-sync on most frames.
    // Boid positions arrive from the server at 20 Hz; at 60 fps there are
    // ~3 render frames per server update, so syncing every 3rd frame always
    // captures the latest data with no perceptible lag for a blurry glow.
    this.bloomFrame++;
    if (this.bloomFrame % BLOOM_UPDATE_INTERVAL !== 0) return;

    // Camera offset: worldRef.x/y is set by the camera system each frame.
    // Viewport in world-space: visible x ∈ [-wx, W - wx], visible y ∈ [-wy, H - wy].
    const wx = this.worldRef.x;
    const wy = this.worldRef.y;
    const vLeft   = -wx - CULL_MARGIN;
    const vRight  = -wx + W + CULL_MARGIN;
    const vTop    = -wy - CULL_MARGIN;
    const vBottom = -wy + H + CULL_MARGIN;

    const seenIds = new Set<string>();

    for (const boid of boids) {
      seenIds.add(boid.id);

      let spr = this.glowPool.get(boid.id);
      if (!spr) {
        spr = new Sprite(this.glowTexture);
        spr.anchor.set(0.5);
        spr.alpha = GLOW_ALPHA;
        this.glowContainer.addChild(spr);
        this.glowPool.set(boid.id, spr);
      }

      // Cull off-screen boids: hiding the sprite removes it from the blur
      // FBO bounds, reducing the texture area the GPU must process.
      if (boid.x < vLeft || boid.x > vRight || boid.y < vTop || boid.y > vBottom) {
        spr.visible = false;
        continue;
      }

      spr.visible = true;
      spr.x = boid.x;
      spr.y = boid.y;
      spr.tint = playerColors.get(boid.ownerId) ?? 0xffffff;
    }

    // Remove glow sprites whose boids have been destroyed or captured away.
    for (const [id, spr] of this.glowPool) {
      if (!seenIds.has(id)) {
        this.glowContainer.removeChild(spr);
        spr.destroy();
        this.glowPool.delete(id);
      }
    }
  }

  // ── Private: damage feedback ───────────────────────────────────────────────

  private updateDamageFeedback(dt: number, W: number, H: number): void {
    if (this.damageAlpha <= 0) {
      this.damageFeedbackGfx.clear();
      return;
    }

    this.damageAlpha = Math.max(0, this.damageAlpha - dt / DAMAGE_FADE_SECS);

    const gfx = this.damageFeedbackGfx;
    const a = this.damageAlpha;
    gfx.clear();

    // Two concentric strokes give the outer glow + inner crispness.
    // Each stroke is centered on the rect edge, so half the width bleeds inward.
    gfx.setStrokeStyle({ width: 80, color: 0xff1111, alpha: a * 0.60 });
    gfx.rect(0, 0, W, H);
    gfx.stroke();

    gfx.setStrokeStyle({ width: 40, color: 0xff4433, alpha: a * 0.45 });
    gfx.rect(18, 18, W - 36, H - 36);
    gfx.stroke();
  }
}
