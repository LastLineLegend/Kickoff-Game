// Measurements of the netcode over a pretend network: one host and five other pages playing 3v3, every car driven
// by the game's computer player looking at ITS OWN page's picture (so it steers by what a person there would see).
// Run: node tests/net-measure.ts [seconds] [key=value ...]
//   rtt=30,80,150,250  every=4  repeat=6  safe=2  ease=0.09  loss=0.02  jitter=10  size=3  clients=5
import { botSeed } from '../src/game/bot.ts';
import * as K from '../src/sim/consts.ts';
import { Sim, cm, hitErrors, mean, ownFixes, pct } from './net-sim.ts';

const args: Record<string, string> = {};
let seconds = 60;
for (const a of process.argv.slice(2)) {
  if (a.includes('=')) args[a.split('=')[0]] = a.split('=')[1];
  else seconds = Number(a);
}
const list = (k: string, d: string): number[] => (args[k] ?? d).split(',').map(Number);
const size = Number(args.size ?? 3) as 1 | 2 | 3;
const clients = Number(args.clients ?? size * 2 - 1);
const f = (x: number, d = 1): string => x.toFixed(d);

for (const rtt of list('rtt', '30,80,150,250')) {
  for (const every of list('every', '4')) {
    for (const repeat of list('repeat', '6')) {
      for (const safe of list('safe', '2')) {
        botSeed(77);
        const sim = new Sim({
          size, clients, seed: 5, snapshotEvery: every,
          link: { rtt, jitter: Number(args.jitter ?? 10), loss: Number(args.loss ?? 0.02) },
          client: { inputRepeat: repeat, safeMargin: safe, ease: Number(args.ease ?? 0.09), inputEvery: Number(args.inputEvery ?? 2) },
          clockError: Number(args.clockError ?? 0), frameJitter: Number(args.frameJitter ?? 1),
        });
        const t0 = performance.now();
        sim.run(seconds * 1000);
        const real = performance.now() - t0;
        const from = 5 * K.TICK_RATE; // after everyone has settled
        const all: number[] = [], alone: number[] = [], clean: number[] = [], turn: number[] = [];
        const hitOwn: number[] = [], hitOthers: number[] = [], easeOwn: number[] = [], easeOthers: number[] = [];
        const steps: number[] = [], ms: number[] = [], lead: number[] = [], ball: number[] = [];
        let frames = 0, resimMs = 0, stalls = 0, missing = 0, cleanBig = 0;
        for (const p of sim.pages) {
          const o = ownFixes(sim, p, from);
          all.push(...o.all); alone.push(...o.alone); clean.push(...o.clean); turn.push(...o.turnClean);
          cleanBig += o.clean.filter((x) => x > 0.1).length;
          const h = hitErrors(sim, p, from);
          hitOwn.push(...h.own); hitOthers.push(...h.others); easeOwn.push(...h.easeOwn); easeOthers.push(...h.easeOthers);
          for (const x of p.fixes) { if (x.tick > from) { steps.push(x.steps); ms.push(x.ms); ball.push(cm(x.ball)); } }
          frames += p.frames; resimMs += p.client.stats.resimMs; stalls += p.client.stats.stalls;
          lead.push(p.client.lead);
          missing += sim.host.missingBy[p.seat];
        }
        const n = sim.pages.length;
        console.log(`\n== round trip ${rtt} ms (+${args.jitter ?? 10} ms jitter, ${Number(args.loss ?? 0.02) * 100}% loss), states every ${every} steps (${120 / every}/s), inputs repeat ${repeat}, margin ${safe}: ${seconds} s played in ${f(real / 1000)} s ==`);
        console.log(`  runs ahead of the host by ${f(mean(lead))} steps (${f((mean(lead) / 120) * 1000, 0)} ms); host made ${missing} of ${sim.host.stats.steps * n} player-steps without their input (${f((missing / (sim.host.stats.steps * n)) * 100, 2)}%), rescued ${sim.host.stats.rescued} late jumps; stalls ${stalls}`);
        console.log(`  own car, every correction: over 1 cm in ${f((all.filter((x) => x > 1).length / all.length) * 100, 2)}%, over 10 cm in ${f((all.filter((x) => x > 10).length / all.length) * 100, 2)}%, 99th ${f(pct(all, 0.99), 2)} cm, largest ${f(Math.max(...all), 0)} cm (${all.length} corrections)`);
        console.log(`  own car, touching nobody and inputs on time: largest ${Math.max(...clean).toExponential(1)} cm, largest turn ${Math.max(...turn).toExponential(1)} rad, over 0.1 cm: ${cleanBig} of ${clean.length}`);
        console.log(`  own car, touching nobody, inputs late or not: over 1 cm in ${alone.filter((x) => x > 1).length} of ${alone.length} corrections (${f((alone.filter((x) => x > 1).length / alone.length) * 100, 2)}%), over 10 cm in ${alone.filter((x) => x > 10).length}, largest ${f(Math.max(...alone), 1)} cm`);
        console.log(`  ball, every correction: median ${f(pct(ball, 0.5), 2)} cm, 90th ${f(pct(ball, 0.9), 1)}, 99th ${f(pct(ball, 0.99), 0)}, largest ${f(Math.max(...ball), 0)} cm`);
        console.log(`  ball after a hit by this page's own car (${hitOwn.length}): prediction off by median ${f(pct(hitOwn, 0.5))} cm, 90th ${f(pct(hitOwn, 0.9))}, worst ${f(Math.max(0, ...hitOwn), 0)}; drawn back within 10 cm after median ${f(pct(easeOwn, 0.5), 0)} ms, 90th ${f(pct(easeOwn, 0.9), 0)} ms`);
        console.log(`  ball after a hit by another car (${hitOthers.length}): prediction off by median ${f(pct(hitOthers, 0.5))} cm, 90th ${f(pct(hitOthers, 0.9))}, worst ${f(Math.max(0, ...hitOthers), 0)}; drawn back within 10 cm after median ${f(pct(easeOthers, 0.5), 0)} ms, 90th ${f(pct(easeOthers, 0.9), 0)} ms`);
        console.log(`  re-simulation per state: mean ${f(mean(steps))} steps, most ${Math.max(...steps)}; ${f(mean(ms), 2)} ms mean, ${f(pct(ms, 0.99), 2)} ms 99th; averaged over all frames ${f(resimMs / frames, 3)} ms a frame`);
        console.log(`  per player: down ${f(sim.bytes.down / n / seconds / 1000)} KB/s in ${f(sim.bytes.downMsgs / n / seconds, 0)} messages/s, up ${f(sim.bytes.up / n / seconds / 1000, 2)} KB/s in ${f(sim.bytes.upMsgs / n / seconds, 0)} messages/s; host sends ${f(sim.bytes.down / seconds / 1000)} KB/s in all`);
        console.log(`  what happened: ${JSON.stringify(sim.hostWorld)} score ${sim.host.match.score.join('-')}`);
        const b = sim.pages[0].client.book.stats;
        console.log(`  one page's events: ${b.predicted} fired at once, ${b.found} found on replay, ${b.paired} confirmed by the host, ${b.late} fired late on the host's word, ${b.unconfirmed} never confirmed`);
      }
    }
  }
}
