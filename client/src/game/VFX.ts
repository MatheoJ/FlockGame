import { Container, Graphics, RenderTexture, Sprite, Renderer } from "pixi.js";

interface ParticleData {
  sprite: Sprite;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface LineData {
  gfx: Graphics;
  x: number;
  y: number;
  angle: number;
  speed: number;
  length: number;
  color: number;
  life: number;
  maxLife: number;
}

const POOL_INITIAL = 64;

export class VFX {
  private container: Container;
  private active: ParticleData[] = [];
  private pool: Sprite[] = [];
  private texture!: RenderTexture;
  private activeLines: LineData[] = [];
  private linePool: Graphics[] = [];

  constructor(parent: Container) {
    this.container = new Container();
    parent.addChild(this.container);
  }

  /** Must be called once after the PixiJS renderer is ready. */
  init(renderer: Renderer) {
    // Pre-render a small white circle texture (6px radius)
    const gfx = new Graphics();
    gfx.setFillStyle({ color: 0xffffff, alpha: 1 });
    gfx.circle(6, 6, 6);
    gfx.fill();
    this.texture = RenderTexture.create({ width: 12, height: 12 });
    renderer.render({ container: gfx, target: this.texture });
    gfx.destroy();

    // Pre-allocate sprite pool
    for (let i = 0; i < POOL_INITIAL; i++) {
      this.pool.push(this.createSprite());
    }
  }

  private createSprite(): Sprite {
    const s = new Sprite(this.texture);
    s.anchor.set(0.5);
    s.visible = false;
    this.container.addChild(s);
    return s;
  }

  private acquire(): Sprite {
    const s = this.pool.pop() ?? this.createSprite();
    s.visible = true;
    return s;
  }

  private release(s: Sprite) {
    s.visible = false;
    this.pool.push(s);
  }

  /** Red/orange burst when two boids destroy each other head-on. */
  spawnDestroy(x: number, y: number) {
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 60 + Math.random() * 100;
      const color = Math.random() > 0.5 ? 0xe74c3c : 0xf39c12;
      this.emit(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, color, 0.4 + Math.random() * 0.2, 0.5);
    }
  }

  /** Radiating line streaks when a boid gets captured (flanked). */
  spawnCapture(x: number, y: number, newColor: number) {
    const count = 6;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 80 + Math.random() * 60;
      const length = 10 + Math.random() * 8;
      const color = i % 2 === 0 ? newColor : 0x3498db;
      this.emitLine(x, y, angle, speed, length, color, 0.35 + Math.random() * 0.15);
    }
  }

  private acquireLine(): Graphics {
    return this.linePool.pop() ?? this.createLine();
  }

  private createLine(): Graphics {
    const g = new Graphics();
    g.visible = false;
    this.container.addChild(g);
    return g;
  }

  private releaseLine(g: Graphics) {
    g.visible = false;
    this.linePool.push(g);
  }

  private emitLine(x: number, y: number, angle: number, speed: number, length: number, color: number, maxLife: number) {
    const gfx = this.acquireLine();
    gfx.visible = true;
    gfx.alpha = 1;
    this.activeLines.push({ gfx, x, y, angle, speed, length, color, life: maxLife, maxLife });
  }

  private emit(x: number, y: number, vx: number, vy: number, color: number, maxLife: number, scale: number) {
    const sprite = this.acquire();
    sprite.x = x;
    sprite.y = y;
    sprite.tint = color;
    sprite.alpha = 1;
    sprite.scale.set(scale);
    this.active.push({ sprite, vx, vy, life: maxLife, maxLife });
  }

  update(dt: number) {
    // Sprite particles (destroy VFX)
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.release(p.sprite);
        this.active[i] = this.active[this.active.length - 1];
        this.active.pop();
        continue;
      }
      p.vx *= 1 - 2.5 * dt;
      p.vy *= 1 - 2.5 * dt;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      const t = p.life / p.maxLife;
      p.sprite.alpha = t;
      p.sprite.scale.set((0.5 + 0.5 * t) * 0.5);
    }

    // Line particles (capture VFX)
    for (let i = this.activeLines.length - 1; i >= 0; i--) {
      const l = this.activeLines[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.releaseLine(l.gfx);
        this.activeLines[i] = this.activeLines[this.activeLines.length - 1];
        this.activeLines.pop();
        continue;
      }
      // Move outward
      l.x += Math.cos(l.angle) * l.speed * dt;
      l.y += Math.sin(l.angle) * l.speed * dt;
      l.speed *= 1 - 2.0 * dt;

      const t = l.life / l.maxLife;
      const curLen = l.length * (0.3 + 0.7 * t);
      const dx = Math.cos(l.angle) * curLen;
      const dy = Math.sin(l.angle) * curLen;

      l.gfx.clear();
      l.gfx.setStrokeStyle({ width: 2, color: l.color, alpha: t });
      l.gfx.moveTo(l.x - dx * 0.5, l.y - dy * 0.5);
      l.gfx.lineTo(l.x + dx * 0.5, l.y + dy * 0.5);
      l.gfx.stroke();
    }
  }

  destroy() {
    for (const p of this.active) p.sprite.destroy();
    for (const s of this.pool) s.destroy();
    for (const l of this.activeLines) l.gfx.destroy();
    for (const g of this.linePool) g.destroy();
    this.active.length = 0;
    this.pool.length = 0;
    this.activeLines.length = 0;
    this.linePool.length = 0;
    this.texture?.destroy(true);
    this.container.destroy();
  }
}
