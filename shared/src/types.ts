// ── Boid state (synced to clients) ──────────────────────────────────────────

export interface BoidState {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

// ── Player state ─────────────────────────────────────────────────────────────

export interface PlayerState {
  id: string;
  name: string;
  color: number;   // hex color int, e.g. 0xff4444
  score: number;
  boidCount: number;
}

// ── Client → Server messages ─────────────────────────────────────────────────

export type InputMode = "idle" | "attract" | "lasso";

export interface PlayerInput {
  mode: InputMode;
  mouseX: number;
  mouseY: number;
  isBoosting: boolean;
  // Lasso polygon (client sends completed shape on release)
  lasso?: { x: number; y: number }[];
}

// ── Server → Client messages ─────────────────────────────────────────────────

export interface GameStateSnapshot {
  boids: BoidState[];
  players: PlayerState[];
  tick: number;
}
