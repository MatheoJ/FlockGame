import {
  PlayerInput,
  BoidState,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  STAMINA_MAX,
  STAMINA_DRAIN_RATE,
  STAMINA_REGEN_RATE,
  BOT_DECISION_INTERVAL,
  BOT_THREAT_RADIUS,
  BOT_FLEE_DISTANCE,
} from "@flock/shared";

type BotState = "wander" | "attack" | "flee";

interface FlockInfo {
  cx: number;
  cy: number;
  count: number;
}

interface BotBrain {
  state: BotState;
  targetX: number;
  targetY: number;
  isBoosting: boolean;
  stamina: number;
  decisionTimer: number;
  wanderTimer: number;
}

export class BotAI {
  private brains = new Map<string, BotBrain>();

  register(botId: string) {
    this.brains.set(botId, {
      state: "wander",
      targetX: Math.random() * WORLD_WIDTH,
      targetY: Math.random() * WORLD_HEIGHT,
      isBoosting: false,
      stamina: STAMINA_MAX,
      decisionTimer: Math.random() * BOT_DECISION_INTERVAL, // stagger initial decisions
      wanderTimer: 4 + Math.random() * 3,
    });
  }

  unregister(botId: string) {
    this.brains.delete(botId);
  }

  /** Call every physics tick. Writes directly into the inputs map. */
  update(
    dt: number,
    boids: BoidState[],
    inputs: Map<string, PlayerInput>,
    playerBoidCounts: Map<string, number>,
  ) {
    // Build flock centroids once for all bots
    let flocksBuilt = false;
    const flocks = new Map<string, FlockInfo>();

    for (const [botId, brain] of this.brains) {
      // Update stamina
      if (brain.isBoosting) {
        brain.stamina = Math.max(0, brain.stamina - STAMINA_DRAIN_RATE * dt);
        if (brain.stamina <= 0) brain.isBoosting = false;
      } else {
        brain.stamina = Math.min(STAMINA_MAX, brain.stamina + STAMINA_REGEN_RATE * dt);
      }

      // Decision tick (throttled)
      brain.decisionTimer -= dt;
      if (brain.decisionTimer <= 0) {
        brain.decisionTimer = BOT_DECISION_INTERVAL;

        // Lazily build flock info (shared across all bots in the same tick)
        if (!flocksBuilt) {
          this.buildFlocks(boids, flocks);
          flocksBuilt = true;
        }

        this.decide(botId, brain, flocks, playerBoidCounts);
      }

      // Emit input
      inputs.set(botId, {
        mode: "attract",
        mouseX: brain.targetX,
        mouseY: brain.targetY,
        isBoosting: brain.isBoosting,
      });
    }
  }

  private buildFlocks(boids: BoidState[], out: Map<string, FlockInfo>) {
    out.clear();
    const sumX = new Map<string, number>();
    const sumY = new Map<string, number>();
    const counts = new Map<string, number>();

    for (const b of boids) {
      sumX.set(b.ownerId, (sumX.get(b.ownerId) ?? 0) + b.x);
      sumY.set(b.ownerId, (sumY.get(b.ownerId) ?? 0) + b.y);
      counts.set(b.ownerId, (counts.get(b.ownerId) ?? 0) + 1);
    }

    for (const [id, count] of counts) {
      out.set(id, {
        cx: sumX.get(id)! / count,
        cy: sumY.get(id)! / count,
        count,
      });
    }
  }

  private decide(
    botId: string,
    brain: BotBrain,
    flocks: Map<string, FlockInfo>,
    playerBoidCounts: Map<string, number>,
  ) {
    const own = flocks.get(botId);
    if (!own || own.count === 0) {
      brain.state = "wander";
      return;
    }

    // Find nearest enemy flock
    let nearestId: string | null = null;
    let nearestDistSq = Infinity;
    let nearestFlock: FlockInfo | null = null;

    for (const [id, flock] of flocks) {
      if (id === botId) continue;
      if (flock.count === 0) continue;
      const dx = flock.cx - own.cx;
      const dy = flock.cy - own.cy;
      const distSq = dx * dx + dy * dy;
      if (distSq < nearestDistSq) {
        nearestDistSq = distSq;
        nearestId = id;
        nearestFlock = flock;
      }
    }

    const threatRadiusSq = BOT_THREAT_RADIUS * BOT_THREAT_RADIUS;

    if (!nearestFlock || nearestDistSq > threatRadiusSq) {
      // No enemy nearby — wander
      brain.state = "wander";
      brain.isBoosting = false;
      brain.wanderTimer -= BOT_DECISION_INTERVAL;
      if (brain.wanderTimer <= 0) {
        brain.targetX = Math.random() * WORLD_WIDTH;
        brain.targetY = Math.random() * WORLD_HEIGHT;
        brain.wanderTimer = 4 + Math.random() * 3;
      }
      return;
    }

    const myCount = playerBoidCounts.get(botId) ?? own.count;
    const enemyCount = playerBoidCounts.get(nearestId!) ?? nearestFlock.count;

    if (myCount >= enemyCount) {
      // Attack — outnumber or equal
      brain.state = "attack";
      brain.targetX = nearestFlock.cx;
      brain.targetY = nearestFlock.cy;
      brain.isBoosting = brain.stamina > STAMINA_MAX * 0.4;
    } else {
      // Flee — outnumbered
      brain.state = "flee";
      const dx = own.cx - nearestFlock.cx;
      const dy = own.cy - nearestFlock.cy;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      brain.targetX = clampWorld(own.cx + (dx / dist) * BOT_FLEE_DISTANCE, WORLD_WIDTH);
      brain.targetY = clampWorld(own.cy + (dy / dist) * BOT_FLEE_DISTANCE, WORLD_HEIGHT);
      brain.isBoosting = brain.stamina > STAMINA_MAX * 0.2;
    }
  }
}

function clampWorld(v: number, max: number): number {
  if (v < 0) return 0;
  if (v > max) return max;
  return v;
}
