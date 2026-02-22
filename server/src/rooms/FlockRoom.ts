import { Room, Client } from "colyseus";
import { GameState, BoidSchema, PlayerSchema } from "../schema/GameState";
import {
  PlayerInput,
  BoidState,
} from "@flock/shared";
import {
  computeFlocking,
  computeAttraction,
  integrateBoid,
  checkCombat,
  pointInPolygon,
} from "@flock/shared";
import {
  TICK_RATE,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  BOID_SPEED,
  BOOST_SPEED_MULTIPLIER,
  BOOST_FORCE,
} from "@flock/shared";

const BOIDS_PER_PLAYER = 20;
const PLAYER_COLORS = [
  0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12,
  0x9b59b6, 0x1abc9c, 0xe67e22, 0xe91e63,
];

function randomColor(index: number): number {
  return PLAYER_COLORS[index % PLAYER_COLORS.length];
}

function uuid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export class FlockRoom extends Room<GameState> {
  // Per-client input cache
  private inputs = new Map<string, PlayerInput>();
  // Lasso selections: clientId -> set of boid ids selected
  private lassoSelected = new Map<string, Set<string>>();
  // Bot waypoints
  private botWaypoints = new Map<string, { x: number; y: number; timer: number }>();
  private botIds = new Set<string>();

  onCreate() {
    this.maxClients = 16;
    this.setState(new GameState());
    this.setSimulationInterval((dt) => this.update(dt), 1000 / TICK_RATE);
    this.setPatchRate(1000 / TICK_RATE);

    this.onMessage("input", (client, input: PlayerInput) => {
      this.inputs.set(client.sessionId, input);

      if (input.mode === "lasso" && input.lasso && input.lasso.length > 2) {
        const selected = new Set<string>();
        for (const boid of this.state.boids) {
          if (boid.ownerId !== client.sessionId) continue;
          if (pointInPolygon(boid.x, boid.y, input.lasso)) {
            selected.add(boid.id);
          }
        }
        this.lassoSelected.set(client.sessionId, selected);
      }
    });

    // Spawn dummy AI players
    this.spawnBot("Bot Alpha");
    this.spawnBot("Bot Beta");
  }

  onJoin(client: Client, options: { name?: string }) {
    const playerCount = this.state.players.size;
    const player = new PlayerSchema();
    player.id = client.sessionId;
    player.name = options?.name ?? `Player${playerCount + 1}`;
    player.color = randomColor(playerCount);
    player.score = 0;
    player.boidCount = BOIDS_PER_PLAYER;
    this.state.players.set(client.sessionId, player);

    // Spawn boids in a cluster near a random edge
    const spawnX = Math.random() * WORLD_WIDTH;
    const spawnY = Math.random() * WORLD_HEIGHT;

    for (let i = 0; i < BOIDS_PER_PLAYER; i++) {
      const boid = new BoidSchema();
      boid.id = uuid();
      boid.ownerId = client.sessionId;
      boid.x = spawnX + (Math.random() - 0.5) * 100;
      boid.y = spawnY + (Math.random() - 0.5) * 100;
      const angle = Math.random() * Math.PI * 2;
      boid.vx = Math.cos(angle) * BOID_SPEED * 0.5;
      boid.vy = Math.sin(angle) * BOID_SPEED * 0.5;
      this.state.boids.push(boid);
    }

    console.log(`[FlockRoom] ${player.name} joined. Boids: ${this.state.boids.length}`);
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.inputs.delete(client.sessionId);
    this.lassoSelected.delete(client.sessionId);

    // Remove boids belonging to this player
    for (let i = this.state.boids.length - 1; i >= 0; i--) {
      const boid = this.state.boids[i];
      if (boid && boid.ownerId === client.sessionId) {
        this.state.boids.splice(i, 1);
      }
    }
  }

  private spawnBot(name: string) {
    const botId = `bot_${uuid()}`;
    this.botIds.add(botId);
    const playerCount = this.state.players.size;

    const player = new PlayerSchema();
    player.id = botId;
    player.name = name;
    player.color = randomColor(playerCount);
    player.score = 0;
    player.boidCount = BOIDS_PER_PLAYER;
    this.state.players.set(botId, player);

    const spawnX = Math.random() * WORLD_WIDTH;
    const spawnY = Math.random() * WORLD_HEIGHT;

    for (let i = 0; i < BOIDS_PER_PLAYER; i++) {
      const boid = new BoidSchema();
      boid.id = uuid();
      boid.ownerId = botId;
      boid.x = spawnX + (Math.random() - 0.5) * 100;
      boid.y = spawnY + (Math.random() - 0.5) * 100;
      const angle = Math.random() * Math.PI * 2;
      boid.vx = Math.cos(angle) * BOID_SPEED * 0.5;
      boid.vy = Math.sin(angle) * BOID_SPEED * 0.5;
      this.state.boids.push(boid);
    }

    this.botWaypoints.set(botId, {
      x: Math.random() * WORLD_WIDTH,
      y: Math.random() * WORLD_HEIGHT,
      timer: 3 + Math.random() * 4,
    });

    console.log(`[FlockRoom] Bot "${name}" spawned (${botId}).`);
  }

  private updateBots(dt: number) {
    for (const [botId, wp] of this.botWaypoints) {
      wp.timer -= dt;
      if (wp.timer <= 0) {
        wp.x = Math.random() * WORLD_WIDTH;
        wp.y = Math.random() * WORLD_HEIGHT;
        wp.timer = 3 + Math.random() * 4;
      }
      this.inputs.set(botId, {
        mode: "attract",
        mouseX: wp.x,
        mouseY: wp.y,
        isBoosting: false,
      });
    }
  }

  private update(dtMs: number) {
    const dt = dtMs / 1000;
    this.state.tick++;
    this.updateBots(dt);

    const boids = this.state.boids;

    // Build lightweight plain-object snapshots for physics (avoid schema overhead)
    const snap: BoidState[] = boids.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
    }));

    // Group by owner for flocking
    const byOwner = new Map<string, BoidState[]>();
    for (const s of snap) {
      const arr = byOwner.get(s.ownerId) ?? [];
      arr.push(s);
      byOwner.set(s.ownerId, arr);
    }

    // Compute forces and integrate
    for (const s of snap) {
      const input = this.inputs.get(s.ownerId);
      const allies = byOwner.get(s.ownerId) ?? [];

      let fx = 0, fy = 0;

      if (input?.mode === "attract") {
        // Attract all boids to mouse
        const a = computeAttraction(s, input.mouseX, input.mouseY);
        fx += a.x;
        fy += a.y;
        // Still apply light flocking
        const f = computeFlocking(s, allies);
        fx += f.x * 0.3;
        fy += f.y * 0.3;
      } else if (input?.mode === "lasso") {
        const selected = this.lassoSelected.get(s.ownerId);
        if (selected?.has(s.id)) {
          // Attract selected boids
          const a = computeAttraction(s, input.mouseX, input.mouseY);
          fx += a.x;
          fy += a.y;
        }
        const f = computeFlocking(s, allies);
        fx += f.x;
        fy += f.y;
      } else {
        // Pure flocking
        const f = computeFlocking(s, allies);
        fx += f.x;
        fy += f.y;
      }

      // Boost: extra forward force + raised speed cap
      const isBoosting = input?.isBoosting ?? false;
      if (isBoosting) {
        const speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
        if (speed > 0) {
          fx += (s.vx / speed) * BOOST_FORCE;
          fy += (s.vy / speed) * BOOST_FORCE;
        }
      }
      const maxSpeed = isBoosting ? BOID_SPEED * BOOST_SPEED_MULTIPLIER : BOID_SPEED;
      integrateBoid(s, fx, fy, dt, maxSpeed);
    }

    // Write integrated positions back to schema
    for (let i = 0; i < boids.length; i++) {
      const schema = boids[i];
      const s = snap[i];
      if (schema && s) {
        schema.x  = s.x;
        schema.y  = s.y;
        schema.vx = s.vx;
        schema.vy = s.vy;
      }
    }

    // ── Combat resolution ───────────────────────────────────────────────────
    const toDestroy = new Set<string>();
    const toCapture = new Map<string, string>(); // boidId -> newOwnerId

    for (let i = 0; i < snap.length; i++) {
      for (let j = i + 1; j < snap.length; j++) {
        const a = snap[i];
        const b = snap[j];
        if (a.ownerId === b.ownerId) continue;
        if (toDestroy.has(a.id) || toDestroy.has(b.id)) continue;

        const result = checkCombat(a, b);
        if (result === "head_on") {
          toDestroy.add(a.id);
          toDestroy.add(b.id);
        } else if (result === "a_flanks_b") {
          toCapture.set(b.id, a.ownerId);
        } else if (result === "b_flanks_a") {
          toCapture.set(a.id, b.ownerId);
        }
      }
    }

    // Collect VFX events to broadcast
    type VfxEvent = { type: "destroy" | "capture"; x: number; y: number; color: number; oldOwner: string; newOwner?: string };
    const vfxEvents: VfxEvent[] = [];

    // Apply captures
    for (const [boidId, newOwner] of toCapture) {
      if (toDestroy.has(boidId)) continue;
      const boid = boids.find((b) => b.id === boidId);
      if (!boid) continue;
      const newColor = this.state.players.get(newOwner)?.color ?? 0xffffff;
      const oldOwner = boid.ownerId;
      boid.ownerId = newOwner;
      this.adjustBoidCount(oldOwner, -1);
      this.adjustBoidCount(newOwner, +1);
      const scorer = this.state.players.get(newOwner);
      if (scorer) scorer.score += 1;
      vfxEvents.push({ type: "capture", x: boid.x, y: boid.y, color: newColor, oldOwner, newOwner });
    }

    // Apply destructions
    for (let i = boids.length - 1; i >= 0; i--) {
      const b = boids[i];
      if (b && toDestroy.has(b.id)) {
        vfxEvents.push({ type: "destroy", x: b.x, y: b.y, color: 0, oldOwner: b.ownerId });
        this.adjustBoidCount(b.ownerId, -1);
        boids.splice(i, 1);
      }
    }

    // Broadcast combat VFX to all clients
    if (vfxEvents.length > 0) {
      this.broadcast("vfx", vfxEvents);
    }
  }

  private adjustBoidCount(ownerId: string, delta: number) {
    const player = this.state.players.get(ownerId);
    if (player) player.boidCount = Math.max(0, player.boidCount + delta);
  }
}
