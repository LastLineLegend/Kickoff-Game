// The home screen's picture: the player's own car parked on the pitch, with the camera standing still in front of it.
// The interface (ui/ui.ts) switches it on by giving the game a Showroom, and off by taking it away (game.showroom = null).

import type { View } from './camera.ts';

// ---- try changing these (lengths are in centimetres, the car is about 120 long) ----
const SPIN = 0; // degrees the camera travels each second (0 = stands still, 7 = a slow turn round the car, minus = the other way)
const DISTANCE = 330; // how far the camera stands from the car
const HEIGHT = 62; // how high the camera sits
const AIM = 14; // the height it looks at: a bigger number moves the car down the screen
const FOV = 60; // the lens: small is zoomed in, big is wide
const START = -52; // where the camera stands, in degrees round from the car's nose
// with friends in the party their cars park beside yours, and the camera pulls back to show everyone
const GAP = 170; // from one car to the next
const PULL_BACK = 130; // how much further back the camera stands for each friend
const PARTY_START = -24; // more from the front, so no car hides another
const GLIDE = 3; // how quickly it moves there (bigger is quicker)

// where the car is parked, and which way it faces (radians)
export const PARK = { x: 0, y: -1400, yaw: Math.PI / 2 };

export class Showroom {
  friends: string[] = []; // the cars of the others in the party (their model names), without the player's own
  onParty: (() => void) | null = null; // the interface parks the cars again (ui/ui.ts)
  private seen = { distance: DISTANCE, turn: START, middle: 0 }; // where the camera is now, on its way to where it should be

  // Who else is in the party: call it whenever someone joins, leaves or changes car. An empty list is the player alone.
  setParty(friends: string[]): void {
    if (friends.join() === this.friends.join()) return;
    this.friends = friends.slice(0, 3);
    this.onParty?.();
  }
  // Where car number i stands, sideways from the player's own (0): right, left, right again.
  spot(i: number): { x: number; y: number; yaw: number } {
    const side = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    return { x: PARK.x + side * GAP, y: PARK.y, yaw: PARK.yaw };
  }

  showCar = true; // false on the Play menu, which has the stadium behind it and no car (ui/ui.ts)
  private angle = 0; // how far SPIN has turned it

  // Called once per drawn frame: dt is the time since the last one, so the speed is the same on every computer.
  view(dt: number): View {
    this.angle = (this.angle + SPIN * dt) % 360;
    const n = this.friends.length;
    const s = this.seen, k = 1 - Math.exp(-GLIDE * dt);
    let middle = n ? -40 : 0; // the middle of the row of cars, a little to the left to keep them clear of the buttons
    for (let i = 1; i <= n; i++) middle += (this.spot(i).x - PARK.x) / (n + 1);
    s.distance += (DISTANCE + n * PULL_BACK - s.distance) * k;
    s.turn += ((n ? PARTY_START : START) - s.turn) * k;
    s.middle += (middle - s.middle) * k;
    const a = PARK.yaw + ((s.turn + this.angle) * Math.PI) / 180;
    const x = PARK.x + s.middle;
    const pos = { x: x + Math.cos(a) * s.distance, y: PARK.y + Math.sin(a) * s.distance, z: HEIGHT * (s.distance / DISTANCE) };
    // the direction from the camera to the car, made one unit long
    const dx = x - pos.x, dy = PARK.y - pos.y, dz = AIM - pos.z;
    const l = Math.hypot(dx, dy, dz);
    return { pos, forward: { x: dx / l, y: dy / l, z: dz / l }, up: { x: 0, y: 0, z: 1 }, fov: FOV };
  }
}
