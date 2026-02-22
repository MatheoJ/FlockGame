export const WORLD_WIDTH = 3000;
export const WORLD_HEIGHT = 3000;

export const TICK_RATE = 20; // server ticks per second

// Boid physics
export const BOID_SPEED = 120;          // pixels/sec
export const BOID_MAX_FORCE = 300;      // steering force limit
export const BOID_RADIUS = 8;           // collision radius

// Flocking weights
export const SEPARATION_WEIGHT = 1.5;
export const ALIGNMENT_WEIGHT = 1.0;
export const COHESION_WEIGHT = 1.0;

// Neighborhood radii
export const SEPARATION_RADIUS = 30;
export const ALIGNMENT_RADIUS = 80;
export const COHESION_RADIUS = 80;

// Attraction (mouse click)
export const ATTRACTION_WEIGHT = 2.5;
export const ATTRACTION_RADIUS = 400;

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
