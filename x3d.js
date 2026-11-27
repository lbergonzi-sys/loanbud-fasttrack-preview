/* x3d.js · LoanBud · SBA FastTrack(R) with Boost(R) · depth and motion layer
 * Sits on top of fx.js (living photos) and never replaces it. Adds:
 *   - a bright WebGL hero scene, "the clear lane": a white ceramic slab with the LoanBud emblem on the photo's
 *     signature corner, an Oasis ribbon with Icon Green chevrons moving forward, Citron coins and soft motes
 *   - (model v2) the content photos rest: no pointer tilt, no moving glare; fx.js still plays their clip in view
 *   - an isometric "runway" (two equal-volume bars) for story beat 3
 *   - count-ups for the three verified stat tiles (the real text is never replaced, see countUp)
 *   - header reading progress, one-time reveals, magnetic primary buttons, a rotating emblem tile
 * Contract: export initX3({ reducedMotion }) -> { destroy(), setReducedMotion(v), refresh() }.
 * Every class this file adds starts with "ft-3d-". It honours html.motion-paused (the page's motion switch),
 * html.is-locked (a dialog is open), hidden tabs and reduced motion. three.js is imported lazily, after idle,
 * and only inside heroScene(): the page is complete without it.
 * QA switches: ?x3=off (no WebGL scene, DOM depth layer still runs), ?x3=force (full scene on a software GPU),
 * ?x3=lite (light scene on any GPU). */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const backOut = t => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const SOFT_GPU = /swiftshader|llvmpipe|softpipe|software|basic render|warp/i;

let current = null;

export function initX3(opts) {
  if (current) { try { current.destroy(); } catch { /* ignore */ } current = null; }
  current = build(opts || {});
  return current;
}

function build(opts) {
  const doc = document, win = window, html = doc.documentElement;
  const $ = (s, r = doc) => r.querySelector(s);
  const $$ = (s, r = doc) => Array.from(r.querySelectorAll(s));
  const fine = win.matchMedia('(hover:hover) and (pointer:fine)');
  const rmQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
  const qs = new URLSearchParams(win.location.search);
  let RM = opts.reducedMotion === undefined ? rmQuery.matches : !!opts.reducedMotion;
  let destroyed = false;
  const still = () => RM || html.classList.contains('motion-paused');
  const live = () => !destroyed && !still() && !html.classList.contains('is-locked') && !doc.hidden;
  const visibleNow = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < win.innerHeight; };
  html.classList.add('ft-3d-on');
  html.classList.toggle('ft-rm', RM);

  const cleanups = [];
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); cleanups.push(() => t.removeEventListener(ev, fn, o)); };
  const added = [];                                  // nodes and classes to undo in destroy()

  /* ---------- one frame loop (a Set of tickers; each returns true while it needs another frame) ---------- */
  const tickers = new Set();
  let raf = 0, last = 0;
  const kick = () => { if (!destroyed && !raf) raf = win.requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    if (destroyed) return;
    const gap = now - last; last = now;
    const dt = gap > 0 && gap < 250 ? Math.min(.05, gap / 1000) : 1 / 60;
    let alive = false;
    for (const t of tickers) if (t(dt, now / 1000)) alive = true;
    if (alive) kick();
  }
  const mo = new win.MutationObserver(kick);
  mo.observe(html, { attributes: true, attributeFilter: ['class'] });
  on(doc, 'visibilitychange', () => { if (doc.hidden) finishCounts(); kick(); });

  /* ---------- in-view helpers ---------- */
  const seenFns = new Map(), viewFns = new Map();
  const seenIO = new win.IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    seenIO.unobserve(e.target);
    (seenFns.get(e.target) || []).forEach(f => f());
    seenFns.delete(e.target);
  }), { threshold: .12, rootMargin: '0px 0px -5% 0px' });
  const onSeen = (el, fn) => {
    if (!el) return;
    if (visibleNow(el)) { fn(); return; }
    const a = seenFns.get(el);
    if (a) a.push(fn); else { seenFns.set(el, [fn]); seenIO.observe(el); }
  };
  const viewIO = new win.IntersectionObserver(es => { es.forEach(e => (viewFns.get(e.target) || []).forEach(f => f(e.isIntersecting))); kick(); });
  const onView = (el, fn) => { const a = viewFns.get(el); if (a) a.push(fn); else { viewFns.set(el, [fn]); viewIO.observe(el); } };

  /* ---------- scroll position (one passive listener, read by progress and the hero scene) ---------- */
  let scrollY = win.scrollY, scrollDirty = true;
  on(win, 'scroll', () => { scrollY = win.scrollY; scrollDirty = true; kick(); }, { passive: true });

  /* ---------- header lane progress ---------- */
  const hdr = $('.ft-hdr');
  let bar = null;
  if (hdr) {
    bar = doc.createElement('span');
    bar.className = 'ft-3d-progress'; bar.setAttribute('aria-hidden', 'true');
    hdr.appendChild(bar); added.push(bar);
    tickers.add(() => {
      if (!scrollDirty) return false;
      scrollDirty = false;
      const max = html.scrollHeight - win.innerHeight;
      bar.style.setProperty('--ft-3d-p', max > 0 ? clamp(scrollY / max, 0, 1).toFixed(4) : '0');
      return false;
    });
  }

  /* ---------- count-ups ----------
   * The real text of the element is never touched: it stays in the DOM, exact, for readers, crawlers and
   * assistive tech. While a count runs the real text is made transparent and the running number is painted by
   * a pseudo-element (content: attr(data-ft-3d-now)). Every exit path (finish, interrupt, pause, hidden tab,
   * destroy, timeout) removes the class and the attribute, so the true value is always what is left.
   * A tile only animates when data-ft-count equals the number in its own text, so a mismatch can never run. */
  const counters = new Set();
  const usd = v => '$' + v.toLocaleString('en-US');
  const plain = v => String(v);
  function endCount(c) {
    if (c.done) return;
    c.done = true;
    win.clearTimeout(c.timer);
    c.el.classList.remove('ft-3d-counting');
    c.el.removeAttribute('data-ft-3d-now');
    c.el.style.removeProperty('--ft-3d-cc');
    counters.delete(c);
  }
  function finishCounts() { Array.from(counters).forEach(endCount); }
  cleanups.push(finishCounts);
  function countUp(el) {
    if (!el || still() || el.classList.contains('ft-3d-counting')) return;
    const to = parseInt(String(el.getAttribute('data-ft-count')).replace(/[^0-9]/g, ''), 10);
    const real = parseInt(String(el.textContent).replace(/[^0-9]/g, ''), 10);
    if (!Number.isFinite(to) || to <= 0 || to !== real) return;       // text and data must agree, or no animation
    const fmt = el.getAttribute('data-ft-fmt') === 'usd' ? usd : plain;
    const dur = 1200, c = { el, to, fmt, t0: 0, done: false, timer: 0 };
    el.style.setProperty('--ft-3d-cc', win.getComputedStyle(el).color);
    el.setAttribute('data-ft-3d-now', fmt(0));
    el.classList.add('ft-3d-counting');
    counters.add(c);
    c.timer = win.setTimeout(() => endCount(c), dur + 500);           // safety net even if frames stop
    tickers.add(function run(dt, now) {
      if (c.done) { tickers.delete(run); return false; }
      if (!live()) { endCount(c); tickers.delete(run); return false; }
      if (!c.t0) c.t0 = now;
      const k = clamp((now - c.t0) / (dur / 1000), 0, 1);
      if (k >= 1) { endCount(c); tickers.delete(run); return false; }
      el.setAttribute('data-ft-3d-now', fmt(Math.round(to * easeOut(k))));
      return true;
    });
    kick();
  }
  const statEls = $$('.ft-stat [data-ft-count]');
  if (statEls.length) {
    const host = statEls[0].closest('.ft-stat');
    const parent = host && host.parentElement;
    onSeen(parent || statEls[0], () => win.setTimeout(() => { if (!destroyed) statEls.forEach((el, i) => win.setTimeout(() => !destroyed && countUp(el), i * 120)); }, 250));
  }

  /* ---------- one-time reveals (only for content that starts below the fold) ---------- */
  $$('[data-ft-reveal]').forEach((el, i) => {
    if (still() || visibleNow(el)) return;
    el.style.setProperty('--ft-3d-d', String(Math.min(i % 4, 3)));
    el.classList.add('ft-3d-rv');
    onSeen(el, () => {
      el.classList.add('ft-3d-in');
      win.setTimeout(() => el.classList.remove('ft-3d-rv', 'ft-3d-in'), 1300 + (i % 4) * 90);
    });
  });

  /* ---------- springs: tilt, magnetic buttons, emblem tile (fine pointers only, one eased update per frame) ---------- */
  const springs = [];
  function addSpring(S) { springs.push(S); return S; }
  tickers.add(dt => {
    let alive = false;
    const k = 1 - Math.exp(-dt * 9);
    for (const S of springs) {
      if (!live()) { S.tx = S.ty = 0; }
      S.x += (S.tx - S.x) * k; S.y += (S.ty - S.y) * k;
      const moving = Math.abs(S.tx - S.x) > .002 || Math.abs(S.ty - S.y) > .002;
      if (!moving) { S.x = S.tx; S.y = S.ty; }
      S.apply(S.x, S.y);
      if (moving) alive = true;
    }
    return alive;
  });

  /* content photos (model v2): they rest. No pointer tilt and no moving glare, so nothing here follows the pointer.
     Each photo keeps its place and its clip (fx.js plays it while the photo is in view). The marker class lets the
     page address these figures; the old tilt class (ft-3d-tilt) is no longer set, so its 3D transform never applies. */
  $$('.ph[data-ft-3d="tilt"]').forEach(el => {
    el.classList.add('ft-3d-rest');
    added.push(() => { el.classList.remove('ft-3d-rest'); });
  });

  /* magnetic primary CTA (translate, at most 6px) */
  $$('.btn--primary[data-ft-cta]').forEach(b => {
    const S = addSpring({ tx: 0, ty: 0, x: 0, y: 0, apply(x, y) { b.style.translate = (x || y) ? `${(x * 6).toFixed(2)}px ${(y * 6).toFixed(2)}px` : ''; } });
    on(b, 'pointermove', e => {
      if (e.pointerType === 'touch' || !fine.matches || !live()) return;
      const r = b.getBoundingClientRect();
      if (!r.width) return;
      S.tx = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1);
      S.ty = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1);
      kick();
    }, { passive: true });
    on(b, 'pointerleave', () => { S.tx = S.ty = 0; kick(); });
    added.push(() => { b.style.translate = ''; });
  });

  /* trust panel emblem tile (model v2): it rests. The slow globe behind it (x3d-plus.js) is the one moving element
     of that screen, so the tile no longer turns with the pointer. The class stays, with no rotation set. */
  $$('[data-ft-3d="emblem"]').forEach(el => {
    el.classList.add('ft-3d-emblem');
    added.push(() => { el.classList.remove('ft-3d-emblem'); el.style.removeProperty('--ft-3d-ey'); });
  });

  /* ---------- isometric runway (story beat 3): two bars of equal volume, no numbers ----------
   * tall and narrow = "Shorter clock", low and wide = "Longer clock". 20*20*64 = 64*25*16 = 25,600 */
  $$('[data-ft-3d="runway"]').forEach(host => {
    if (host.querySelector('.ft-3d-stage')) return;
    const bar = (cls, w, d, h, x, y, color) =>
      `<span class="ft-3d-bar ${cls}" style="--w:${w}px;--d:${d}px;--h:${h}px;--x:${x}px;--y:${y}px;--c:${color}"><i class="ft-3d-t"></i><i class="ft-3d-f"></i><i class="ft-3d-s"></i></span>`;
    host.innerHTML =
      '<span class="ft-3d-stage"><span class="ft-3d-scene"><i class="ft-3d-floor"></i>' +
      bar('ft-3d-bar--short', 20, 20, 64, -52, -14, 'var(--ft-citron,#EDB74B)') +
      bar('ft-3d-bar--long', 64, 25, 16, -12, -16, 'var(--ft-green,#00A35B)') +
      '</span></span>' +
      '<span class="ft-3d-cap"><b class="ft-3d-cap--short">Shorter clock</b><b class="ft-3d-cap--long">Longer clock</b></span>';
    added.push(() => { host.innerHTML = ''; host.classList.remove('is-up'); });
    const up = () => { host.classList.add('is-up'); };
    const down = () => { host.classList.remove('is-up'); };
    const stage = $('#stage');
    const stepNow = () => (stage && stage.getAttribute('data-step')) || '';
    if (still()) up();
    on(doc, 'ft:beat', e => {
      const step = e && e.detail ? Number(e.detail.step) : 0;
      if (step !== 3) { down(); return; }
      if (still()) { up(); return; }
      down();
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => { if (!destroyed) up(); }));
    });
    // beat 3 already showing (deep link or no stepper): rise once when the runway scrolls into view
    onSeen(host, () => { if (!stage || stepNow() === '' || stepNow() === '3' || still()) up(); });
  });

  /* ---------- hero scene (three.js, lazy, never in the critical path) ---------- */
  const mode = qs.get('x3');
  const idle = cb => ('requestIdleCallback' in win ? win.requestIdleCallback(cb, { timeout: 1500 }) : win.setTimeout(cb, 200));
  const conn = navigator.connection;
  const saveData = !!(conn && conn.saveData);
  let sceneApi = null;
  /* The WebGL import (about 700 KB) is skipped while motion is off, and on phones waits for the first scroll or touch,
     so it never competes with first paint. The photo and the CSS depth layer carry the page meanwhile. */
  let sceneStarted = false;
  const startScene = () => {
    if (sceneStarted || destroyed || mode === 'off' || saveData) return;
    if (still() && mode !== 'force') return;
    sceneStarted = true;
    const go = () => idle(() => { if (!destroyed) heroScene().catch(() => {}); });
    const gated = () => {
      if (win.innerWidth < 768 && mode !== 'force') {
        const once = () => { ['scroll', 'pointerdown', 'keydown'].forEach(ev => win.removeEventListener(ev, once)); go(); };
        ['scroll', 'pointerdown', 'keydown'].forEach(ev => on(win, ev, once, { passive: true }));
      } else go();
    };
    if (doc.readyState === 'complete') gated(); else on(win, 'load', gated, { once: true });
  };
  startScene();

  async function heroScene() {
    const vis = $('.ft-hero__visual'), fig = $('#hero-photo');
    if (!vis || !fig) return;
    const force = mode === 'force';
    /* cheap probe first: no WebGL means no scene; a software rasteriser gets the light scene instead of none */
    let lite = mode === 'lite';
    {
      const probe = doc.createElement('canvas');
      const g = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!g) return;
      let ren = '';
      try { const x = g.getExtension('WEBGL_debug_renderer_info'); ren = String(x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)); } catch { ren = ''; }
      try { const l = g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); } catch { /* ignore */ }
      if (!force && SOFT_GPU.test(ren)) lite = true;
    }
    if (win.innerWidth < 768 || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 4)) lite = true;
    const THREE = await import('./vendor/three.module.min.js');
    if (destroyed) return;

    const canvas = doc.createElement('canvas');
    canvas.className = 'ft-3d-hero' + (lite ? ' is-lite' : '');
    canvas.setAttribute('aria-hidden', 'true');
    vis.appendChild(canvas); added.push(canvas);
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !lite, powerPreference: 'default' }); }
    catch { canvas.remove(); return; }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, .1, 60);
    camera.position.z = 12;
    const V3 = THREE.Vector3;

    /* studio environment baked once into a PMREM: white and warm softboxes, mid walls (never a dark box) */
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), new THREE.MeshBasicMaterial({ color: 0x6B7F84, side: THREE.BackSide })));
    const panel = (w, h, x, y, z, col, k) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    };
    panel(12, 7, 0, 9, 2, 0xffffff, 12);
    panel(6, 10, 9, 1, 3, 0xfff0d2, 8);
    panel(6, 9, -9, 0, 2, 0xdff3e9, 7);
    panel(10, 4, 0, -8, 4, 0xffffff, 4);
    panel(8, 8, 0, 2, 10, 0xffffff, 5);
    const pm = new THREE.PMREMGenerator(renderer);
    const envRT = pm.fromScene(env, .03);
    scene.environment = envRT.texture;
    pm.dispose();
    env.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.3);
    sun.position.set(-3, 5, 6);
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x89CDAD, .6));

    /* ---- emblem slab: a square with ONE rounded corner (the official signature shape) ---- */
    const slabG = new THREE.Group();
    scene.add(slabG);
    const sh = new THREE.Shape(), hh = .5, rr = .42;
    sh.moveTo(-hh, -hh); sh.lineTo(hh, -hh); sh.lineTo(hh, hh - rr);
    sh.absarc(hh - rr, hh - rr, rr, 0, Math.PI / 2, false);
    sh.lineTo(-hh, hh); sh.lineTo(-hh, -hh);
    const depth = .14, bev = .02;
    const slabGeo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: lite ? 2 : 4, curveSegments: lite ? 8 : 18 });
    slabGeo.center();
    const slabMat = new THREE.MeshPhysicalMaterial({ color: 0xF1F7F4, roughness: .28, clearcoat: 1, clearcoatRoughness: .12, envMapIntensity: .9 });
    slabG.add(new THREE.Mesh(slabGeo, slabMat));
    let decalMat = null, decalGeo = null, emblemTex = null;
    new THREE.TextureLoader().load('img/emblem.png', tex => {
      if (destroyed) { tex.dispose(); return; }
      emblemTex = tex;
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const ar = tex.image && tex.image.height ? tex.image.width / tex.image.height : .746;
      const dh = .6, dw = dh * ar;                               // 0.6 tall keeps the emblem well inside the slab
      decalMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
      decalGeo = new THREE.PlaneGeometry(dw, dh);
      const z = depth / 2 + bev + .003;
      [1, -1].forEach(dz => { const p = new THREE.Mesh(decalGeo, decalMat); p.position.set(-.04, -.03, dz * z); if (dz < 0) p.rotation.y = Math.PI; slabG.add(p); });
      dirty = true; kick();
    });

    /* soft contact shadow so the white ceramic reads on a white page (Lake Front at low alpha, no CSS filter needed) */
    const shc = doc.createElement('canvas'); shc.width = shc.height = 64;
    const shx = shc.getContext('2d'), shg = shx.createRadialGradient(32, 32, 4, 32, 32, 32);
    shg.addColorStop(0, 'rgba(5,63,79,.34)'); shg.addColorStop(.6, 'rgba(5,63,79,.12)'); shg.addColorStop(1, 'rgba(5,63,79,0)');
    shx.fillStyle = shg; shx.fillRect(0, 0, 64, 64);
    const shadowTex = new THREE.CanvasTexture(shc);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false }));
    scene.add(shadow);

    /* ---- the lane: a ribbon along a Catmull-Rom curve, frames sampled once (position, tangent, width, normal) ---- */
    const NSEG = lite ? 60 : 120, NS = 240;
    const lane = new THREE.Group();
    scene.add(lane);
    const sPos = new Float32Array((NS + 1) * 3), sT = new Float32Array((NS + 1) * 3), sW = new Float32Array((NS + 1) * 3), sN = new Float32Array((NS + 1) * 3);
    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0x89CDAD, roughness: .5, metalness: 0, side: THREE.DoubleSide, envMapIntensity: .8 });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x00A35B, toneMapped: false });
    let ribbon = null, edgeL = null, edgeR = null, ribbonGeo = null, edgeGeoL = null, edgeGeoR = null, edgeSegs = 0;
    const EDGE_RADIAL = lite ? 3 : 5;

    /* chevrons: one InstancedMesh, Icon Green, travelling forward along the lane */
    const CH_N = lite ? 5 : 9;
    const chShape = new THREE.Shape();
    chShape.moveTo(-.42, -.5); chShape.lineTo(.08, -.5); chShape.lineTo(.5, 0); chShape.lineTo(.08, .5); chShape.lineTo(-.42, .5); chShape.lineTo(0, 0); chShape.closePath();
    const chGeo = new THREE.ExtrudeGeometry(chShape, { depth: .3, bevelEnabled: false });
    chGeo.center();
    const chMat = new THREE.MeshStandardMaterial({ color: 0x00A35B, roughness: .4, metalness: 0, envMapIntensity: .8 });
    const chevrons = new THREE.InstancedMesh(chGeo, chMat, CH_N);
    chevrons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    chevrons.frustumCulled = false;
    lane.add(chevrons);

    /* coins: Citron, metal, hover along the lane with a sine bob and a slow spin; no text on them */
    const COIN_N = lite ? 4 : 6;
    const coinGeo = new THREE.CylinderGeometry(.16, .16, .035, lite ? 20 : 32);
    const coinMat = new THREE.MeshPhysicalMaterial({ color: 0xEDB74B, metalness: 1, roughness: .22, clearcoat: .4, clearcoatRoughness: .2, envMapIntensity: 1.1 });
    const coins = [];
    for (let i = 0; i < COIN_N; i++) { const m = new THREE.Mesh(coinGeo, coinMat); m.rotation.x = Math.PI / 2; const g = new THREE.Group(); g.add(m); g.userData.u = (i + .6) / (COIN_N + .4) * .88 + .04; g.userData.ph = i * 1.7; lane.add(g); coins.push({ g, m }); }

    /* motes: soft points in Icon Green / Oasis / Citron / white, drifting upward, kept in the outer band */
    const MN = lite ? 24 : 60, mpos = new Float32Array(MN * 3), mcol = new Float32Array(MN * 3), seeds = [];
    const pal = [new THREE.Color(0x00A35B), new THREE.Color(0x89CDAD), new THREE.Color(0xEDB74B), new THREE.Color(0xffffff)];
    for (let i = 0; i < MN; i++) {
      seeds.push({ x: Math.random(), y: Math.random(), z: Math.random() * 1.6 - 1, v: .012 + Math.random() * .03, w: Math.random() * 6.283 });
      pal[i % pal.length].toArray(mcol, i * 3);
    }
    const mgeo = new THREE.BufferGeometry();
    mgeo.setAttribute('position', new THREE.BufferAttribute(mpos, 3));
    mgeo.setAttribute('color', new THREE.BufferAttribute(mcol, 3));
    const sc = doc.createElement('canvas'); sc.width = sc.height = 64;
    const sx = sc.getContext('2d'), grad = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(.35, 'rgba(255,255,255,.55)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    sx.fillStyle = grad; sx.fillRect(0, 0, 64, 64);
    const moteTex = new THREE.CanvasTexture(sc);
    const motes = new THREE.Points(mgeo, new THREE.PointsMaterial({ size: .14, map: moteTex, vertexColors: true, transparent: true, opacity: .7, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
    scene.add(motes);
    /* v2: the hero keeps ONLY the spinning brand emblem. The arrow lane, chevrons, coins and motes stay built
       (so the code path is unchanged) but are never drawn. */
    lane.visible = false; motes.visible = false;

    /* ---- layout: everything is placed from the photo's LAYOUT box, so a tilt in progress never moves it ---- */
    const slabAt = new V3(), tmp = new V3(), tmp2 = new V3();
    let W = 1, H = 1, S = 1, hw = .1, pr = lite ? 1 : 2, ready = false, band = 0;
    function figBox(cw, ch) {
      const cs = win.getComputedStyle(canvas);
      const cl = parseFloat(cs.left) || 0, ct = parseFloat(cs.top) || 0;
      if (fig.offsetParent === vis) return { l: fig.offsetLeft - cl, t: fig.offsetTop - ct, w: fig.offsetWidth, h: fig.offsetHeight };
      const a = fig.getBoundingClientRect(), b = canvas.getBoundingClientRect();
      return { l: a.left - b.left, t: a.top - b.top, w: a.width, h: a.height, fallback: cw + ch };
    }
    function size() {
      if (destroyed) return;
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (!cw || !ch) return;
      renderer.setPixelRatio(Math.min(win.devicePixelRatio || 1, pr));
      renderer.setSize(cw, ch, false);
      camera.aspect = cw / ch; camera.updateProjectionMatrix();
      H = 2 * camera.position.z * Math.tan(camera.fov * Math.PI / 360);
      const u = H / ch;                                           // world units per CSS pixel at z = 0
      W = cw * u;
      const F = figBox(cw, ch);
      const mb = Math.max(18, ch - (F.t + F.h)), mr = Math.max(18, cw - (F.l + F.w));
      const Spx = clamp(F.w * .26, 76, 190);
      S = Spx * u;
      const P = (x, y, z) => new V3((x - cw / 2) * u, (ch / 2 - y) * u, z * S);
      /* the slab sits ON the signature corner, centre half outside the frame */
      const cr = canvas.getBoundingClientRect();
      const rightMax = Math.min(cw, win.innerWidth - cr.left);   // never draw past the viewport: no horizontal scroll, no clipped slab
      slabAt.copy(P(Math.min(F.l + F.w - .02 * F.w, rightMax - .6 * Spx), Math.max(F.t + .02 * F.w, .6 * Spx), 0));
      /* the lane runs along the OUTSIDE of the bottom and right edges, ending under the slab. Every control point is
         below the photo's bottom edge or in the right-hand band, so no opaque 3D pixel can fall on the faces. */
      const widthPx = clamp(Math.min(mb / .7, mr / .7), 14, .34 * Spx);
      const ow = widthPx, rx = Math.min(F.l + F.w + .22 * ow, rightMax - .5 * ow - 2);                                         // the lane overlaps the photo edge by .3 of its width at most
      const pts = [
        P(F.l + .30 * F.w, F.t + F.h + .20 * ow, .5),
        P(F.l + .58 * F.w, F.t + F.h + .22 * ow, .38),
        P(F.l + .86 * F.w, F.t + F.h + .22 * ow, .22),
        P(rx, F.t + F.h - .02 * F.h + .1 * ow, .06),
        P(rx, F.t + .62 * F.h, 0),
        P(rx - .02 * ow, F.t + .30 * F.h, -.04),
        P(Math.min(F.l + F.w - .02 * F.w, rightMax - .6 * Spx), Math.max(F.t + .02 * F.w, .6 * Spx), -.1)
      ];
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', .5);
      hw = widthPx * u / 2;
      band = F.l + .60 * F.w;                                       // motes live to the right of this x (canvas px)
      moteBand.x0 = band; moteBand.cw = cw; moteBand.ch = ch; moteBand.u = u;
      const Zax = new V3(0, 0, 1), T = new V3(), w0 = new V3(), n0 = new V3(), w = new V3(), n = new V3(), p = new V3();
      for (let i = 0; i <= NS; i++) {
        const t = i / NS;
        curve.getPointAt(t, p); curve.getTangentAt(t, T);
        w0.crossVectors(Zax, T).normalize();
        n0.crossVectors(T, w0);
        const th = .45 * Math.sin(t * Math.PI * 2.2 + 1);
        w.copy(w0).multiplyScalar(Math.cos(th)).addScaledVector(n0, Math.sin(th)).normalize();
        n.crossVectors(T, w).normalize();
        p.toArray(sPos, i * 3); T.toArray(sT, i * 3); w.toArray(sW, i * 3); n.toArray(sN, i * 3);
      }
      /* ribbon strip + edge tubes, rebuilt on layout change */
      const vcount = (NSEG + 1) * 2, vtx = new Float32Array(vcount * 3), idx = [];
      const smp = new V3(), smw = new V3();
      const offL = [], offR = [];
      for (let i = 0; i <= NSEG; i++) {
        const t = i / NSEG;
        sample(sPos, t, smp); sample(sW, t, smw);
        smp.clone().addScaledVector(smw, hw).toArray(vtx, i * 6);
        smp.clone().addScaledVector(smw, -hw).toArray(vtx, i * 6 + 3);
        offL.push(smp.clone().addScaledVector(smw, hw)); offR.push(smp.clone().addScaledVector(smw, -hw));
        if (i < NSEG) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      if (ribbonGeo) ribbonGeo.dispose();
      ribbonGeo = new THREE.BufferGeometry();
      ribbonGeo.setAttribute('position', new THREE.BufferAttribute(vtx, 3));
      ribbonGeo.setIndex(idx);
      ribbonGeo.computeVertexNormals();
      if (!ribbon) { ribbon = new THREE.Mesh(ribbonGeo, ribbonMat); ribbon.frustumCulled = false; lane.add(ribbon); } else ribbon.geometry = ribbonGeo;
      const er = Math.max(hw * .06, .004 * S + .004);
      edgeSegs = lite ? 60 : 120;
      if (edgeGeoL) edgeGeoL.dispose(); if (edgeGeoR) edgeGeoR.dispose();
      edgeGeoL = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(offL), edgeSegs, er, EDGE_RADIAL, false);
      edgeGeoR = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(offR), edgeSegs, er, EDGE_RADIAL, false);
      if (!edgeL) { edgeL = new THREE.Mesh(edgeGeoL, edgeMat); edgeR = new THREE.Mesh(edgeGeoR, edgeMat); edgeL.frustumCulled = edgeR.frustumCulled = false; lane.add(edgeL, edgeR); } else { edgeL.geometry = edgeGeoL; edgeR.geometry = edgeGeoR; }
      tmp.set(0, 0, 0); tmp2.set(0, 0, 0);
      ready = true; dirty = true; kick();
    }
    const moteBand = { x0: 0, cw: 1, ch: 1, u: 1 };
    function sample(arr, t, out) {
      const f = clamp(t, 0, 1) * NS, i = Math.min(NS - 1, Math.floor(f)), k = f - i, a = i * 3, b = a + 3;
      return out.set(arr[a] + (arr[b] - arr[a]) * k, arr[a + 1] + (arr[b + 1] - arr[a + 1]) * k, arr[a + 2] + (arr[b + 2] - arr[a + 2]) * k);
    }
    const ro = new win.ResizeObserver(size);
    ro.observe(vis);
    cleanups.push(() => ro.disconnect());

    /* ---- pose, one frame ---- */
    let inView = false, time = 0, px = 0, py = 0, ptx = 0, pty = 0, slow = 0, shown = false, dirty = true, frozen = false;
    const q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), sc3 = new V3(), basisX = new V3(), basisY = new V3(), basisZ = new V3(), pos = new V3(), nn = new V3();
    onView(vis, v => { inView = v; dirty = true; });
    const scopeEl = $('#hero') || vis;
    on(scopeEl, 'pointermove', e => {
      if (e.pointerType === 'touch' || !fine.matches) return;
      const r = vis.getBoundingClientRect();
      ptx = clamp((e.clientX - r.left) / r.width * 2 - 1, -1.5, 1.5);
      pty = clamp((e.clientY - r.top) / r.height * 2 - 1, -1.5, 1.5);
      kick();
    }, { passive: true });
    on(scopeEl, 'pointerleave', () => { ptx = pty = 0; });

    function pose(settled, dt) {
      const kk = settled ? 1 : clamp((time - .15) / 1.6, 0, 1), ke = easeOut(kk), kb = backOut(kk);
      const kp = 1 - Math.exp(-dt * 5);
      px += (ptx - px) * kp; py += (pty - py) * kp;
      const t = settled ? 2.2 : time, sy = clamp(scrollY / Math.max(1, win.innerHeight), 0, 2);
      /* slab: settle with backOut, then float +-.35 rad, bob .05 S, parallax +-.25 rad, rises .5 S over two screens */
      slabG.rotation.set(py * .12 + Math.sin(t * .6) * .05, Math.sin(t * .8) * .35 + px * .25 + (1 - ke) * 5.5, 0);
      slabG.position.set(slabAt.x, slabAt.y + Math.sin(t * 1.1) * .05 * S + sy * .25 * S - (1 - ke) * .8 * S, slabAt.z);
      slabG.scale.setScalar(S * (.3 + .7 * kb));
      shadow.position.set(slabAt.x + .07 * S, slabAt.y - .1 * S + sy * .25 * S - (1 - ke) * .8 * S, -.25 * S);
      shadow.scale.setScalar(S * 1.7 * (.3 + .7 * ke));
      /* lane draws in */
      const vis1 = Math.floor(ke * NSEG) * 6;
      if (ribbonGeo && ribbonGeo.index) ribbonGeo.setDrawRange(0, Math.min(vis1, ribbonGeo.index.count));
      const eIdx = Math.floor(ke * edgeSegs) * EDGE_RADIAL * 6;
      if (edgeGeoL && edgeGeoL.index) { edgeGeoL.setDrawRange(0, Math.min(eIdx, edgeGeoL.index.count)); edgeGeoR.setDrawRange(0, Math.min(eIdx, edgeGeoR.index.count)); }
      /* chevrons travel forward at .07 curve-units per second, fading in at the start and out near the slab */
      const cw0 = hw * 1.1;
      for (let i = 0; i < CH_N; i++) {
        const u = ((i / CH_N) + t * .07) % 1;
        const fade = clamp(u / .12, 0, 1) * clamp((.88 - u) / .12, 0, 1) * ke;
        sample(sPos, u, pos); sample(sT, u, basisX); sample(sW, u, basisY); sample(sN, u, basisZ);
        pos.addScaledVector(basisZ, .02 * S + .004);
        m4.makeBasis(basisX, basisY, basisZ);
        m4.setPosition(pos);
        const sz = cw0 * fade + 1e-5;
        sc3.set(sz * .55, sz, sz * .3);
        m4.scale(sc3);
        chevrons.setMatrixAt(i, m4);
      }
      chevrons.instanceMatrix.needsUpdate = true;
      /* coins hover along the lane */
      for (let i = 0; i < coins.length; i++) {
        const c = coins[i], u = clamp(c.g.userData.u + Math.sin(t * .3 + c.g.userData.ph) * .008, .02, .94);
        sample(sPos, u, pos); sample(sN, u, nn);
        c.g.position.copy(pos).addScaledVector(nn, .2 * S + Math.sin(t * 1.3 + c.g.userData.ph) * .03 * S);
        c.g.scale.setScalar(S * ke + 1e-5);
        c.m.rotation.set(Math.PI / 2, 0, 0);
        c.g.rotation.set(Math.sin(t * .5 + c.g.userData.ph) * .25, t * .9 + c.g.userData.ph, 0);
      }
      /* motes drift upward in the outer band */
      const x0 = (moteBand.x0 - moteBand.cw / 2) * moteBand.u, x1 = W / 2;
      for (let i = 0; i < MN; i++) {
        const m = seeds[i], y = (m.y + t * m.v) % 1;
        mpos[i * 3] = x0 + m.x * (x1 - x0) + Math.sin(t * .4 + m.w) * .06 + px * .06 * (m.z + 1.2);
        mpos[i * 3 + 1] = (y - .5) * H;
        mpos[i * 3 + 2] = m.z;
      }
      mgeo.attributes.position.needsUpdate = true;
      motes.material.opacity = .7 * ke;
    }
    sceneApi = { size };
    tickers.add(dt => {
      if (!ready || !inView) return false;
      const run = live();
      if (!run && !dirty && shown) return false;
      if (run) {
        time += dt;
        /* governor: sustained slow frames first drop the resolution, then freeze the scene */
        slow = dt > .03 ? slow + 1 : Math.max(0, slow - 2);
        if (slow > 90) { slow = 0; if (pr > 1) { pr = 1; size(); } else frozen = true; }
      }
      pose(!run || frozen || still(), dt);
      renderer.render(scene, camera);
      dirty = false;
      if (!shown) { shown = true; canvas.classList.add('is-on'); }
      return run && !frozen;
    });
    on(canvas, 'webglcontextlost', e => { e.preventDefault(); canvas.classList.remove('is-on'); ready = false; });
    const mo2 = new win.MutationObserver(() => { dirty = true; });
    mo2.observe(html, { attributes: true, attributeFilter: ['class'] });
    cleanups.push(() => mo2.disconnect());
    cleanups.push(() => {
      try {
        scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
        [shadow.material, slabMat, ribbonMat, edgeMat, chMat, coinMat, decalMat, motes.material].forEach(m => m && m.dispose());
        [emblemTex, moteTex, shadowTex, envRT && envRT.texture].forEach(t => t && t.dispose());
        renderer.dispose(); renderer.forceContextLoss();
      } catch { /* ignore */ }
    });
    size();
  }

  /* ---------- public API ---------- */
  const api = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      tickers.clear();
      if (raf) win.cancelAnimationFrame(raf);
      mo.disconnect(); seenIO.disconnect(); viewIO.disconnect();
      cleanups.splice(0).reverse().forEach(f => { try { f(); } catch { /* ignore */ } });
      added.splice(0).forEach(a => { try { if (typeof a === 'function') a(); else a.remove(); } catch { /* ignore */ } });
      $$('.ft-3d-rv, .ft-3d-in').forEach(el => el.classList.remove('ft-3d-rv', 'ft-3d-in'));
      html.classList.remove('ft-3d-on');
      if (current === api) current = null;
    },
    setReducedMotion(v) {
      RM = !!v;
      html.classList.toggle('ft-rm', RM);
      if (!RM) startScene();
      if (RM) { finishCounts(); springs.forEach(S => { S.tx = S.ty = 0; }); }
      kick();
    },
    refresh() { if (sceneApi) sceneApi.size(); scrollDirty = true; kick(); }
  };
  return api;
}

export default initX3;
