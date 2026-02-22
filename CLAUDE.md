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
- `shared/src/boids.ts` — flocking forces, attraction, combat checks (`isFlanking`, `isHeadOn`), `pointInPolygon` for lasso
- `shared/src/types.ts` — `BoidState`, `PlayerInput`, `PlayerState` interfaces
- `server/src/rooms/FlockRoom.ts` — main game room: physics loop, combat resolution, bot AI, lasso handling
- `server/src/schema/GameState.ts` — Colyseus schema classes (requires `experimentalDecorators: true`)
- `client/src/game/Renderer.ts` — PixiJS renderer: boid drawing, camera, minimap, stamina gauge, lasso visuals, HUD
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
- **Right click drag** — lasso select (smooth spline visual, blue glow + white line)
- **Left click after lasso** — attract only selected boids (blue outline), clears selection
- **Space** — boost (drains stamina, boids move 1.8x speed with gold outline)
- **Mouse to screen edge** — edge-scroll camera

## Client rendering
- Camera: edge-scroll only (no boid-follow), snaps to own boids once on join
- Minimap: bottom-left, 160x160, shows all boids as dots + camera viewport rectangle
- Stamina gauge: bottom-right, 300° arc, green/yellow/red color coding
- Boid outlines: blue = lasso-selected, gold = boosting, faint white = own default

## Style conventions
- Shared code uses plain objects for physics (`BoidState`), server uses Colyseus schema classes (`BoidSchema`)
- Server snapshots boids to plain objects before physics to avoid schema overhead
- Client imports server schema types directly via relative path for Colyseus state typing
- Constants are all in `shared/src/constants.ts` — do not hardcode magic numbers elsewhere
