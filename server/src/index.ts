import "reflect-metadata";
import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "colyseus";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { monitor } from "@colyseus/monitor";
import { FlockRoom } from "./rooms/FlockRoom";

const PORT = Number(process.env.PORT ?? 2567);

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});

gameServer.define("flock_room", FlockRoom);

// Colyseus dev monitor (http://localhost:2567/colyseus)
app.use("/colyseus", monitor());

httpServer.listen(PORT, () => {
  console.log(`[FlockGame] Server listening on http://localhost:${PORT}`);
});
