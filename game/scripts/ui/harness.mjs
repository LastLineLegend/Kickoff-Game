// Shared helpers for the interface checks: a muted headless page under ?manual with a mock pad.
// The page only advances when a script steps it; one "frame" here is two simulation steps and one draw.
import { open } from '../lib.mjs';

const PAD_INIT = () => {
  const mk = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { connected: false, buttons: Array.from({ length: 17 }, mk), axes: [0, 0, 0, 0] };
  navigator.getGamepads = () => (window.__pad.connected
    ? [{ index: 0, id: 'Mock pad (STANDARD GAMEPAD)', connected: true, mapping: 'standard', timestamp: performance.now(), buttons: window.__pad.buttons, axes: window.__pad.axes, vibrationActuator: null }]
    : []);
};

export const BTN = { cross: 0, circle: 1, square: 2, triangle: 3, l1: 4, r1: 5, l2: 6, r2: 7, share: 8, options: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };

export async function launch(opts = {}) {
  // other helpers edit files while this runs, and the dev server reloads the page when they do: try again
  for (let attempt = 0; ; attempt++) {
    try {
      return await launchOnce(opts);
    } catch (e) {
      if (attempt >= 3) throw e;
    }
  }
}

// `init`: an extra script run in the page before the game loads (e.g. a stand-in window.patch)
async function launchOnce({ width = 1280, height = 720, query = '', storage = {}, init = null } = {}) {
  const { browser, page, errors } = await open({ width, height, query: '?manual=1&noaudio&noui&nofx&nocars' });
  // from here on the page keeps the code it loaded: the dev server's reload channel is cut
  await page.routeWebSocket(/.*/, () => {});
  try {
    if (init) await page.addInitScript(init);
    return await prepare(browser, page, errors, query, storage);
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
}

async function prepare(browser, page, errors, query, storage) {
  await page.addInitScript(PAD_INIT);
  await page.addInitScript((st) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.clear();
    for (const [k, v] of Object.entries(st)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, storage);
  errors.length = 0;
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.goto(page.url().split('?')[0] + '?manual=1' + query, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__game && !!window.__ready && !!window.__ui, null, { timeout: 30000 });
  await page.evaluate(() => window.__ready);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all(['500 16px "Barlow Condensed"', '600 16px "Barlow Condensed"', '700 16px "Barlow Condensed"', 'italic 800 16px "Barlow Condensed"'].map((f) => document.fonts.load(f))));

  const h = {
    browser, page, errors,
    frames: (n = 1) => page.evaluate((k) => { for (let i = 0; i < k; i++) window.__game.stepFrames(2); }, n),
    steps: (n) => page.evaluate((k) => { for (let i = 0; i < k; i += 2) window.__game.stepFrames(2); }, n),
    ui: () => page.evaluate(() => ({ screen: window.__ui.screen, focus: window.__ui.focusId, menuOpen: window.__game.menuOpen, paused: window.__game.paused, usingPad: window.__game.input.usingPad })),
    // keyboard
    key: async (code, hold = 1) => {
      await page.keyboard.down(code);
      await h.frames(hold);
      await page.keyboard.up(code);
      await h.frames(2);
    },
    // mock pad
    padOn: () => page.evaluate(() => { window.__pad.connected = true; }),
    press: async (name, hold = 1) => {
      await page.evaluate((i) => { const b = window.__pad.buttons[i]; b.pressed = true; b.value = 1; }, BTN[name]);
      await h.frames(hold);
      await page.evaluate((i) => { const b = window.__pad.buttons[i]; b.pressed = false; b.value = 0; }, BTN[name]);
      await h.frames(2);
    },
    hold: (name, on) => page.evaluate(([i, v]) => { const b = window.__pad.buttons[i]; b.pressed = v; b.value = v ? 1 : 0; }, [BTN[name], on]),
    axis: (i, v) => page.evaluate(([k, x]) => { window.__pad.axes[k] = x; }, [i, v]),
    shot: async (path) => {
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await page.screenshot({ path });
    },
    eval: (f, a) => page.evaluate(f, a),
    close: () => browser.close(),
  };
  return h;
}

// Runs in the page: every visible piece of text must sit inside its own box, inside the panel that holds it and
// inside the screen, and be at least 13 px tall on a 720-high screen (scaled with the height); siblings in a row
// must not run into each other; lettering drawn in SVG is held to the same size and may not collide. Returns a list of problems.
export const LAYOUT_CHECK = () => {
  const out = [];
  const root = document.querySelector('.kui');
  const W = window.innerWidth, H = window.innerHeight;
  const visible = (el) => {
    for (let e = el; e && e !== root.parentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const name = (el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).replace(/\s+/g, '.')}"${(el.textContent || '').trim().slice(0, 24)}"`;
  const BOXES = '.mi, .seg-o, .tab, .chip, .bc, .sb, .sb-side, .sb-clock, .sb-ot, .toast, .banner-t, .banner-s, .ob-card, .ob-skip, .plate, .plate-tag, .ctl-card, .ctl-row, .m-screen.center, .g-key, .g-small, .np-chip, .rp-tag, .rp-line, .rp-skip, .boost, .respawn, .count span, .marker-t, .ctl-dev span, .m-back';
  const tol = 1.5;
  const minPx = 13 * (H / 720) * 0.985;
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('svg')) continue;
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own.length || !visible(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < minPx) out.push(`text too small: ${name(el)} ${fs.toFixed(1)}px < ${minPx.toFixed(1)}px`);
    const scrolled = !!el.closest('.m-scroll');
    const range = document.createRange();
    for (const node of own) {
      range.selectNodeContents(node);
      const t = range.getBoundingClientRect();
      if (!t.width) continue;
      const clipped = el.closest('.np-t');
      if (!clipped && (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible')) out.push(`clipped: ${name(el)}`);
      const r = el.getBoundingClientRect();
      if (!clipped && (t.left < r.left - tol || t.right > r.right + tol)) out.push(`text wider than its element: ${name(el)} ${Math.round(t.width)} > ${Math.round(r.width)}`);
      if (!scrolled && !el.closest('.plate, .marker') && (t.left < -tol || t.right > W + tol || t.top < -tol || t.bottom > H + tol)) out.push(`off screen: ${name(el)}`);
      const box = el.closest(BOXES + ', .cr-item, .cr-lic');
      if (box) {
        const b = box.getBoundingClientRect();
        if (t.left < b.left - tol || t.right > b.right + tol || t.top < b.top - tol || t.bottom > b.bottom + tol) out.push(`text outside its box: ${name(el)} in ${name(box).slice(0, 40)}`);
      }
    }
  }
  // lettering inside drawings: size on screen, inside the drawing, and no two labels touching
  for (const svg of root.querySelectorAll('svg')) {
    if (!visible(svg)) continue;
    const texts = Array.from(svg.querySelectorAll('text'));
    if (!texts.length) continue;
    const sr = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const scale = vb && vb.height ? sr.height / vb.height : 1;
    const rects = [];
    for (const t of texts) {
      const fsz = parseFloat(getComputedStyle(t).fontSize) * scale;
      if (fsz < minPx) out.push(`drawn text too small: "${t.textContent}" ${fsz.toFixed(1)}px < ${minPx.toFixed(1)}px`);
      const r = t.getBoundingClientRect();
      if (svg.classList.contains('pd')) {
        if (r.left < sr.left - tol || r.right > sr.right + tol || r.top < sr.top - tol || r.bottom > sr.bottom + tol) out.push(`drawn text outside its drawing: "${t.textContent}"`);
        if (r.left < -tol || r.right > W + tol) out.push(`drawn text off screen: "${t.textContent}"`);
        for (const o of rects) if (r.left < o.r.right - 1 && r.right > o.r.left + 1 && r.top + r.height * 0.22 < o.r.bottom - o.r.height * 0.22 && r.bottom - r.height * 0.22 > o.r.top + o.r.height * 0.22) out.push(`drawn labels collide: "${t.textContent}" / "${o.t}"`);
        rects.push({ r, t: t.textContent });
      }
    }
    // labels must stay clear of the pad itself
    const body = svg.querySelector('.pd-body');
    if (body) {
      const b = body.getBoundingClientRect();
      for (const o of rects) if (o.r.left < b.right && o.r.right > b.left && o.r.top < b.bottom && o.r.bottom > b.top) out.push(`drawn label over the pad: "${o.t}"`);
    }
  }
  // the centre banner must stay clear of the score header and what hangs under it
  for (const part of root.querySelectorAll('.banner.on > *, .count.on > *')) {
    if (!visible(part)) continue;
    const a = part.getBoundingClientRect();
    for (const sel of ['.sb.on', '.sb.on.ot .sb-ot', '.toast.on']) {
      const o = root.querySelector(sel);
      if (!o || !visible(o)) continue;
      const b = o.getBoundingClientRect();
      if (a.left < b.right && a.right > b.left && a.top < b.bottom + 2 && a.bottom > b.top) out.push(`centre message touches ${sel}: top ${Math.round(a.top)} vs bottom ${Math.round(b.bottom)}`);
    }
  }
  // boxes on screen and rows without collisions
  for (const el of root.querySelectorAll('.m-screen, .m-hints, .mi, .ctl-card, .sb, .boost, .bc, .strip, .ob, .rp-tag, .rp-line, .rp-skip, .toast, .count, .banner, .respawn')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -tol || r.right > W + tol || r.top < -tol || r.bottom > H + tol) out.push(`box off screen: ${name(el).slice(0, 50)} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`);
  }
  for (const row of root.querySelectorAll('.mi.row, .ctl-row, .mi.tabs, .hint, .chip, .bc, .ob-main, .sb-side')) {
    if (!visible(row)) continue;
    const kids = Array.from(row.children).filter((k) => visible(k) && getComputedStyle(k).position !== 'absolute');
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1].getBoundingClientRect(), b = kids[i].getBoundingClientRect();
      if (a.right > b.left + tol) out.push(`siblings overlap: ${name(kids[i - 1]).slice(0, 40)} / ${name(kids[i]).slice(0, 40)}`);
    }
    const rr = row.getBoundingClientRect();
    for (const k of kids) {
      const b = k.getBoundingClientRect();
      if (b.left < rr.left - tol || b.right > rr.right + tol) out.push(`child outside row: ${name(k).slice(0, 40)}`);
    }
  }
  // the hint bar must not sit on the screen's content
  const hints = root.querySelector('.m-hints');
  const items = root.querySelector('.m-screen');
  if (hints && items && visible(hints) && visible(items) && !items.classList.contains('side')) {
    const a = hints.getBoundingClientRect();
    const last = items.querySelector('.m-items')?.lastElementChild ?? items.lastElementChild;
    const b = (items.classList.contains('center') ? items : last)?.getBoundingClientRect();
    if (b && b.bottom > a.top + tol && b.top < a.bottom) out.push(`hints overlap content: content bottom ${Math.round(b.bottom)} > hints top ${Math.round(a.top)}`);
  }
  if (hints && items && visible(hints) && items.classList.contains('side')) {
    const a = hints.getBoundingClientRect();
    const b = items.querySelector('.m-items').getBoundingClientRect();
    if (b.bottom > a.top + tol) out.push(`hints overlap items: ${Math.round(b.bottom)} > ${Math.round(a.top)}`);
  }
  return out;
};
