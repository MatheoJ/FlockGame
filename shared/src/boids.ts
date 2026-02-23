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
  VELOCITY_DAMPING,
  MIN_SPEED,
} from "./constants";

// ── Vector helpers ────────────────────────────────────────────────────────────

export function vecLen(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

export function vecNorm(x: number, y: number): { x: number; y: number } {
  const len = vecLen(x, y);
  if (len === 0) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

export function vecDot(ax: number, ay: number, bx: number, by: number): number {
  return ax * bx + ay * by;
}

function clampForce(fx: number, fy: number, max: number): { x: number; y: number } {
  const len = vecLen(fx, fy);
  if (len <= max) return { x: fx, y: fy };
  const s = max / len;
  return { x: fx * s, y: fy * s };
}

// ── Steering ──────────────────────────────────────────────────────────────────

/**
 * Seek-style steering: desired velocity toward target minus current velocity,
 * clamped to max force. This produces smooth, gradual turns.
 */
function steerToward(
  boid: BoidState,
  targetX: number,
  targetY: number,
  speed: number = BOID_SPEED
): { x: number; y: number } {
  const dx = targetX - boid.x;
  const dy = targetY - boid.y;
  const len = vecLen(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  // Desired velocity toward target at given speed
  const desX = (dx / len) * speed;
  const desY = (dy / len) * speed;
  return clampForce(desX - boid.vx, desY - boid.vy, BOID_MAX_FORCE);
}

// ── Flocking rules ────────────────────────────────────────────────────────────

export function computeFlocking(
  boid: BoidState,
  allies: BoidState[]
): { x: number; y: number } {
  let sepX = 0, sepY = 0;
  let aliVx = 0, aliVy = 0, aliCount = 0;
  let cohX = 0, cohY = 0, cohCount = 0;

  const sepRadSq = SEPARATION_RADIUS * SEPARATION_RADIUS;
  const aliRadSq = ALIGNMENT_RADIUS * ALIGNMENT_RADIUS;
  const cohRadSq = COHESION_RADIUS * COHESION_RADIUS;

  for (const other of allies) {
    if (other.id === boid.id) continue;
    const dx = boid.x - other.x;
    const dy = boid.y - other.y;
    const distSq = dx * dx + dy * dy;

    // Separation: inverse-square falloff for smooth repulsion
    if (distSq < sepRadSq && distSq > 0.01) {
      const strength = 1 / distSq; // stronger when closer, smooth falloff
      sepX += dx * strength;
      sepY += dy * strength;
    }

    // Alignment: average neighbor velocity
    if (distSq < aliRadSq) {
      aliVx += other.vx;
      aliVy += other.vy;
      aliCount++;
    }

    // Cohesion: average neighbor position
    if (distSq < cohRadSq) {
      cohX += other.x;
      cohY += other.y;
      cohCount++;
    }
  }

  let fx = 0, fy = 0;

  // Separation — normalize accumulated inverse-square vector, then steer
  const sepLen = vecLen(sepX, sepY);
  if (sepLen > 0) {
    const s = steerToward(boid, boid.x + sepX / sepLen, boid.y + sepY / sepLen);
    fx += s.x * SEPARATION_WEIGHT;
    fy += s.y * SEPARATION_WEIGHT;
  }

  // Alignment — steer velocity toward average neighbor heading
  if (aliCount > 0) {
    const avgVx = aliVx / aliCount;
    const avgVy = aliVy / aliCount;
    const avgLen = vecLen(avgVx, avgVy);
    if (avgLen > 0) {
      const desX = (avgVx / avgLen) * BOID_SPEED - boid.vx;
      const desY = (avgVy / avgLen) * BOID_SPEED - boid.vy;
      const a = clampForce(desX, desY, BOID_MAX_FORCE);
      fx += a.x * ALIGNMENT_WEIGHT;
      fy += a.y * ALIGNMENT_WEIGHT;
    }
  }

  // Cohesion — steer toward center of nearby boids
  if (cohCount > 0) {
    const s = steerToward(boid, cohX / cohCount, cohY / cohCount);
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
  if (dist > ATTRACTION_RADIUS || dist < 1) return { x: 0, y: 0 };
  // Ramp force: weaker at edge of radius, stronger close to mouse
  const ramp = 1 - dist / ATTRACTION_RADIUS;
  const s = steerToward(boid, mouseX, mouseY);
  return { x: s.x * ATTRACTION_WEIGHT * (0.4 + 0.6 * ramp), y: s.y * ATTRACTION_WEIGHT * (0.4 + 0.6 * ramp) };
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
  // Apply forces
  boid.vx += forceX * dt;
  boid.vy += forceY * dt;

  // Velocity damping — smooth out jitter
  boid.vx *= VELOCITY_DAMPING;
  boid.vy *= VELOCITY_DAMPING;

  // Clamp speed
  const speed = vecLen(boid.vx, boid.vy);
  if (speed > maxSpeed) {
    boid.vx = (boid.vx / speed) * maxSpeed;
    boid.vy = (boid.vy / speed) * maxSpeed;
  } else if (speed > 0 && speed < MIN_SPEED) {
    // Maintain minimum speed so boids always look alive
    boid.vx = (boid.vx / speed) * MIN_SPEED;
    boid.vy = (boid.vy / speed) * MIN_SPEED;
  }

  boid.x += boid.vx * dt;
  boid.y += boid.vy * dt;
  wrapPosition(boid);
}

// ── Combat helpers ────────────────────────────────────────────────────────────

const COS_FLANK    = Math.cos(FLANK_ANGLE);
const COS_HEAD_ON  = Math.cos(HEAD_ON_ANGLE);
const CAPTURE_DIST_SQ  = CAPTURE_DISTANCE * CAPTURE_DISTANCE;
const HEAD_ON_DIST_SQ  = HEAD_ON_DISTANCE * HEAD_ON_DISTANCE;

export type CombatResult = "none" | "head_on" | "a_flanks_b" | "b_flanks_a";

export function checkCombat(a: BoidState, b: BoidState): CombatResult {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;

  if (distSq > CAPTURE_DIST_SQ) return "none";

  if (distSq <= HEAD_ON_DIST_SQ) {
    const dirA = vecNorm(a.vx, a.vy);
    const dirB = vecNorm(b.vx, b.vy);
    if (vecDot(dirA.x, dirA.y, dirB.x, dirB.y) < COS_HEAD_ON) {
      return "head_on";
    }
  }

  if (distSq === 0) return "none";
  const dist = Math.sqrt(distSq);
  const ux = dx / dist;
  const uy = dy / dist;

  const dirB = vecNorm(b.vx, b.vy);
  if (vecDot(dirB.x, dirB.y, -ux, -uy) < -COS_FLANK) return "a_flanks_b";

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
