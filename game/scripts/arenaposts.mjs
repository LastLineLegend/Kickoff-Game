// Arena helper: centres and widths of the stadium posts nearest the glass (render metres)
import { open } from './lib.mjs';
const { browser, page } = await open({ query: '?manual=1&noui&nobot' });
const out = await page.evaluate(async () => {
  const g = window.__game; g.stepFrames(2);
  const st = await g.bundle.stadium; const pts = { side: [], end: [] }; const hs = { side: [], end: [] };
  st.traverse((o) => {
    if (!o.isMesh || o.name !== 'frame') return;
    const p = o.geometry.getAttribute('position'); const m = o.matrixWorld.elements;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const X = m[0]*x+m[4]*y+m[8]*z+m[12], Y = m[1]*x+m[5]*y+m[9]*z+m[13], Z = m[2]*x+m[6]*y+m[10]*z+m[14];
      if (X > 40 && X < 41.6 && Y < 25) { pts.side.push([+Z.toFixed(2), +X.toFixed(2), +Y.toFixed(2)]); }
      if (Z > 50 && Z < 51.6 && Y < 25) { pts.end.push([+X.toFixed(2), +Z.toFixed(2), +Y.toFixed(2)]); }
    }
  });
  const group = (arr) => { arr.sort((a,b)=>a[0]-b[0]); const gs=[]; for (const q of arr) { const l = gs[gs.length-1]; if (l && q[0]-l.max < 0.3) { l.max=q[0]; l.dmin=Math.min(l.dmin,q[1]); l.ymax=Math.max(l.ymax,q[2]); l.ymin=Math.min(l.ymin,q[2]); } else gs.push({min:q[0],max:q[0],dmin:q[1],ymax:q[2],ymin:q[2]}); } return gs.map(g=>`${((g.min+g.max)/2).toFixed(2)} w${(g.max-g.min).toFixed(2)} d${g.dmin} y${g.ymin}..${g.ymax}`); };
  return { side: group(pts.side), end: group(pts.end) };
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
