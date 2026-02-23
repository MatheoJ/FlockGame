import { Client, Room } from "colyseus.js";
import { GameState } from "../../../server/src/schema/GameState";
import { PlayerInput } from "@flock/shared";

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "ws://localhost:2567";

export class NetworkManager {
  private client: Client;
  public room: Room<GameState> | null = null;

  constructor() {
    this.client = new Client(SERVER_URL);
  }

  async join(playerName: string): Promise<Room<GameState>> {
    this.room = await this.client.joinOrCreate<GameState>("flock_room", {
      name: playerName,
    });
    return this.room;
  }

  sendInput(input: PlayerInput) {
    this.room?.send("input", input);
  }

  leave() {
    this.room?.leave();
    this.room = null;
  }
}
