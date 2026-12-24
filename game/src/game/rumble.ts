// Controller vibration for the player's own car.
import type { Car } from '../sim/car.ts';
import type { WorldEvent } from '../sim/world.ts';
import type { Game } from './game.ts';
import type { MatchEvent } from './match.ts';
import type { CarEvent, Subsystem } from './systems.ts';

export class Rumble implements Subsystem {
  private boostTimer = 0;
  private on(game: Game): boolean {
    return game.settings.controls.vibration && !game.replaying && !game.paused && !game.menuOpen;
  }
  onWorldEvent(e: WorldEvent, game: Game): void {
    if (!this.on(game)) return;
    const me = game.player.id;
    if (e.type === 'ballHit' && e.car === me) {
      const s = Math.min(1, (e.speed * 50) / 3000);
      game.input.rumble(0.25 + 0.75 * s, 0.4 + 0.6 * s, 90 + 110 * s);
    } else if (e.type === 'carImpact' && e.car === me) {
      const s = Math.min(1, (e.speed * 50) / 1800);
      if (s > 0.15) game.input.rumble(0.6 * s, 0.3 * s, 80 + 80 * s);
    } else if (e.type === 'bump' && (e.car === me || e.other === me)) {
      game.input.rumble(0.8, 0.6, 160);
    } else if (e.type === 'demo' && (e.car === me || e.other === me)) {
      game.input.rumble(1, 1, 380);
    } else if (e.type === 'pad' && e.car === me) {
      game.input.rumble(0, e.big ? 0.5 : 0.25, e.big ? 120 : 60);
    }
  }
  onCarEvent(car: Car, e: CarEvent, game: Game): void {
    if (!this.on(game) || car !== game.player) return;
    if (e.type === 'land') {
      const s = Math.min(1, ((e.value ?? 0) * 50) / 1200);
      if (s > 0.2) game.input.rumble(0.7 * s, 0.3 * s, 70 + 60 * s);
    } else if (e.type === 'jump' || e.type === 'doubleJump') {
      game.input.rumble(0.15, 0.3, 50);
    } else if (e.type === 'dodge') {
      game.input.rumble(0.3, 0.45, 70);
    } else if (e.type === 'kick') {
      game.input.rumble(0.1, 0.35, 60);
    } else if (e.type === 'kickHit') {
      game.input.rumble(0.9, 0.7, 130);
    } else if (e.type === 'supersonic') {
      game.input.rumble(0.2, 0.6, 140);
    }
  }
  onMatchEvent(e: MatchEvent, game: Game): void {
    if (!game.settings.controls.vibration || game.menuOpen) return;
    if (e.type === 'goal' && !game.replaying) game.input.rumble(1, 0.8, 600);
    if (e.type === 'countdown') game.input.rumble(0, e.n === 0 ? 0.6 : 0.25, e.n === 0 ? 160 : 60);
  }
  frame(game: Game, dt: number): void {
    // a light, steady buzz while boosting
    if (!this.on(game) || !game.player.isBoosting || game.over) return;
    this.boostTimer -= dt;
    if (this.boostTimer <= 0) {
      game.input.rumble(0, 0.12, 110);
      this.boostTimer = 0.1;
    }
  }
}
