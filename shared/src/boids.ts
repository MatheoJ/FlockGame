import { BoidState } from "./types";
import {
  BOID_SPEED,
  BOID_MAX_FORCE,
  BOID_RADIUS,
  SEPARATION_RADIUS,
  ALIGNMENT_RADIUS,
  COHESION_RADIUS,
  SEPARATION_WEIGHT,
  ALIGNMENT_WEIGHT,
  COHESION_WEIGHT,
  ATTRACTION_WEIGHT,
  ATTRACTION_RADIUS,
  FLANK_ANGLE,
  HEAD_ON_ANGLE,
  CAPTURE_DISTANCE,
  HEAD_ON_DISTANCE,
  WORLD_WIDTH,
  WORLD_HEIGHT,
} from "./constants";

// ── Vector helpers ────────────────────────────────────────────────────────────

export function vecAdd(ax: number, ay: number, bx: number, by: number) {
  return { x: ax + bx, y: ay + by };
}

export function vecScale(x: number, y: number, s: number) {
  return { x: x * s, y: y * s };
}

export function vecLen(x: number, y: number) {
  return Math.sqrt(x * x + y * y);
}

export function vecNorm(x: number, y: number) {
  const len = vecLen(x, y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

export function vecDot(ax: number, ay: number, bx: number, by: number) {
  return ax * bx + ay * by;
}

export function vecLimit(x: number, y: number, max: number) {
  const len = vecLen(x, y);
  if (len > max) return vecScale(x, y, max / len);
  return { x, y };
}

// ── Steering ──────────────────────────────────────────────────────────────────

function steer(
  boid: BoidState,
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const dx = targetX - boid.x;
  const dy = targetY - boid.y;
  const desired = vecNorm(dx, dy);
  const fx = desired.x * BOID_SPEED - boid.vx;
  const fy = desired.y * BOID_SPEED - boid.vy;
  return vecLimit(fx, fy, BOID_MAX_FORCE);
}

// ── Flocking rules ────────────────────────────────────────────────────────────

export function computeFlocking(
  boid: BoidState,
  allies: BoidState[]
): { x: number; y: number } {
  let sepX = 0, sepY = 0, sepCount = 0;
  let aliX = 0, aliY = 0, aliCount = 0;
  let cohX = 0, cohY = 0, cohCount = 0;

  for (const other of allies) {
    if (other.id === boid.id) continue;
    const dx = boid.x - other.x;
    const dy = boid.y - other.y;
    const dist = vecLen(dx, dy);

    if (dist < SEPARATION_RADIUS && dist > 0) {
      sepX += dx / dist;
      sepY += dy / dist;
      sepCount++;
    }
    if (dist < ALIGNMENT_RADIUS) {
      aliX += other.vx;
      aliY += other.vy;
      aliCount++;
    }
    if (dist < COHESION_RADIUS) {
      cohX += other.x;
      cohY += other.y;
      cohCount++;
    }
  }

  let fx = 0, fy = 0;

  if (sepCount > 0) {
    const s = steer(boid, boid.x + sepX / sepCount, boid.y + sepY / sepCount);
    fx += s.x * SEPARATION_WEIGHT;
    fy += s.y * SEPARATION_WEIGHT;
  }
  if (aliCount > 0) {
    const desired = vecNorm(aliX / aliCount, aliY / aliCount);
    const afX = vecLimit(desired.x * BOID_SPEED - boid.vx, desired.y * BOID_SPEED - boid.vy, BOID_MAX_FORCE);
    fx += afX.x * ALIGNMENT_WEIGHT;
    fy += afX.y * ALIGNMENT_WEIGHT;
  }
  if (cohCount > 0) {
    const s = steer(boid, cohX / cohCount, cohY / cohCount);
    fx += s.x * COHESION_WEIGHT;
    fy += s.y * COHESION_WEIGHT;
  }

  return { x: fx, y: fy };
}

// ── Mouse attraction ──────────────────────────────────────────────────────────

export function computeAttraction(
  boid: BoidState,
  mouseX: number,
  mouseY: number
): { x: number; y: number } {
  const dx = mouseX - boid.x;
  const dy = mouseY - boid.y;
  const dist = vecLen(dx, dy);
  if (dist > ATTRACTION_RADIUS) return { x: 0, y: 0 };
  const s = steer(boid, mouseX, mouseY);
  return vecScale(s.x, s.y, ATTRACTION_WEIGHT);
}

// ── World boundary (wrap-around) ──────────────────────────────────────────────

export function wrapPosition(boid: BoidState): void {
  if (boid.x < 0) boid.x += WORLD_WIDTH;
  if (boid.x > WORLD_WIDTH) boid.x -= WORLD_WIDTH;
  if (boid.y < 0) boid.y += WORLD_HEIGHT;
  if (boid.y > WORLD_HEIGHT) boid.y -= WORLD_HEIGHT;
}

// ── Integration ───────────────────────────────────────────────────────────────

export function integrateBoid(
  boid: BoidState,
  forceX: number,
  forceY: number,
  dt: number,
  maxSpeed: number = BOID_SPEED
): void {
  boid.vx += forceX * dt;
  boid.vy += forceY * dt;

  const speed = vecLen(boid.vx, boid.vy);
  if (speed > maxSpeed) {
    boid.vx = (boid.vx / speed) * maxSpeed;
    boid.vy = (boid.vy / speed) * maxSpeed;
  }

  boid.x += boid.vx * dt;
  boid.y += boid.vy * dt;
  wrapPosition(boid);
}

// ── Combat helpers ────────────────────────────────────────────────────────────

/**
 * Returns true if `attacker` is behind `target` (flanking).
 * "Behind" means attacker is within FLANK_ANGLE of target's rear.
 */
export function isFlanking(attacker: BoidState, target: BoidState): boolean {
  const dx = attacker.x - target.x;
  const dy = attacker.y - target.y;
  const dist = vecLen(dx, dy);
  if (dist > CAPTURE_DISTANCE + BOID_RADIUS * 2) return false;

  const targetDir = vecNorm(target.vx, target.vy);
  const toAttacker = vecNorm(dx, dy);
  const dot = vecDot(targetDir.x, targetDir.y, toAttacker.x, toAttacker.y);
  // dot < -cos(FLANK_ANGLE) means attacker is in rear cone
  return dot < -Math.cos(FLANK_ANGLE);
}

/**
 * Returns true if two boids are heading directly toward each other (head-on collision).
 */
export function isHeadOn(a: BoidState, b: BoidState): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = vecLen(dx, dy);
  if (dist > HEAD_ON_DISTANCE + BOID_RADIUS * 2) return false;

  const dirA = vecNorm(a.vx, a.vy);
  const dirB = vecNorm(b.vx, b.vy);
  const dot = vecDot(dirA.x, dirA.y, dirB.x, dirB.y);
  // Both moving toward each other -> dot close to -1
  return dot < -Math.cos(HEAD_ON_ANGLE);
}

// ── Lasso (point-in-polygon) ──────────────────────────────────────────────────

export function pointInPolygon(
  px: number,
  py: number,
  polygon: { x: number; y: number }[]
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
