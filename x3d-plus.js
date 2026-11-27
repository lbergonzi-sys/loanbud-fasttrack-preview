/* x3d-plus.js · LoanBud SBA FastTrack + Boost · extra depth layer (round 2, calmed for model v2)
 * Adds on top of the page's own fx.js / x3d.js, never replacing them:
 *   - a slow strand of lender nodes along the hero stats rule
 *   - a slow lender-network globe behind the emblem in the dark trust section
 *   - one soft light pass on the closing band each time it comes into view
 *   - the arbiter that lets ONE decorative motion run on screen at a time (window.__ftCalm, also read by trust.js)
 * Model v2 keeps every element and calms it: slower, lower opacity, in view only, one at a time, no pointer tilt.
 * Stops with the page's pause control (html.motion-paused), open dialogs (html.is-locked), hidden tabs and reduced motion. */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function initPlus() {
  const doc = document, win = window, html = doc.documentElement;
  if (html.classList.contains('xp-on')) return;
  html.classList.add('xp-on');
  const $ = (s, r = doc) => r.querySelector(s);
  const RM = win.matchMedia('(prefers-reduced-motion: reduce)');
  const live = () => !RM.matches && !html.classList.contains('motion-paused') && !html.classList.contains('is-locked') && !doc.hidden;

  /* one frame loop */
  const tickers = new Set();
  let raf = 0, last = 0;
  const kick = () => { if (!raf) raf = win.requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    const gap = now - last; last = now;
    const dt = gap > 0 && gap < 250 ? Math.min(.05, gap / 1000) : 1 / 60;
    let alive = false;
    for (const t of tickers) if (t(dt)) alive = true;
    if (alive) kick();
  }
  const viewFns = new Map();
  const io = new win.IntersectionObserver(es => { es.forEach(e => (viewFns.get(e.target) || []).forEach(f => f(e.isIntersecting))); kick(); });
  const onView = (el, fn) => { viewFns.set(el, (viewFns.get(el) || []).concat(fn)); io.observe(el); };

  /* ---------- calm: one decorative motion on screen at a time ----------
   * Candidates: the lender strand, the trust globe, the specialist route cloud (drawn by trust.js, which asks
   * window.__ftCalm) and the closing light pass. The hero emblem belongs to x3d.js and keeps its own motion, so
   * while any of its stage is on screen (the film plays there too) nothing registered here moves. Otherwise the
   * candidate that is most fully on screen holds the floor, and the others rest on a still frame. */
  const calm = (() => {
    const items = new Map();                                   // key -> element
    let owner = '', held = '', heldUntil = 0, pending = 0;
    const shown = el => {                                      // 0..1: how fully the element is on screen
      if (!el || !el.isConnected) return 0;
      const r = el.getBoundingClientRect(), vh = win.innerHeight || html.clientHeight || 0;
      if (!(r.width > 0 && r.height > 0 && vh > 0)) return 0;
      const vis = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      return vis > 0 ? vis / Math.min(r.height, vh) : 0;
    };
    const stage = $('.ft-hero__visual');
    const emblemOn = () => !!stage && shown(stage) > 0;
    const usable = key => key !== 'route' || html.classList.contains('tr-on');   // the route cloud only moves when trust.js runs
    function decide() {
      pending = 0;
      let next = '';
      if (live()) {
        if (held && win.performance.now() < heldUntil) next = held;
        else {
          held = '';
          if (emblemOn()) next = 'emblem';
          else {
            let best = 0;
            items.forEach((el, key) => { if (!usable(key)) return; const s = shown(el); if (s > best) { best = s; next = key; } });
            const cur = items.has(owner) && usable(owner) ? shown(items.get(owner)) : 0;
            if (cur >= .3 && cur >= best - .2) next = owner;   // whatever is already moving keeps the floor until it is clearly leaving
          }
        }
      }
      if (next === owner) return;
      owner = next;
      try { doc.dispatchEvent(new win.CustomEvent('ft:calm', { detail: { owner } })); } catch { /* ignore */ }
      kick();
    }
    const ask = () => { if (!pending) pending = win.requestAnimationFrame(decide); };
    const cio = new win.IntersectionObserver(ask, { threshold: [0, .15, .3, .45, .6, .75, .9, 1] });
    if (stage) cio.observe(stage);
    new win.MutationObserver(() => { ask(); kick(); }).observe(html, { attributes: true, attributeFilter: ['class'] });
    doc.addEventListener('visibilitychange', () => { ask(); kick(); });
    doc.addEventListener('ft:panel', ask);
    win.addEventListener('resize', ask, { passive: true });
    return {
      add(key, el) { if (!el) return; items.set(key, el); cio.observe(el); ask(); },
      owns: key => owner === key,
      /* a motion the reader asked for (the route path) takes the floor for its own length */
      hold(key, ms) { held = String(key); heldUntil = win.performance.now() + ms; win.setTimeout(ask, ms + 40); ask(); },
      ask
    };
  })();
  win.__ftCalm = calm;
  calm.add('route', $('#tr-route .tr-route__viz'));

  /* a canvas that only paints while visible; it moves only while it holds the floor and draws one still frame otherwise */
  function canvasLoop(c, key, draw) {
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const S = { t: 3, w: 0, h: 0, inView: false, drawn: false };
    S.size = (w, h) => {
      const d = Math.min(2, win.devicePixelRatio || 1);
      S.w = w; S.h = h; c.width = Math.max(2, Math.round(w * d)); c.height = Math.max(2, Math.round(h * d));
      ctx.setTransform(d, 0, 0, d, 0, 0); S.drawn = false; kick();
    };
    onView(c, v => { S.inView = v; });
    calm.add(key, c);
    tickers.add(dt => {
      if (!S.inView || !S.w) return false;
      const run = live() && calm.owns(key);
      if (run) S.t += dt; else if (S.drawn) return false;
      draw(ctx, S); S.drawn = true;
      return run;
    });
    return S;
  }

  /* ---------- hero stats: lender strand (slow: one turn in about 40 s) ---------- */
  (function strand() {
    const rail = $('.ft-stats');
    if (!rail || !rail.parentNode) return;
    const wrap = doc.createElement('div'); wrap.className = 'xp-strand-wrap'; wrap.setAttribute('aria-hidden', 'true');
    const c = doc.createElement('canvas'); c.className = 'xp-strand';
    wrap.appendChild(c); rail.parentNode.insertBefore(wrap, rail);
    const N = 60, COL = ['0,163,91', '137,205,173', '11,12,61', '0,163,91', '237,183,75'];
    let seed = 350000;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const nodes = Array.from({ length: N }, (_, i) => ({ u: (i + .15 + rnd() * .7) / N, a: rnd() * 6.283, r: .55 + rnd() * .45, c: COL[i % COL.length] }));
    const S = canvasLoop(c, 'strand', (ctx, S) => {
      const { w, h, t } = S, mid = h / 2, R = h * .36, wave = (t * .045) % 1.3 - .15;
      const M = clamp(Math.round(w / 20), 12, N), k = clamp(h / 30, .6, 1);   // a narrow or thin band carries fewer, smaller nodes
      ctx.clearRect(0, 0, w, h);
      const P = [];
      for (let i = 0; i < M; i++) { const n = nodes[Math.floor(i * N / M)], a = n.a + t * .16, d = (Math.cos(a) + 1) / 2; P.push({ x: n.u * w, y: mid + Math.sin(a) * R * n.r, d, hot: Math.max(0, 1 - Math.abs(n.u - wave) / .09), c: n.c }); }
      ctx.lineWidth = 1;
      for (let i = 0; i < M; i++) for (let j = i + 1; j < Math.min(M, i + 4); j++) {
        const A = P[i], B = P[j], dx = B.x - A.x; if (dx > 96) break;
        ctx.strokeStyle = `rgba(0,163,91,${((.07 + .14 * Math.max(A.hot, B.hot)) * (1 - dx / 96) * (.35 + .65 * (A.d + B.d) / 2)).toFixed(3)})`;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }
      P.sort((a, b) => a.d - b.d).forEach(p => { ctx.fillStyle = `rgba(${p.c},${(.2 + .55 * p.d + .12 * p.hot).toFixed(3)})`; ctx.beginPath(); ctx.arc(p.x, p.y, (.9 + 1.5 * p.d + .8 * p.hot) * k, 0, 6.283); ctx.fill(); });
    });
    /* The strand lives in the free band between the line above it and the stats rule, so it never runs over text.
       (In model v2 a text line sits right above the stats; the old fixed 48 px band crossed it.) */
    const fit = () => {
      const prev = wrap.previousElementSibling, pr = prev ? prev.getBoundingClientRect() : null;
      const y0 = wrap.getBoundingClientRect().top, rule = rail.getBoundingClientRect().top;
      const gap = pr && pr.height > 0 ? rule - pr.bottom : 0;
      const h = gap >= 14 && gap <= 160 ? clamp(gap - 8, 10, 40) : 20;
      const top = gap >= 14 && gap <= 160 ? pr.bottom + (gap - h) / 2 : rule - 4 - h;
      c.style.height = h + 'px';
      c.style.top = (top - y0).toFixed(1) + 'px';
      const r = c.getBoundingClientRect();
      if (Math.abs(r.width - S.w) > .5 || Math.abs(r.height - S.h) > .5) S.size(r.width, r.height);
    };
    if (S) { new win.ResizeObserver(fit).observe(c); new win.ResizeObserver(fit).observe(rail); fit(); }
  })();

  /* ---------- trust: lender-network globe on the dark band (slow: one turn in about 90 s, two soft arcs at most) ---------- */
  (function globe() {
    const top = $('.ft-trust__top'), tile = $('.ft-trust__tile');
    if (!top || !tile) return;
    const c = doc.createElement('canvas'); c.className = 'xp-globe'; c.setAttribute('aria-hidden', 'true');
    top.insertBefore(c, top.firstChild);
    const N = 70, pts = [], arcs = [], LIFE = 3.4;             // seconds an arc takes to cross
    for (let i = 0; i < N; i++) { const y = 1 - (i + .5) / N * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963; pts.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    const COL = ['137,205,173', '255,255,255', '0,163,91', '137,205,173', '237,183,75'];
    let seed = 7, nextArc = 0;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const rot = (p, ry, rx) => { const x = p[0] * Math.cos(ry) + p[2] * Math.sin(ry), z0 = -p[0] * Math.sin(ry) + p[2] * Math.cos(ry); return [x, p[1] * Math.cos(rx) - z0 * Math.sin(rx), p[1] * Math.sin(rx) + z0 * Math.cos(rx)]; };
    /* 0..1 warmth of a node: it eases in and out as an arc leaves or lands, it never pops */
    const heat = (i, t) => { let m = 0; for (const A of arcs) { const e = t - A.s; if (A.a === i) m = Math.max(m, clamp(1 - Math.abs(e - .5) / .5, 0, 1)); if (A.b === i) m = Math.max(m, clamp(1 - Math.abs(e - LIFE) / .9, 0, 1)); } return m; };
    const S = canvasLoop(c, 'globe', (ctx, S) => {
      const D = S.w, R = D * .4, cx = D / 2, cy = D / 2, t = S.t, ry = t * .07, rx = .38;
      const proj = p => { const q = rot(p, ry, rx), k = 1 / (1 - q[2] * .18); return [cx + q[0] * R * k, cy - q[1] * R * k, q[2]]; };
      ctx.clearRect(0, 0, D, D);
      const g = ctx.createRadialGradient(cx - R * .3, cy - R * .35, R * .1, cx, cy, R * 1.15);
      g.addColorStop(0, 'rgba(137,205,173,.2)'); g.addColorStop(.7, 'rgba(137,205,173,.05)'); g.addColorStop(1, 'rgba(137,205,173,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.15, 0, 6.283); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(137,205,173,.12)';
      for (let m = 0; m < 6; m++) { ctx.beginPath(); for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.283, b = m / 6 * Math.PI, q = proj([Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.stroke(); }
      for (const lat of [-.6, 0, .6]) { const rr = Math.sqrt(1 - lat * lat); ctx.beginPath(); for (let i = 0; i <= 48; i++) { const a = i / 48 * 6.283, q = proj([Math.cos(a) * rr, lat, Math.sin(a) * rr]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.stroke(); }
      if (t > nextArc && arcs.length < 2) { const a = Math.floor(rnd() * N); let b = Math.floor(rnd() * N); if (b === a) b = (a + 9) % N; arcs.push({ a, b, s: t }); nextArc = t + 2.6 + rnd() * 2.4; }
      for (let i = arcs.length - 1; i >= 0; i--) {
        const A = arcs[i], k = (t - A.s) / LIFE;
        if (k >= 1.35 || k < 0) { arcs.splice(i, 1); continue; }
        const pa = pts[A.a], pb = pts[A.b], om = Math.acos(clamp(pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2], -1, 1)) || .001, so = Math.sin(om) || .001;
        const head = Math.min(1, k), tail = Math.max(0, k - .35);
        ctx.beginPath();
        for (let j = 0; j <= 24; j++) { const u = tail + (head - tail) * j / 24, w1 = Math.sin((1 - u) * om) / so, w2 = Math.sin(u * om) / so, lift = 1 + .22 * Math.sin(Math.PI * u); const q = proj([(pa[0] * w1 + pb[0] * w2) * lift, (pa[1] * w1 + pb[1] * w2) * lift, (pa[2] * w1 + pb[2] * w2) * lift]); j ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
        ctx.strokeStyle = `rgba(137,205,173,${(.5 * Math.min(1, k / .15) * (1 - Math.max(0, k - 1) / .35)).toFixed(3)})`; ctx.lineWidth = 1.25; ctx.stroke(); ctx.lineWidth = 1;
      }
      pts.map((p, i) => [proj(p), i]).sort((a, b) => a[0][2] - b[0][2]).forEach(([q, i]) => {
        const d = (q[2] + 1) / 2, hot = heat(i, t);
        ctx.fillStyle = `rgba(${COL[i % COL.length]},${(.12 + .6 * d).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(q[0], q[1], 1 + 2.1 * d + 1.2 * hot, 0, 6.283); ctx.fill();
        if (hot > .02) { ctx.strokeStyle = `rgba(137,205,173,${(.28 * hot).toFixed(3)})`; ctx.beginPath(); ctx.arc(q[0], q[1], 7 + 2 * d, 0, 6.283); ctx.stroke(); }
      });
    });
    const place = () => {
      if (!S) return;
      const shown = tile.offsetWidth > 0 && win.getComputedStyle(tile).display !== 'none';
      c.style.display = shown ? '' : 'none';           // the page hides the emblem on phones: the globe goes with it
      if (!shown) return;
      /* the whole sphere stays inside the band: it clears the top edge of the section, the right edge of the page and
         the rule of the proof cards under it (it used to be cut flat at the top and to run over that rule).
         .42 = the wire radius (.4 of the canvas) plus its perspective bulge. */
      const sec = top.closest('section') || top.parentElement, next = top.nextElementSibling;
      const midY = tile.offsetTop + tile.offsetHeight / 2, midX = tile.offsetLeft + tile.offsetWidth / 2;
      const room = Math.min(
        top.offsetTop + midY,
        next ? next.offsetTop - top.offsetTop - midY : 1e4,
        sec.clientWidth - top.offsetLeft - midX
      );
      const narrow = win.innerWidth < 768, D = narrow ? 220 : clamp((room - 6) / .42, 220, 440);
      c.style.width = c.style.height = D + 'px';
      c.style.left = (tile.offsetLeft + tile.offsetWidth / 2 - D / 2) + 'px';
      c.style.top = (tile.offsetTop + tile.offsetHeight / 2 - D / 2) + 'px';
      S.size(D, D);
    };
    new win.ResizeObserver(place).observe(top);
    place();
  })();

  /* ---------- keep reading: the cards no longer tilt or carry a moving glare ----------
   * They keep one gentle lift on hover and focus, done in CSS (v2-bottom.css), so nothing here follows the pointer. */

  /* ---------- closing band: one soft light pass each time it holds the floor (the pass itself is CSS) ---------- */
  (function sweep() {
    const band = $('.ft-close');
    if (!band) return;
    calm.add('close', band);
    doc.addEventListener('ft:calm', e => band.classList.toggle('xp-live', !!(e.detail && e.detail.owner === 'close')));
  })();
}

export default initPlus;
