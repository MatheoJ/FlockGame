/**
 * Decorative boid flocks on the lobby/home screen.
 * Renders several small groups of boids wandering autonomously
 * behind the lobby UI using a lightweight PixiJS application.
 */

import { Application, Graphics } from "pixi.js";
import { PLAYER_COLORS } from "@flock/shared";

interface HomeBoid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  group: number;
}

const BOID_COUNT = 60;
const GROUP_COUNT = 4;
const SPEED = 80;
const MAX_FORCE = 120;
const SEP_RADIUS = 22;
const ALI_RADIUS = 70;
const COH_RADIUS = 90;

export class HomeAnimation {
  private app: Application;
  private boids: HomeBoid[] = [];
  private gfx: Graphics;
  private waypoints: { x: number; y: number }[] = [];
  private waypointTimers: number[] = [];

  constructor() {
    this.app = new Application();
    this.gfx = new Graphics();
  }

  async init(container: HTMLElement) {
    await this.app.init({
      resizeTo: window,
      backgroundColor: 0x0a0a0f,
      antialias: true,
    });
    container.appendChild(this.app.canvas);
    this.app.stage.addChild(this.gfx);

    const W = window.innerWidth;
    const H = window.innerHeight;

    // Init group waypoints
    for (let g = 0; g < GROUP_COUNT; g++) {
      this.waypoints.push({ x: Math.random() * W, y: Math.random() * H });
      this.waypointTimers.push(2 + Math.random() * 3);
    }

    // Spawn boids in groups
    for (let i = 0; i < BOID_COUNT; i++) {
      const group = i % GROUP_COUNT;
      const wp = this.waypoints[group];
      const angle = Math.random() * Math.PI * 2;
      this.boids.push({
        x: wp.x + (Math.random() - 0.5) * 120,
        y: wp.y + (Math.random() - 0.5) * 120,
        vx: Math.cos(angle) * SPEED * 0.5,
        vy: Math.sin(angle) * SPEED * 0.5,
        color: PLAYER_COLORS[group % PLAYER_COLORS.length],
        group,
      });
    }

    this.app.ticker.add(() => this.tick());
  }

  private tick() {
    const dt = this.app.ticker.deltaMS / 1000;
    const W = window.innerWidth;
    const H = window.innerHeight;

    // Update waypoints
    for (let g = 0; g < GROUP_COUNT; g++) {
      this.waypointTimers[g] -= dt;
      if (this.waypointTimers[g] <= 0) {
        this.waypoints[g] = { x: Math.random() * W, y: Math.random() * H };
        this.waypointTimers[g] = 3 + Math.random() * 4;
      }
    }

    // Physics
    for (const boid of this.boids) {
      const allies = this.boids.filter((b) => b.group === boid.group && b !== boid);
      let fx = 0, fy = 0;

      // Flocking
      let sepX = 0, sepY = 0;
      let aliVx = 0, aliVy = 0, aliC = 0;
      let cohX = 0, cohY = 0, cohC = 0;

      for (const other of allies) {
        const dx = boid.x - other.x;
        const dy = boid.y - other.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < SEP_RADIUS * SEP_RADIUS && dSq > 0.01) {
          sepX += dx / dSq;
          sepY += dy / dSq;
        }
        if (dSq < ALI_RADIUS * ALI_RADIUS) {
          aliVx += other.vx; aliVy += other.vy; aliC++;
        }
        if (dSq < COH_RADIUS * COH_RADIUS) {
          cohX += other.x; cohY += other.y; cohC++;
        }
      }

      const sepLen = Math.sqrt(sepX * sepX + sepY * sepY);
      if (sepLen > 0) { fx += (sepX / sepLen) * MAX_FORCE * 1.5; fy += (sepY / sepLen) * MAX_FORCE * 1.5; }
      if (aliC > 0) {
        const ax = aliVx / aliC, ay = aliVy / aliC;
        const al = Math.sqrt(ax * ax + ay * ay);
        if (al > 0) { fx += ((ax / al) * SPEED - boid.vx) * 0.8; fy += ((ay / al) * SPEED - boid.vy) * 0.8; }
      }
      if (cohC > 0) {
        const cx = cohX / cohC - boid.x, cy = cohY / cohC - boid.y;
        const cl = Math.sqrt(cx * cx + cy * cy);
        if (cl > 0) { fx += (cx / cl) * MAX_FORCE * 0.6; fy += (cy / cl) * MAX_FORCE * 0.6; }
      }

      // Waypoint attraction
      const wp = this.waypoints[boid.group];
      const dx = wp.x - boid.x, dy = wp.y - boid.y;
      const dl = Math.sqrt(dx * dx + dy * dy);
      if (dl > 1) { fx += (dx / dl) * MAX_FORCE * 1.2; fy += (dy / dl) * MAX_FORCE * 1.2; }

      boid.vx += fx * dt;
      boid.vy += fy * dt;
      boid.vx *= 0.97;
      boid.vy *= 0.97;
      const speed = Math.sqrt(boid.vx * boid.vx + boid.vy * boid.vy);
      if (speed > SPEED) { boid.vx = (boid.vx / speed) * SPEED; boid.vy = (boid.vy / speed) * SPEED; }

      boid.x += boid.vx * dt;
      boid.y += boid.vy * dt;

      // Wrap
      if (boid.x < -20) boid.x += W + 40;
      if (boid.x > W + 20) boid.x -= W + 40;
      if (boid.y < -20) boid.y += H + 40;
      if (boid.y > H + 20) boid.y -= H + 40;
    }

    // Draw
    this.gfx.clear();
    for (const boid of this.boids) {
      const angle = Math.atan2(boid.vy, boid.vx);
      const s = 6;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const tipX = boid.x + cos * s;
      const tipY = boid.y + sin * s;
      const lx = boid.x + (-cos * 0.6 - sin * 0.55) * s;
      const ly = boid.y + (-sin * 0.6 + cos * 0.55) * s;
      const rx = boid.x + (-cos * 0.6 + sin * 0.55) * s;
      const ry = boid.y + (-sin * 0.6 - cos * 0.55) * s;
      const mx = boid.x + (-cos * 0.25) * s;
      const my = boid.y + (-sin * 0.25) * s;

      this.gfx.setFillStyle({ color: boid.color, alpha: 0.5 });
      this.gfx.moveTo(tipX, tipY);
      this.gfx.lineTo(lx, ly);
      this.gfx.lineTo(mx, my);
      this.gfx.lineTo(rx, ry);
      this.gfx.closePath();
      this.gfx.fill();
    }
  }

  destroy() {
    this.app.destroy(true);
  }
}
