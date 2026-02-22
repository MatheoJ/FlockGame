# FlockGame

## Project overview
A .io-style 2D multiplayer web game where players control flocks of boids with their mouse. Flank enemy boids to capture them, head-on collisions destroy both.

## Architecture
Monorepo with 3 workspaces:
- **`shared/`** — Shared types, constants, boid physics, combat math (imported by both client and server)
- **`server/`** — Colyseus game server (authoritative). Runs physics, combat, bot AI at 20 ticks/sec
- **`client/`** — PixiJS renderer + Colyseus client. Vite dev server on port 3000

## Tech stack
- **TypeScript** everywhere
- **Colyseus 0.15** — multiplayer rooms, schema-based state sync, WebSocket transport
- **PixiJS 8** — 2D WebGL rendering
- **Vite 5** — client bundler/dev server
- **Express** — HTTP server for Colyseus + monitor

## Key files
- `shared/src/constants.ts` — all tunable game constants (speeds, radii, weights, stamina)
- `shared/src/boids.ts` — flocking forces, attraction, combat checks (`isFlanking`, `isHeadOn`), `pointInPolygon` for selection
- `shared/src/types.ts` — `BoidState`, `PlayerInput`, `PlayerState` interfaces
- `server/src/rooms/FlockRoom.ts` — main game room: physics loop, combat resolution, bot AI, selection handling
- `server/src/schema/GameState.ts` — Colyseus schema classes (requires `experimentalDecorators: true`)
- `client/src/game/Renderer.ts` — PixiJS renderer: boid drawing, camera, minimap, stamina gauge, HUD. Delegates input events and selection visuals to `SelectionTool`.
- `client/src/game/SelectionTool.ts` — Manages lasso and rect selection: drag state, boid hit-testing, shape rendering, and network polygon output. Toggle between modes with S.
- `client/src/game/BoidTextures.ts` — Pre-renders boid texture variants (base, selected, boosting, ownDefault)
- `client/src/game/VFX.ts` — Particle effects for captures and destructions
- `client/src/net/NetworkManager.ts` — Colyseus client wrapper
- `client/src/main.ts` — lobby UI + join flow

## Commands
- `npm run dev` — starts both server (port 2567) and client (port 3000) via concurrently
- `npm run build` — builds shared → server → client
- `powershell -File kill-server.ps1` — kills any stale process on port 2567

## Server notes
- Colyseus 0.15 uses legacy decorators: server tsconfig has `experimentalDecorators: true` + `emitDecoratorMetadata: true`
- `reflect-metadata` must be imported before anything else in `server/src/index.ts`
- WebSocketTransport must be passed explicitly to `new Server({ transport: ... })`
- 2 bot players ("Bot Alpha", "Bot Beta") spawn automatically and wander via waypoints

## Game controls
- **Left click hold** — attract all own boids to cursor
- **Right click drag** — select boids (lasso or rect mode, see below)
- **Left click after selection** — attract only selected boids (blue outline), clears selection
- **S** — toggle selection mode between lasso (free-draw spline) and rect (drag rectangle)
- **Space** — boost (drains stamina, boids move 1.8x speed with gold outline)
- **Mouse to screen edge** — edge-scroll camera

## Client rendering
- Camera: edge-scroll only (no boid-follow), snaps to own boids once on join
- Minimap: bottom-left, 160x160, shows all boids as dots + camera viewport rectangle
- Stamina gauge: bottom-right, 300° arc, green/yellow/red color coding
- Selection mode label: bottom-center, shows current mode + key hint (`[S] LASSO` / `[S] RECT`)
- Boid outlines: blue = selected, gold = boosting, faint white = own default

## Selection system
Both selection modes send the server a polygon via `PlayerInput.lasso`. The server runs `pointInPolygon` on its own boids, so no server changes were needed when rect mode was added.
- **Lasso**: free-draw shape recorded as mouse drag points, downsampled before sending (max 80 points, skip-10 then capped).
- **Rect**: drag to define a bounding box; 4 corner points sent as polygon. A subtle fill + double-stroke visual (blue glow + white line).
- Both modes produce a `Set<boidId>` on the client for immediate blue-outline feedback, and send `mode: "lasso"` to the server on release.

## Code organisation principles
- **Separate behaviours into dedicated files** when a behaviour owns meaningful state or has non-trivial rendering logic. A good signal: if you find yourself adding more than one private helper method and a handful of fields for a single concern inside a larger class, it belongs in its own file.
  - Example: `SelectionTool.ts` owns all selection state, hit-testing, and visuals. `Renderer.ts` delegates to it instead of doing everything inline.
- **Keep classes focused.** `Renderer` handles the PixiJS stage and game loop. `SelectionTool` handles selection. `VFX` handles particles. `BoidTextures` handles texture generation. Each file has one clear purpose.
- **Prefer minimal interfaces over concrete imports** when decoupling files. `SelectionTool` receives `{ id, ownerId, x, y }` instead of importing `BoidSchema` from the server package — this avoids cross-workspace coupling.
- **Constants belong in `shared/src/constants.ts`.** Do not hardcode magic numbers inline.
- **Shared code uses plain objects (`BoidState`); server uses Colyseus schema classes (`BoidSchema`).** The server snapshots boids to plain objects before physics to avoid schema overhead.
- **Client imports server schema types directly via relative path** for Colyseus state typing (necessary for the schema decorator system).
