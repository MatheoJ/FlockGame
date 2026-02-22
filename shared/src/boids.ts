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

// Precomputed at module load — Math.cos is cheap but there is no reason
// to recompute an identical value thousands of times per second.
const COS_FLANK    = Math.cos(FLANK_ANGLE);    // ≈  0.5   (60°)
const COS_HEAD_ON  = Math.cos(HEAD_ON_ANGLE);  // ≈ -0.891 (153°)
const CAPTURE_DIST_SQ  = CAPTURE_DISTANCE * CAPTURE_DISTANCE;
const HEAD_ON_DIST_SQ  = HEAD_ON_DISTANCE * HEAD_ON_DISTANCE;

export type CombatResult = "none" | "head_on" | "a_flanks_b" | "b_flanks_a";

/**
 * Single-pass combat check between two enemy boids.
 *
 * Shares one squared-distance broad-phase (no sqrt for rejected pairs)
 * and one Math.sqrt for both flank direction normalizations, instead of
 * the previous pattern of three separate function calls each computing
 * their own distance.
 *
 * Precondition: a and b belong to different players.
 */
export function checkCombat(a: BoidState, b: BoidState): CombatResult {
  // Vector from a to b
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;

  // Broad-phase: bail out if beyond maximum interaction range.
  // CAPTURE_DISTANCE >= HEAD_ON_DISTANCE so this covers both.
  if (distSq > CAPTURE_DIST_SQ) return "none";

  // Head-on: both boids moving toward each other within HEAD_ON_DISTANCE.
  // dot(dirA, dirB) < cos(HEAD_ON_ANGLE) ≈ -0.891 means their velocities
  // are nearly antiparallel (angle > 153°).
  if (distSq <= HEAD_ON_DIST_SQ) {
    const dirA = vecNorm(a.vx, a.vy);
    const dirB = vecNorm(b.vx, b.vy);
    if (vecDot(dirA.x, dirA.y, dirB.x, dirB.y) < COS_HEAD_ON) {
      return "head_on";
    }
  }

  // Flank checks share a single sqrt and unit-vector computation.
  if (distSq === 0) return "none";
  const dist = Math.sqrt(distSq);
  const ux = dx / dist; // unit vector from a toward b
  const uy = dy / dist;

  // a flanks b: a is within FLANK_ANGLE of b's rear.
  // dot(b's forward, from-b-to-a) < -cos(FLANK_ANGLE) ≈ -0.5
  const dirB = vecNorm(b.vx, b.vy);
  if (vecDot(dirB.x, dirB.y, -ux, -uy) < -COS_FLANK) return "a_flanks_b";

  // b flanks a: b is within FLANK_ANGLE of a's rear.
  const dirA = vecNorm(a.vx, a.vy);
  if (vecDot(dirA.x, dirA.y, ux, uy) < -COS_FLANK) return "b_flanks_a";

  return "none";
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
