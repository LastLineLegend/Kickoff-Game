import * as K from '../src/sim/consts.ts';
import { World } from '../src/sim/world.ts';
import { len } from '../src/sim/vec.ts';
function run(name: string, setup: (w: World) => void, steps = 360): void {
  const w = new World(); const a = w.addCar(0); const b = w.addCar(1); w.ballGone = true; setup(w);
  let bumps = 0, demos = 0, maxOverlap = 0;
  for (let i = 0; i < steps; i++) {
    w.step();
    for (const e of w.events) { if (e.type === 'bump') bumps++; if (e.type === 'demo') demos++; }
    w.events.length = 0;
    const d = len({ x: a.body.pos.x - b.body.pos.x, y: a.body.pos.y - b.body.pos.y, z: a.body.pos.z - b.body.pos.z }) * 50;
    if (!b.isDemoed && !a.isDemoed) maxOverlap = Math.max(maxOverlap, 86 - d);
  }
  console.log(name, 'bumps', bumps, 'demos', demos, 'closest centres passed inside width by cm:', maxOverlap.toFixed(0), 'a speed', Math.round(len(a.body.vel) * 50), 'b speed', Math.round(len(b.body.vel) * 50), 'b up.z', b.up.z.toFixed(2), 'b z', Math.round(b.body.pos.z * 50));
}
run('head-on at throttle', (w) => { w.cars[0].place(0, -1500, 17, Math.PI / 2); w.cars[1].place(0, 1500, 17, -Math.PI / 2); w.cars[0].controls.throttle = 1; w.cars[1].controls.throttle = 1; });
run('T-bone slow', (w) => { w.cars[0].place(0, -1500, 17, Math.PI / 2); w.cars[1].place(0, 0, 17, 0); w.cars[0].controls.throttle = 1; });
run('supersonic demo', (w) => { w.cars[0].place(0, -4000, 17, Math.PI / 2); w.cars[1].place(0, 500, 17, 0); w.cars[0].controls.boost = true; w.cars[0].unlimitedBoost = true; }, 420);
run('corner clip 45deg', (w) => { w.cars[0].place(-800, -800, 17, Math.PI / 4); w.cars[1].place(60, 0, 17, Math.PI / 2); w.cars[0].controls.throttle = 1; });
run('landing on top', (w) => { w.cars[0].place(0, 0, 400, 0); w.cars[1].place(0, 0, 17, 0.3); });
