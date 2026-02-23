/**
 * Client-side prediction & reconciliation for boid positions.
 *
 * Each render frame the client runs the **same** shared physics
 * (flocking, attraction, boost, integration) locally so boids move at
 * 60 fps instead of the server's 20 Hz tick rate.
 *
 * When a new server state arrives the predicted positions are
 * reconciled: a smooth blend toward the authoritative server values
 * removes accumulated drift without visual snapping.
 */

import {
  BoidState,
  InputMode,
  computeFlocking,
  computeAttraction,
  integrateBoid,
  BOID_SPEED,
  BOOST_SPEED_MULTIPLIER,
  BOOST_FORCE,
} from "@flock/shared";

/** How quickly predicted positions converge to the server state (0‒1 per frame). */
const RECONCILE_RATE = 0.15;

export interface PredictedBoid {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export class ClientPredictor {
  /** Local predicted state keyed by boid id. */
  private predicted = new Map<string, PredictedBoid>();

  /**
   * Ingest authoritative server state and reconcile with predictions.
   * Call this once each time Colyseus pushes a state patch (or once
   * per render frame — the schema values only change on patches).
   */
  reconcile(
    serverBoids: Iterable<{ id: string; ownerId: string; x: number; y: number; vx: number; vy: number }>,
  ) {
    const seen = new Set<string>();

    for (const sb of serverBoids) {
      seen.add(sb.id);
      const p = this.predicted.get(sb.id);
      if (!p) {
        // New boid — snap directly to server position
        this.predicted.set(sb.id, {
          id: sb.id,
          ownerId: sb.ownerId,
          x: sb.x,
          y: sb.y,
          vx: sb.vx,
          vy: sb.vy,
        });
      } else {
        // Existing boid — blend toward server (reconciliation)
        p.ownerId = sb.ownerId;
        p.x += (sb.x - p.x) * RECONCILE_RATE;
        p.y += (sb.y - p.y) * RECONCILE_RATE;
        p.vx += (sb.vx - p.vx) * RECONCILE_RATE;
        p.vy += (sb.vy - p.vy) * RECONCILE_RATE;
      }
    }

    // Remove boids that the server no longer knows about
    for (const id of this.predicted.keys()) {
      if (!seen.has(id)) this.predicted.delete(id);
    }
  }

  /**
   * Run one tick of local physics prediction.
   * Call this every render frame with the frame delta.
   *
   * @param dt           Frame delta in seconds (e.g. 0.016 for 60 fps)
   * @param mySessionId  The local player's session id
   * @param inputMode    Current input mode for the local player
   * @param mouseX       World-space mouse X
   * @param mouseY       World-space mouse Y
   * @param isBoosting   Whether the local player is boosting
   * @param selectedIds  Set of boid ids currently lasso-selected
   */
  predict(
    dt: number,
    mySessionId: string,
    inputMode: InputMode,
    mouseX: number,
    mouseY: number,
    isBoosting: boolean,
    selectedIds: ReadonlySet<string>,
  ) {
    // Group boids by owner for flocking calculation
    const byOwner = new Map<string, BoidState[]>();
    for (const p of this.predicted.values()) {
      let arr = byOwner.get(p.ownerId);
      if (!arr) { arr = []; byOwner.set(p.ownerId, arr); }
      arr.push(p);
    }

    // Compute forces & integrate (mirrors FlockRoom.update)
    for (const boid of this.predicted.values()) {
      const allies = byOwner.get(boid.ownerId) ?? [];
      const isOwn = boid.ownerId === mySessionId;

      let fx = 0, fy = 0;

      if (isOwn) {
        // Local player — use live client input (no round-trip delay)
        if (inputMode === "attract") {
          const a = computeAttraction(boid, mouseX, mouseY);
          fx += a.x;
          fy += a.y;
          const f = computeFlocking(boid, allies);
          fx += f.x * 0.3;
          fy += f.y * 0.3;
        } else if (inputMode === "lasso") {
          if (selectedIds.has(boid.id)) {
            const a = computeAttraction(boid, mouseX, mouseY);
            fx += a.x;
            fy += a.y;
          }
          const f = computeFlocking(boid, allies);
          fx += f.x;
          fy += f.y;
        } else {
          const f = computeFlocking(boid, allies);
          fx += f.x;
          fy += f.y;
        }

        if (isBoosting) {
          const speed = Math.sqrt(boid.vx * boid.vx + boid.vy * boid.vy);
          if (speed > 0) {
            fx += (boid.vx / speed) * BOOST_FORCE;
            fy += (boid.vy / speed) * BOOST_FORCE;
          }
        }
      } else {
        // Other players / bots — we don't know their input, just flock
        const f = computeFlocking(boid, allies);
        fx += f.x;
        fy += f.y;
      }

      const maxSpeed = (isOwn && isBoosting)
        ? BOID_SPEED * BOOST_SPEED_MULTIPLIER
        : BOID_SPEED;
      integrateBoid(boid, fx, fy, dt, maxSpeed);
    }
  }

  /** Get the current predicted state for a boid. */
  get(id: string): PredictedBoid | undefined {
    return this.predicted.get(id);
  }

  /** Iterate all predicted boids. */
  values(): IterableIterator<PredictedBoid> {
    return this.predicted.values();
  }
}
