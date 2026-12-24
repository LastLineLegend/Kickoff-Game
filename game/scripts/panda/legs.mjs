// Where the drawn foot is through each kick, beside where its hitbox is: cm in the car's axes (forward, right, up).
import { open } from '../lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&noaudio&fantasy=1&nopost', width: 320, height: 200 });
for (const k of [1, 2, 3, 4]) {
  const rows = await page.evaluate((k) => {
    const g = window.__game; g.start({ mode: 'freeplay' }); let t = 0;
    g.input.script = () => { t++; return t < 60 ? {} : t < 84 ? { jump: true } : t < 92 ? {} : t < 122 ? { kick: k } : {}; };
    const out = [];
    for (let i = 0; i < 150; i += 2) {
      g.stepFrames(2);
      const c = g.player, f = c.fighter, root = g.visuals[c.id].root;
      if (!f || f.phase !== 2) continue;
      root.updateMatrixWorld(true);
      const at = (n) => { let b; root.traverse((o) => { if (o.isBone && o.name.endsWith(n)) b = o; }); const p = root.worldToLocal(b.getWorldPosition(root.position.clone())); return [p.z, -p.x, p.y].map((x) => Math.round(x * 100)); };
      out.push({ time: +f.time.toFixed(3), foot: at(k === 4 ? 'LeftFoot' : 'RightFoot'), toe: at(k === 4 ? 'LeftToeBase' : 'RightToeBase'), hip: at(k === 4 ? 'LeftUpLeg' : 'RightUpLeg') });
    }
    return out;
  }, k);
  console.log('kick', k); for (const r of rows.filter((_, i) => i % 2 === 0)) console.log('  ', JSON.stringify(r));
}
await browser.close();
