export const WORLD_WIDTH = 3000;
export const WORLD_HEIGHT = 3000;

export const TICK_RATE = 20; // server ticks per second

// Max players per room (change this to scale up/down)
export const MAX_PLAYERS = 15;

// Player colors — ordered by maximum contrast first, then progressively closer.
// Add/remove entries here when changing MAX_PLAYERS.
export const PLAYER_COLORS: number[] = [
  0xe74c3c,  //  1. Red
  0x1abc9c,  //  2. Teal        (~180° from red)
  0xf39c12,  //  3. Orange
  0x3498db,  //  4. Blue
  0x2ecc71,  //  5. Green
  0x9b59b6,  //  6. Purple
  0xe91e63,  //  7. Hot Pink
  0xf1c40f,  //  8. Yellow
  0x2980b9,  //  9. Deep Blue   (closer to #4)
  0xff5722,  // 10. Deep Orange (closer to #3)
  0x00bcd4,  // 11. Cyan        (closer to #2)
  0x8e44ad,  // 12. Dark Purple (closer to #6)
  0x27ae60,  // 13. Dark Green  (closer to #5)
  0xfd79a8,  // 14. Light Pink  (closer to #7)
  0xffd32a,  // 15. Gold        (closer to #8)
];

// Boid physics
export const BOID_SPEED = 130;          // pixels/sec
export const BOID_MAX_FORCE = 300;      // steering force limit (lower = smoother turns)
export const BOID_RADIUS = 8;           // collision radius
export const VELOCITY_DAMPING = 0.97;   // per-tick friction (1 = none, lower = smoother)
export const MIN_SPEED = 25;            // boids never stop — always drifting

// Flocking weights
export const SEPARATION_WEIGHT = 1.8;
export const ALIGNMENT_WEIGHT = 1.2;
export const COHESION_WEIGHT = 0.8;

// Neighborhood radii (wider = calmer, more natural flock shape)
export const SEPARATION_RADIUS = 35;
export const ALIGNMENT_RADIUS = 120;
export const COHESION_RADIUS = 100;

// Attraction (mouse click)
export const ATTRACTION_WEIGHT = 2.8;
export const ATTRACTION_RADIUS = 500;

// Combat
export const FLANK_ANGLE = Math.PI / 3;       // 60 degrees cone from behind
export const HEAD_ON_ANGLE = Math.PI * 0.85;  // ~153 degrees -> facing each other
export const CAPTURE_DISTANCE = 20;
export const HEAD_ON_DISTANCE = 16;

// Boost / stamina
export const BOOST_SPEED_MULTIPLIER = 1.8;
export const BOOST_FORCE = 500;
export const STAMINA_MAX = 100;
export const STAMINA_DRAIN_RATE = 35;  // per second while boosting
export const STAMINA_REGEN_RATE = 20;  // per second while idle

// Bot AI
export const BOT_DECISION_INTERVAL = 1.0;  // seconds between state re-evaluations
export const BOT_THREAT_RADIUS = 500;      // distance to detect enemy flocks
export const BOT_FLEE_DISTANCE = 600;      // how far the flee target is placed from threat
