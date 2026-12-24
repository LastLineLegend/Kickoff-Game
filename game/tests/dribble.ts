// A ball set on the roof should sit there, and carry when the car drives off gently.
import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
const cm = (x: number): number => Math.round(x * 50 * 10) / 10;
const w = new World(); const car = w.addCar(0); car.place(0, -2000, 17, Math.PI / 2);
for (let i = 0; i < 120; i++) w.step();
const top = car.body.pos.z + (20.755 + 38.6591 / 2) * K.CM + K.BALL.radius + 0.05;
w.ball.pos = { x: car.body.pos.x, y: car.body.pos.y + 13.9 * K.CM, z: top }; w.ball.vel = { x: 0, y: 0, z: -0.001 };
for (let i = 0; i <= 600; i++) {
  if (i === 240) car.controls.throttle = 0.35;
  w.step();
  if (i % 60 === 0) console.log((i / 120).toFixed(1) + 's ball rel car: fwd', cm(w.ball.pos.y - car.body.pos.y), 'side', cm(w.ball.pos.x - car.body.pos.x), 'height above car origin', cm(w.ball.pos.z - car.body.pos.z), '| car z', cm(car.body.pos.z), 'speed', cm(car.forwardSpeed), 'ball spin', w.ball.angVel.x.toFixed(2));
}
