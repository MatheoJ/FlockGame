import { Schema, MapSchema, ArraySchema, type } from "@colyseus/schema";

export class BoidSchema extends Schema {
  @type("string") id: string = "";
  @type("string") ownerId: string = "";
  @type("float32") x: number = 0;
  @type("float32") y: number = 0;
  @type("float32") vx: number = 0;
  @type("float32") vy: number = 0;
}

export class PlayerSchema extends Schema {
  @type("string") id: string = "";
  @type("string") name: string = "";
  @type("uint32")  color: number = 0;
  @type("int32")   score: number = 0;
  @type("int32")   boidCount: number = 0;
}

export class GameState extends Schema {
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type([BoidSchema])          boids   = new ArraySchema<BoidSchema>();
  @type("uint32")              tick: number = 0;
}
