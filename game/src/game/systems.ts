// The contract between the game loop and its add-on systems (sound, effects, interface).
// Each system lives in its own file and only reads the game; the loop calls these hooks.

import type { Car } from '../sim/car.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { MatchEvent } from './match.ts';
import type { Game } from './game.ts';

export type CarEvent = { type: string; value?: number };

export interface Subsystem {
  // once, after the game and scene exist (may be async for loading; the game runs meanwhile)
  init?(game: Game): void | Promise<void>;
  // simulation events, delivered right after the step that produced them (120 steps a second)
  onWorldEvent?(e: WorldEvent, game: Game): void;
  onCarEvent?(car: Car, e: CarEvent, game: Game): void;
  onMatchEvent?(e: MatchEvent, game: Game): void;
  // once per drawn frame, after cars, ball and camera are placed and before the scene is drawn
  frame?(game: Game, dt: number): void;
  // two on one screen: the camera has moved to player two, whose half is drawn next (redo what faces the camera)
  secondView?(game: Game): void;
  // a new match or free-play session started, or the world was reset
  onReset?(game: Game): void;
  onTeleport?(game: Game): void; // cars or the ball moved in one go (free play's reset): drop trails drawn from the old place
}

// Car events (type): 'jump', 'doubleJump', 'dodge', 'land' (value = impact speed, sim units/s),
// 'boostStart', 'boostEnd', 'supersonic', 'demolished', 'respawned'.
// World events: see WorldEvent in sim/world.ts. Speeds there are in sim units/s (x50 = cm/s), positions in sim units.
// Match events: see MatchEvent in game/match.ts.
