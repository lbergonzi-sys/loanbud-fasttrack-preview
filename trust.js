/* trust.js · LoanBud SBA FastTrack · trust and authority widgets
 *   1. Myth or fact: six two-sided cards. The reader makes a call, the card turns to the answer, a score keeps count.
 *   2. Specialist route: the reader picks three traits, then a file travels to one specialist, across a network of
 *      lender nodes and on to lender review. Purely illustrative: no eligibility check, no match, no lender count.
 * Respects the page's pause control (html.motion-paused), reduced motion and hidden tabs. */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function initTrust() {
  const doc = document, win = window, html = doc.documentElement;
  if (html.classList.contains('tr-on')) return;
  html.classList.add('tr-on');
  const $ = (s, r = doc) => r.querySelector(s);
  const $$ = (s, r = doc) => Array.from(r.querySelectorAll(s));
  const RM = win.matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => RM.matches || html.classList.contains('motion-paused');
  const track = (event, data) => { try { (win.dataLayer = win.dataLayer || []).push({ event, ...data }); } catch { /* ignore */ } };

  /* ---------- 1. Myth or fact ---------- */
  (function quiz() {
    const cards = $$('#truth .tr-card');
    if (!cards.length) return;
    const score = $('#tr-score'), meter = $('#truth .tr-meter i'), result = $('#tr-result'), resultT = $('#tr-result-t');
    const state = new Map(), N = cards.length;
    const setFace = (card, flipped) => {
      const front = $('.tr-face--front', card), back = $('.tr-face--back', card);
      card.classList.toggle('is-flipped', flipped);
      front.inert = flipped; back.inert = !flipped;
      front.setAttribute('aria-hidden', String(flipped)); back.setAttribute('aria-hidden', String(!flipped));
    };
    const update = () => {
      const n = state.size, right = [...state.values()].filter(Boolean).length;
      score.textContent = `${n} of ${N} answered${n ? `, ${right} called right` : ''}`;
      meter.style.setProperty('--p', (n / N * 100).toFixed(1) + '%');
      if (n === N) {
        result.hidden = false;
        resultT.textContent = right === N ? (N === 6 ? 'Six for six. You already know how this works.' : 'You called them all. You already know how this works.')
          : `You called ${right} of ${N}. A specialist can walk you through the rest.`;
      }
    };
    cards.forEach((card, i) => {
      setFace(card, false);
      const answer = card.dataset.answer, you = $('.tr-you', card);
      $$('[data-guess]', card).forEach(b => b.addEventListener('click', () => {
        const right = b.dataset.guess === answer;
        const first = !state.has(i);
        if (first) state.set(i, right);
        you.textContent = `You said ${b.dataset.guess === 'myth' ? 'myth' : 'fact'}. ${right ? 'Right call.' : 'Not quite.'}`;
        you.classList.toggle('is-right', right);
        setFace(card, true);
        win.setTimeout(() => $('.tr-verdict', card).focus({ preventScroll: true }), still() ? 0 : 450);
        if (first) { update(); track('ft_myth_fact', { card: i + 1, right }); }
      }));
      $('.tr-again', card).addEventListener('click', () => {
        setFace(card, false);
        win.setTimeout(() => $('[data-guess]', card).focus({ preventScroll: true }), still() ? 0 : 450);
      });
    });
    update();
  })();

  /* ---------- 2. Specialist route ---------- */
  (function route() {
    const box = $('#tr-route');
    if (!box) return;
    const c = $('canvas', box), ctx = c && c.getContext ? c.getContext('2d') : null;
    if (!ctx) return;
    const steps = $$('.tr-steps li', box), go = $('.tr-go', box), viz = $('.tr-route__viz', box) || c;
    /* Model v2 calm: the cloud turns slowly, only while its drawing is on screen and only while it holds the floor
       (window.__ftCalm, set by x3d-plus.js: one decorative motion on screen at a time). A path the reader asks for
       always plays. Everything rests under reduced motion, the pause control, an open dialog and a hidden tab. */
    const SPIN = .06;                                   // radians per second: about one turn in 105 s
    const locked = () => html.classList.contains('is-locked') && !box.closest('dialog[open]');
    const floor = () => { const k = win.__ftCalm; return !k || k.owns('route'); };
    const pick = { age: '2', use: 'wc', amt: '200' };

    /* radio groups with roving focus */
    $$('.tr-opts', box).forEach(group => {
      const opts = $$('.tr-opt', group);
      const select = (o, focus) => {
        opts.forEach(x => { const on = x === o; x.setAttribute('aria-checked', String(on)); x.tabIndex = on ? 0 : -1; });
        pick[o.dataset.k] = o.dataset.v;
        if (focus) o.focus();
      };
      opts.forEach(o => {
        o.tabIndex = o.getAttribute('aria-checked') === 'true' ? 0 : -1;
        o.addEventListener('click', () => select(o));
        o.addEventListener('keydown', e => {
          const i = opts.indexOf(o), k = e.key;
          const to = k === 'ArrowRight' || k === 'ArrowDown' ? opts[(i + 1) % opts.length] : k === 'ArrowLeft' || k === 'ArrowUp' ? opts[(i - 1 + opts.length) % opts.length] : null;
          if (to) { e.preventDefault(); select(to, true); }
        });
      });
    });

    /* lender cloud: points on a slowly turning ellipsoid on the right */
    const N = 56, nodes = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i + .5) / N * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963;
      nodes.push({ p: [Math.cos(a) * r, y, Math.sin(a) * r], lit: 0, keep: false, scan: 0 });
    }
    let W = 0, H = 0, t = 0, spin = 0, run = null, raf = 0, last = 0, inView = false, capH = 15;
    const cap = $('.tr-route__cap', box);
    const size = () => {
      const r = c.getBoundingClientRect(), d = Math.min(2, win.devicePixelRatio || 1);
      W = r.width; H = r.height; capH = cap ? cap.offsetHeight || 15 : 15; c.width = Math.max(2, Math.round(W * d)); c.height = Math.max(2, Math.round(H * d));
      ctx.setTransform(d, 0, 0, d, 0, 0); draw(); kick();
    };
    const geo = () => {
      const narrow = W < 520;
      return {
        you: [W * (narrow ? .1 : .08), H * .46],
        spec: [W * (narrow ? .3 : .27), H * .46],
        // the radius also leaves room under the cloud for its own label and the caption (one or two lines), at any canvas height
        cloud: [W * .62, H * .44], R: Math.max(40, Math.min(W * .23, H * .38, H * .56 - 49 - capH)),
        rev: [W * (narrow ? .92 : .93), H * .46]
      };
    };
    const proj = (p, G, rot) => {
      const x = p[0] * Math.cos(rot) + p[2] * Math.sin(rot), z = -p[0] * Math.sin(rot) + p[2] * Math.cos(rot);
      const y = p[1] * Math.cos(.35) - z * Math.sin(.35), zz = p[1] * Math.sin(.35) + z * Math.cos(.35), k = 1 / (1 - zz * .18);
      return [G.cloud[0] + x * G.R * .78 * k, G.cloud[1] - y * G.R * k, zz];
    };
    const label = (txt, x, y, col) => {
      ctx.font = '600 12px Outfit, "Avenir Next", sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = col;
      const w = ctx.measureText(txt).width;                 // keep every label inside the drawing on narrow screens
      ctx.fillText(txt, clamp(x, w / 2 + 4, W - w / 2 - 4), y);
    };
    const hub = (x, y, r, fill, ring) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fillStyle = fill; ctx.fill();
      if (ring) { ctx.beginPath(); ctx.arc(x, y, r + ring, 0, 6.283); ctx.strokeStyle = 'rgba(137,205,173,.35)'; ctx.lineWidth = 1.5; ctx.stroke(); }
    };
    const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

    function draw() {
      if (!W) return;
      const G = geo(), rot = spin;
      ctx.clearRect(0, 0, W, H);
      const ph = run ? (t - run.t0) : 99;               // phase clock of the current run
      const k1 = clamp(ph / 1.1, 0, 1), k2 = clamp((ph - 1.1) / .5, 0, 1), k3 = clamp((ph - 1.6) / 1.6, 0, 1), k4 = clamp((ph - 3.2) / .5, 0, 1), k5 = clamp((ph - 3.7) / 1, 0, 1);
      const done = !run || ph > 4.7;
      // guide line
      ctx.setLineDash([3, 6]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.16)';
      ctx.beginPath(); ctx.moveTo(G.you[0], G.you[1]); ctx.lineTo(G.spec[0], G.spec[1]); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(G.cloud[0] + G.R * .8, G.cloud[1]); ctx.lineTo(G.rev[0], G.rev[1]); ctx.stroke();
      ctx.setLineDash([]);
      // lender cloud
      const P = nodes.map((n, i) => ({ n, i, q: proj(n.p, G, rot) })).sort((a, b) => a.q[2] - b.q[2]);
      const scanAng = k3 * 6.283 * 1.2;
      P.forEach(({ n, q }) => {
        const d = (q[2] + 1) / 2;
        let lit = 0;
        if (run) {
          if (k3 > 0 && k3 < 1) lit = Math.max(0, 1 - Math.abs(((Math.atan2(q[1] - G.cloud[1], q[0] - G.cloud[0]) + 6.283) % 6.283) - (scanAng % 6.283)) / .5);
          if (n.keep) lit = Math.max(lit, clamp((ph - 2.6) / .6, 0, 1));
        }
        const keepOn = n.keep && run && ph > 2.6;
        ctx.fillStyle = keepOn ? `rgba(237,183,75,${(.55 + .45 * d).toFixed(3)})` : `rgba(137,205,173,${(.14 + .46 * d + .3 * lit).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(q[0], q[1], 1.3 + 2.2 * d + (keepOn ? 1.6 : lit * 1.5), 0, 6.283); ctx.fill();
        if (keepOn) { ctx.beginPath(); ctx.arc(q[0], q[1], 6 + 2 * d, 0, 6.283); ctx.strokeStyle = 'rgba(237,183,75,.4)'; ctx.lineWidth = 1; ctx.stroke(); }
      });
      // specialist to cloud: scanning beams, then the kept nodes
      if (run && k3 > 0) {
        P.forEach(({ n, q }) => {
          const show = n.keep ? clamp((ph - 2.6) / .6, 0, 1) * (1 - k5 * .4) : (k3 < 1 ? Math.max(0, 1 - Math.abs(((Math.atan2(q[1] - G.cloud[1], q[0] - G.cloud[0]) + 6.283) % 6.283) - (scanAng % 6.283)) / .35) * .5 : 0);
          if (show <= .02) return;
          ctx.strokeStyle = n.keep ? `rgba(237,183,75,${(.55 * show).toFixed(3)})` : `rgba(137,205,173,${(.4 * show).toFixed(3)})`;
          ctx.lineWidth = n.keep ? 1.4 : 1;
          ctx.beginPath(); ctx.moveTo(G.spec[0], G.spec[1]);
          ctx.quadraticCurveTo((G.spec[0] + q[0]) / 2, Math.min(G.spec[1], q[1]) - 30, q[0], q[1]); ctx.stroke();
        });
      }
      // kept nodes to review
      if (run && k4 > 0) {
        P.filter(({ n }) => n.keep).forEach(({ q }) => {
          ctx.strokeStyle = `rgba(237,183,75,${(.6 * k4).toFixed(3)})`; ctx.lineWidth = 1.2;
          const e = lerp(q, G.rev, k5 || .001);
          ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
        });
      }
      // hubs
      hub(G.you[0], G.you[1], 14, 'rgba(255,255,255,.92)', 0);
      label('You', G.you[0], G.you[1] + 34, 'rgba(255,255,255,.85)');
      const pulse = run && k2 > 0 && k2 < 1 ? 10 * Math.sin(k2 * Math.PI) : 0;
      hub(G.spec[0], G.spec[1], 20, '#00A35B', 6 + pulse);
      label('Your specialist', G.spec[0], G.spec[1] + 44, 'rgba(255,255,255,.9)');
      label('Over 50 lenders', G.cloud[0], G.cloud[1] + G.R + 30, 'rgba(255,255,255,.85)');
      hub(G.rev[0], G.rev[1], 15, done && run ? '#EDB74B' : 'rgba(255,255,255,.25)', run && k5 >= 1 ? 6 : 0);
      if (W < 520) {                                    // narrow canvas: two short lines, clear of the cloud
        label('Lender', G.rev[0], G.rev[1] + 36, 'rgba(255,255,255,.85)');
        label('review', G.rev[0], G.rev[1] + 50, 'rgba(255,255,255,.85)');
      } else label('Lender review', G.rev[0], G.rev[1] + 36, 'rgba(255,255,255,.85)');
      // the file token
      if (run && k1 < 1) {
        const p = lerp(G.you, G.spec, ease(k1));
        ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,163,91,.9)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(p[0] - 9, p[1] - 12, 18, 24, 3) : ctx.rect(p[0] - 9, p[1] - 12, 18, 24); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(0,163,91,.8)'; [-5, 0, 5].forEach(dy => ctx.fillRect(p[0] - 5, p[1] + dy - 1, 10, 1.6));
      }
      // step list
      const on = !run ? 0 : ph < 1.1 ? 1 : ph < 2.6 ? 2 : ph < 3.7 ? 3 : 4;
      steps.forEach((li, i) => li.classList.toggle('is-on', i < on));
    }

    function frame(now) {
      raf = 0;
      const dt = last && now - last < 1000 ? Math.min(.25, (now - last) / 1000) : 1 / 60; last = now;
      if (run && still() && t - run.t0 < 4.8) run.t0 = t - 5;      // paused or reduced motion in the middle of a path: show it finished
      const active = !!run && t - run.t0 < 4.8;                    // a path the reader asked for is playing
      const moving = !still() && !doc.hidden && !locked() && (active || (inView && floor()));
      if (moving) { t += dt; spin += dt * SPIN; }
      draw();
      if (go && run && t - run.t0 >= 4.8) go.disabled = false;
      if (moving) kick();
    }
    function kick() { if (!raf) raf = win.requestAnimationFrame(frame); }

    function start() {
      // a stable, deterministic subset for each set of answers (an illustration, not a result)
      let seed = [...(pick.age + pick.use + pick.amt)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
      const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
      nodes.forEach(n => { n.keep = false; });
      const want = 6 + Math.floor(rnd() * 3);
      while (nodes.filter(n => n.keep).length < want) nodes[Math.floor(rnd() * N)].keep = true;
      run = { t0: t };
      if (still()) run.t0 = t - 5;                    // reduced motion or paused: show the finished path at once
      if (go) { go.disabled = !still(); go.textContent = 'Show it again'; }
      const k = win.__ftCalm;
      if (k && !still()) k.hold('route', 5200);       // the path the reader asked for takes the floor while it plays
      const vr = viz.getBoundingClientRect();
      if (vr.top < 0 || vr.bottom > win.innerHeight) viz.scrollIntoView({ block: 'center', behavior: still() ? 'auto' : 'smooth' });   // phones: the drawing sits below the controls
      kick(); draw();
      track('ft_route_explainer', { age: pick.age, use: pick.use, amount: pick.amt });
    }
    if (go) go.addEventListener('click', start);
    new win.ResizeObserver(size).observe(c);
    new win.IntersectionObserver(es => { inView = es[es.length - 1].isIntersecting; kick(); }).observe(viz);   // a batch can carry old entries: the last one is the current state
    new win.MutationObserver(() => { kick(); draw(); }).observe(html, { attributes: true, attributeFilter: ['class'] });
    doc.addEventListener('visibilitychange', kick);
    doc.addEventListener('ft:calm', kick);
    size();
  })();
}

export default initTrust;
