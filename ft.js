/* ft.js - FastTrack widgets (ES module, zero dependencies).
   Enhances server-rendered markup. See spec.md section 3 / 8.3.
   Widgets: range, pay, flip, timeline, compare, docs, next, carousel.
   Pure helpers are exported for tests and have no DOM access at import time. */

/* ---------- pure math and parsing (no DOM) ---------- */
export const RANGE_MIN = 100000;
export const RANGE_MAX = 350000;
export const SLIDER_MAX = 400000;
export const TERMS = [3, 10];   // SBA FastTrack is a fixed 10-year term; 3 years is the comparison only

export function clamp(n, lo, hi) {
  n = Number(n);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

/* Monthly payment from amortization. rate null/NaN -> null (no output). */
export function amortize(amount, years, ratePct) {
  const A = Number(amount), y = Number(years);
  if (!Number.isFinite(A) || !Number.isFinite(y) || A <= 0 || y <= 0) return null;
  if (ratePct === null || ratePct === '' || ratePct === undefined || !Number.isFinite(Number(ratePct))) return null;
  const r = Number(ratePct) / 12 / 100;
  const n = Math.round(y * 12);
  const P = r === 0 ? A / n : (A * r) / (1 - Math.pow(1 + r, -n));
  const monthly = Math.round(P);
  const totalInterest = Math.round(P * n - A);
  return { monthly, totalInterest, months: n, exact: P };
}

/* Year-by-year schedule using the unrounded payment. */
export function schedule(amount, years, ratePct) {
  const a = amortize(amount, years, ratePct);
  if (!a) return [];
  const r = Number(ratePct) / 12 / 100;
  let bal = Number(amount);
  const rows = [];
  for (let y = 1; y <= Math.ceil(a.months / 12); y++) {
    let prin = 0, int = 0, paid = 0;
    for (let m = 0; m < 12 && (y - 1) * 12 + m < a.months; m++) {
      const i = bal * r;
      const p = Math.min(bal, a.exact - i);
      bal = Math.max(0, bal - p);
      int += i; prin += p; paid += i + p;
    }
    if (y * 12 >= a.months) bal = 0;
    const payments = Math.round(paid), principal = Math.round(prin);
    rows.push({ year: y, payments, principal, interest: payments - principal, balance: Math.round(bal) });
  }
  return rows;
}

/* Parse what the owner typed. Returns {state, amount}. */
export function classifyRange(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (s === '') return { state: 'empty', amount: null };
  const digits = s.replace(/\D/g, '').slice(0, 9);
  if (digits === '') return { state: 'invalid', amount: null };
  const amount = Number(digits);
  if (amount < RANGE_MIN) return { state: 'below', amount };
  if (amount > RANGE_MAX) return { state: 'above', amount };
  return { state: 'in', amount };
}

export const RANGE_MSG = {
  in: "That's inside the program range. Lender review decides the final amount, and it may be lower than the maximum.",
  below: "That's below this program's range. A specialist can tell you whether another path fits.",
  above: "That's above this program's range. A specialist can talk through what else may fit.",
  empty: 'Enter a dollar amount.',
  invalid: 'Enter a dollar amount.'
};

export const fmtUSD = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const yrs = (n) => n + (n === 1 ? ' year' : ' years');

/* ---------- DOM helpers ---------- */
const HTML = () => document.documentElement;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const on = (disposers, el, type, fn, opts) => {
  if (!el) return;
  el.addEventListener(type, fn, opts);
  disposers.push(() => el.removeEventListener(type, fn, opts));
};
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* blocked */ } }
};
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/* Roving-tabindex radiogroup helper (role=radio buttons). */
function radioGroup(disposers, group, items, onSelect) {
  const select = (item, focus) => {
    items.forEach((b) => {
      const sel = b === item;
      b.setAttribute('aria-checked', sel ? 'true' : 'false');
      b.tabIndex = sel ? 0 : -1;
    });
    if (focus) item.focus();
    onSelect(item);
  };
  items.forEach((b) => {
    b.setAttribute('role', 'radio');
    on(disposers, b, 'click', () => select(b, false));
    on(disposers, b, 'keydown', (e) => {
      const i = items.indexOf(b);
      let n = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % items.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + items.length) % items.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = items.length - 1;
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); select(b, false); return; }
      if (n < 0) return;
      e.preventDefault();
      select(items[n], true);
    });
  });
  if (group && !group.getAttribute('role')) group.setAttribute('role', 'radiogroup');
  const checked = items.find((b) => b.getAttribute('aria-checked') === 'true');
  items.forEach((b) => { b.tabIndex = (checked ? b === checked : b === items[0]) ? 0 : -1; });
  return select;
}

/* ---------- tiny layered CSS for nodes B generates (zero specificity, A overrides) ---------- */
function injectCss() {
  if (document.getElementById('ft-js-css')) return;
  const st = document.createElement('style');
  st.id = 'ft-js-css';
  st.textContent =
    '@layer widgets{' +
    ':where(.ft-dots){display:flex;justify-content:center;gap:0;margin-top:12px}' +
    ':where(.ft-dot){position:relative;width:44px;height:44px;border:0;background:none;padding:0;cursor:pointer}' +
    ':where(.ft-dot)::after{content:"";position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#89CDAD;transition:transform 150ms,background-color 150ms}' +
    ':where(.ft-dot[aria-current="true"])::after{background:#00A35B;transform:scale(1.4)}' +
    ':where(.ft-cmpview){display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}' +
    ':where(.ft-cmpview__b){min-height:44px;padding:8px 16px;border:2px solid #053F4F;border-radius:10px;background:#fff;color:#0B0C3D;font:inherit;font-weight:600;cursor:pointer}' +
    ':where(.ft-cmpview__b[aria-checked="true"]){background:#0B0C3D;color:#fff}' +
    ':where(.ft-pay-msg){margin:4px 0 0;font-size:.875rem}' +
    ':where(.ft-coin){display:block}' +
    '}';
  document.head.appendChild(st);
}

/* ---------- main ---------- */
const instances = new WeakMap();

export function initWidgets(root = document, opts = {}) {
  const { reducedMotion = false, onEstimate = () => {}, onEvent = () => {} } = opts;
  const prev = instances.get(root);
  if (prev) prev.destroy();

  const disposers = [];
  const state = {};
  let rm = !!reducedMotion;
  let destroyed = false;
  const mods = {};
  const html = HTML();
  const paused = () => rm || html.classList.contains('motion-paused');
  const emit = (name, detail) => { try { onEvent(name, detail); } catch (e) { /* host error must not break widgets */ } };
  const docEvent = (type, detail) => { try { document.dispatchEvent(new CustomEvent(type, { detail })); } catch (e) { /* noop */ } };

  injectCss();
  html.classList.toggle('ft-rm', rm);

  /* single shared rAF loop (timeline autoplay only) */
  const tasks = new Set();
  let raf = 0;
  const frame = (t) => {
    raf = 0;
    tasks.forEach((fn) => { if (fn(t) === false) tasks.delete(fn); });
    if (tasks.size && !destroyed) raf = requestAnimationFrame(frame);
  };
  const addTask = (fn) => { tasks.add(fn); if (!raf) raf = requestAnimationFrame(frame); };
  const delTask = (fn) => { tasks.delete(fn); if (!tasks.size && raf) { cancelAnimationFrame(raf); raf = 0; } };

  const rootsOf = (name) => $$('[data-ft-widget="' + name + '"]', root);

  /* ===== W1 range finder ===== */
  mods.range = (el) => {
    const field = $('#ft-range-amount', el), slider = $('#ft-range-slider', el), msg = $('#ft-range-msg', el);
    const lane = $('#ft-range-lane', el), bar = $('#ft-range-bar', root);
    if (!field) return null;
    const st = (state.range = { amount: null, state: 'empty' });
    const apply = (amount, stName, user) => {
      st.amount = amount; st.state = stName;
      el.dataset.state = stName;
      const p = amount ? clamp(amount / SLIDER_MAX, 0, 1) : 0;
      el.style.setProperty('--ft-p', String(p));
      if (lane) lane.style.setProperty('--ft-p', String(p));
      if (bar) bar.style.setProperty('--ft-p', String(p));
      if (slider) { slider.value = String(amount ? Math.min(amount, SLIDER_MAX) : 0); slider.setAttribute('aria-valuetext', amount ? '$' + amount.toLocaleString('en-US') : 'No amount entered'); }
      if (msg) msg.textContent = RANGE_MSG[stName];
      $$('[data-ft-chip]', el).forEach((c) => c.setAttribute('aria-pressed', String(amount === Number(c.dataset.ftChip))));
      if (user) emit('range', { amount, state: stName });
    };
    const fromField = (user) => {
      const raw = field.value;
      const c = classifyRange(raw);
      if (c.state === 'invalid') { apply(null, 'invalid', user); return; }
      if (c.state === 'empty') { apply(null, 'empty', user); return; }
      const pos = field.selectionStart == null ? raw.length : field.selectionStart;
      const before = raw.slice(0, pos).replace(/\D/g, '').length;
      const out = c.amount.toLocaleString('en-US');
      if (out !== raw) {
        field.value = out;
        let i = 0, seen = 0;
        if (before > 0) { for (; i < out.length; i++) { if (/\d/.test(out[i])) seen++; if (seen === before) { i++; break; } } }
        try { field.setSelectionRange(i, i); } catch (e) { /* not supported */ }
      }
      apply(c.amount, c.state, user);
    };
    on(disposers, field, 'input', () => fromField(true));
    on(disposers, slider, 'input', () => {
      const v = Math.round(Number(slider.value) / 5000) * 5000;
      field.value = v > 0 ? v.toLocaleString('en-US') : '';
      const c = classifyRange(field.value);
      apply(c.amount, c.state, true);
    });
    $$('[data-ft-chip]', el).forEach((chip) => on(disposers, chip, 'click', () => {
      const v = Number(chip.dataset.ftChip);
      field.value = v.toLocaleString('en-US');
      apply(v, classifyRange(String(v)).state, true);
    }));
    apply(null, 'empty', false);
    if (msg) msg.textContent = '';  /* nothing announced on load */
    return { reset() { field.value = ''; apply(null, 'empty', false); if (msg) msg.textContent = ''; } };
  };

  /* ===== W2 payment estimator ===== */
  mods.pay = (el) => {
    const slider = $('#ft-pay-amount', el), num = $('#ft-pay-amount-n', el), rateIn = $('#ft-pay-rate', el);
    const termBtns = $$('[data-ft-term]', el), cmpOn = $('#ft-pay-cmp-on', el), cmpSel = $('#ft-pay-cmp-term', el);
    const oMonthly = $('#ft-pay-monthly', el), oInt = $('#ft-pay-interest', el), oCmp = $('#ft-pay-cmp-line', el), oHonest = $('#ft-pay-honest', el);
    const coinsMain = $('#ft-coins-main', el), coinsCmp = $('#ft-coins-cmp', el);
    const capMain = $('#ft-cap-main', el), capCmp = $('#ft-cap-cmp', el), oAssume = $('#ft-pay-assume', el);
    if (!slider || !termBtns.length) return null;
    let msg = $('#ft-pay-msg', el);
    if (!msg) {
      msg = document.createElement('p');
      msg.id = 'ft-pay-msg'; msg.className = 'ft-pay-msg'; msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
      (num ? (num.closest('.ft-money') || num) : slider).insertAdjacentElement('afterend', msg);
    }
    const parseRate = (v) => (String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : clamp(v, 0, 30));
    const initTerm = Number((termBtns.find((b) => b.getAttribute('aria-checked') === 'true') || termBtns[termBtns.length - 1]).dataset.ftTerm);
    const defaults = {
      amount: clamp(slider.defaultValue || slider.value || 200000, RANGE_MIN, RANGE_MAX),
      years: initTerm,
      rate: rateIn ? rateIn.defaultValue : '10.0',
      cmpOn: cmpOn ? cmpOn.defaultChecked : true,
      cmpYears: 3
    };
    const st = (state.pay = { amount: defaults.amount, years: defaults.years, rate: parseRate(defaults.rate), cmpOn: defaults.cmpOn, cmpYears: defaults.cmpYears });
    let last = 0, timer = 0, userDriven = false;

    const buildCmpOptions = () => {
      if (!cmpSel) { st.cmpYears = TERMS.filter((t) => t < st.years).pop() || null; return; }
      const shorter = TERMS.filter((t) => t < st.years);
      const keep = shorter.includes(st.cmpYears) ? st.cmpYears : (shorter.includes(3) ? 3 : shorter[shorter.length - 1] || null);
      cmpSel.textContent = '';
      shorter.forEach((t) => {
        const o = document.createElement('option');
        o.value = String(t); o.textContent = yrs(t);
        cmpSel.appendChild(o);
      });
      st.cmpYears = keep;
      if (keep) cmpSel.value = String(keep);
      const disabled = !shorter.length;
      cmpSel.disabled = disabled || !st.cmpOn;
      cmpSel.setAttribute('aria-disabled', String(disabled));
      if (cmpOn) { cmpOn.disabled = disabled; cmpOn.setAttribute('aria-disabled', String(disabled)); }
    };

    const setCoins = (box, n) => {
      if (!box) return;
      const have = box.children.length;
      for (let i = have; i < n; i++) {
        const c = document.createElement('i');
        c.className = 'ft-coin'; c.style.setProperty('--i', String(i));
        box.appendChild(c);
      }
      for (let i = have; i > n; i--) box.removeChild(box.lastChild);
    };

    const render = () => {
      last = Date.now(); timer = 0;
      const main = amortize(st.amount, st.years, st.rate);
      const cmp = st.cmpOn && st.cmpYears ? amortize(st.amount, st.cmpYears, st.rate) : null;
      el.dataset.state = st.rate === null ? 'norate' : 'ok';
      el.style.setProperty('--ft-p', String(clamp((st.amount - RANGE_MIN) / (RANGE_MAX - RANGE_MIN), 0, 1)));
      if (!main) {
        if (oMonthly) oMonthly.textContent = 'Estimated monthly payment: n/a';
        if (oInt) oInt.textContent = 'Total interest over the term: n/a';
        if (oCmp) oCmp.textContent = '';
        if (oHonest) oHonest.hidden = true;
        if (msg && st.rate === null) msg.textContent = 'Enter an assumed rate';
        setCoins(coinsMain, 0); setCoins(coinsCmp, 0);
        return;
      }
      if (msg && msg.textContent === 'Enter an assumed rate') msg.textContent = '';
      if (oAssume) oAssume.textContent = (Math.abs(st.rate - parseRate(defaults.rate)) < 1e-9 ? 'At an estimated ' + Number(st.rate).toFixed(1) + '% rate (WSJ Prime plus 3%, not a LoanBud rate).' : 'At an assumed ' + st.rate + '% rate (your input, not a LoanBud rate).');
      if (capMain) capMain.textContent = yrs(st.years) + ', monthly';
      if (capCmp) capCmp.textContent = cmp ? yrs(st.cmpYears) + ', monthly' : '';
      if (oMonthly) oMonthly.textContent = 'Estimated monthly payment: ' + fmtUSD(main.monthly);
      if (oInt) oInt.textContent = 'Total interest over the term: ' + fmtUSD(main.totalInterest);
      if (oCmp) {
        oCmp.hidden = !cmp;
        oCmp.textContent = cmp ? 'Same amount and rate over ' + yrs(st.cmpYears) + ': ' + fmtUSD(cmp.monthly) + ' a month, ' + fmtUSD(cmp.totalInterest) + ' in total interest.' : '';
      }
      if (oHonest) oHonest.hidden = !(cmp && st.cmpYears < st.years);
      if (coinsCmp) coinsCmp.hidden = !cmp;
      let nMain, nCmp = 0;
      if (cmp) {
        const mx = Math.max(main.monthly, cmp.monthly) || 1;
        nMain = clamp(Math.round(20 * main.monthly / mx), 1, 20);
        nCmp = clamp(Math.round(20 * cmp.monthly / mx), 1, 20);
      } else {
        nMain = clamp(Math.round(20 * main.monthly / (st.amount / 12)), 1, 20);
      }
      setCoins(coinsMain, nMain); setCoins(coinsCmp, cmp ? nCmp : 0);
      if (userDriven) {
        const d = {
          amount: st.amount, years: st.years, ratePct: st.rate, monthly: main.monthly, totalInterest: main.totalInterest,
          compareYears: cmp ? st.cmpYears : null, compareMonthly: cmp ? cmp.monthly : null, compareInterest: cmp ? cmp.totalInterest : null
        };
        try { onEstimate(d); } catch (e) { /* noop */ }
        emit('estimate', d); docEvent('ft:estimate', d);
      }
    };
    const throttled = () => {
      const wait = 400 - (Date.now() - last);
      if (wait <= 0) { render(); return; }
      if (!timer) timer = setTimeout(render, wait);
    };
    const touch = () => { userDriven = true; throttled(); };

    const fmtN = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');   // the amount field reads 200,000 like every other amount on the page
    const syncAmountFields = (fromNum) => {
      slider.value = String(st.amount);
      if (num && !fromNum) num.value = fmtN(st.amount);
    };
    on(disposers, slider, 'input', () => { st.amount = clamp(slider.value, RANGE_MIN, RANGE_MAX); if (num) num.value = fmtN(st.amount); if (msg) msg.textContent = ''; touch(); });
    if (num) {
      on(disposers, num, 'input', () => {
        const v = Number(String(num.value).replace(/\D/g, ''));
        if (v >= RANGE_MIN && v <= RANGE_MAX) { st.amount = v; syncAmountFields(true); if (msg) msg.textContent = ''; touch(); }
      });
      on(disposers, num, 'blur', () => {
        const v = Number(String(num.value).replace(/\D/g, ''));
        const ok = v >= RANGE_MIN && v <= RANGE_MAX;
        if (!ok) { if (msg) msg.textContent = 'Enter an amount from $100,000 to $350,000.'; }
        st.amount = clamp(v || st.amount, RANGE_MIN, RANGE_MAX);
        syncAmountFields(false); touch();
      });
    }
    const group = termBtns[0].parentElement;
    const pick = radioGroup(disposers, group, termBtns, (b) => {
      st.years = Number(b.dataset.ftTerm);
      buildCmpOptions(); touch();
    });
    if (rateIn) {
      on(disposers, rateIn, 'input', () => { st.rate = parseRate(rateIn.value); touch(); });
      on(disposers, rateIn, 'blur', () => {
        if (String(rateIn.value).trim() !== '' && Number.isFinite(Number(rateIn.value))) rateIn.value = String(clamp(rateIn.value, 0, 30));
      });
    }
    if (cmpOn) on(disposers, cmpOn, 'change', () => { st.cmpOn = cmpOn.checked; if (cmpSel) cmpSel.disabled = !st.cmpOn || cmpSel.getAttribute('aria-disabled') === 'true'; touch(); });
    if (cmpSel) on(disposers, cmpSel, 'change', () => { st.cmpYears = Number(cmpSel.value); touch(); });

    const resetBtn = $('#ft-pay-reset', el);
    const reset = () => {
      st.amount = defaults.amount; st.years = defaults.years; st.rate = parseRate(defaults.rate); st.cmpOn = defaults.cmpOn; st.cmpYears = defaults.cmpYears;
      slider.value = String(st.amount); if (num) num.value = fmtN(st.amount);
      if (rateIn) rateIn.value = defaults.rate;
      if (cmpOn) cmpOn.checked = st.cmpOn;
      const b = termBtns.find((x) => Number(x.dataset.ftTerm) === st.years) || termBtns[termBtns.length - 1];
      pick(b, false);
      userDriven = false; render();
      if (msg) msg.textContent = 'Defaults restored.';
    };
    on(disposers, resetBtn, 'click', reset);

    /* init */
    const startBtn = termBtns.find((x) => Number(x.dataset.ftTerm) === st.years);
    termBtns.forEach((b) => { b.setAttribute('aria-checked', String(b === startBtn)); b.tabIndex = b === startBtn ? 0 : -1; });
    slider.value = String(st.amount); if (num) num.value = fmtN(st.amount);
    if (cmpOn) cmpOn.checked = st.cmpOn;
    buildCmpOptions();
    render();
    return { reset };
  };

  /* ===== W3 flip cards ===== */
  mods.flip = (el) => {
    const cards = $$('[data-ft-flip]', el);
    if (!cards.length) return null;
    const setFace = (card, flipped, moveFocus) => {
      const front = $('.ft-flip__face--front', card), back = $('.ft-flip__face--back', card);
      card.classList.toggle('is-flipped', flipped);
      [[front, flipped], [back, !flipped]].forEach(([f, hide]) => {
        if (!f) return;
        f.inert = hide;
        if (hide) f.setAttribute('aria-hidden', 'true'); else f.removeAttribute('aria-hidden');
      });
      $$('.ft-flip__btn', card).forEach((b) => {
        b.setAttribute('aria-pressed', String(flipped));
        b.textContent = flipped ? 'Back to the card' : 'See a hypothetical example';
      });
      if (moveFocus) {
        const shown = flipped ? back : front;
        const target = shown && ($('.ft-flip__btn', shown) || $(FOCUSABLE, shown) || shown);
        if (target) { if (target === shown && !shown.hasAttribute('tabindex')) shown.tabIndex = -1; target.focus({ preventScroll: true }); }
      }
    };
    cards.forEach((card, i) => {
      const id = card.dataset.ftFlip || (i === 0 ? 'wc' : 'refi');
      setFace(card, false, false);
      $$('.ft-flip__btn', card).forEach((b) => on(disposers, b, 'click', () => {
        const flipped = !card.classList.contains('is-flipped');
        setFace(card, flipped, true);
        emit('flip', { card: id === 'wc' || id === 'refi' ? id : (i === 0 ? 'wc' : 'refi'), flipped });
      }));
    });
    return { reset() { cards.forEach((c) => setFace(c, false, false)); } };
  };

  /* ===== W4 timeline lanes ===== */
  mods.timeline = (el) => {
    const lanes = $$('.ft-lane[data-days]', el), scrub = $('#ft-time-scrub', el), out = $('#ft-time-day', el), replay = $('#ft-time-replay', el);
    if (!lanes.length) return null;
    const MAX = 30, DUR = 3200;
    const st = (state.timeline = { day: 0 });
    let playing = null, played = false;
    const setDay = (d) => {
      const day = clamp(d, 0, MAX);
      st.day = Math.round(day);
      lanes.forEach((l) => {
        const days = Number(l.dataset.days) || MAX;
        l.style.setProperty('--ft-p', String(Math.min(1, day / days)));
        l.classList.toggle('is-end', day >= days);
      });
      if (scrub) { scrub.value = String(st.day); scrub.style.setProperty('--ft-p', String(day / MAX)); }   // fill of the styled track
      if (out) out.textContent = 'Day ' + st.day + ' of ' + MAX;
    };
    const stop = () => { if (playing) { delTask(playing); playing = null; } };
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const play = () => {
      stop(); played = true;
      if (paused()) { setDay(MAX); return; }
      let t0 = 0;
      setDay(0);
      playing = (t) => {
        if (!t0) t0 = t;
        const k = Math.min(1, (t - t0) / DUR);
        setDay(MAX * ease(k));
        if (k >= 1) { playing = null; return false; }
      };
      addTask(playing);
    };
    if (scrub) {
      on(disposers, scrub, 'input', () => { stop(); played = true; setDay(Number(scrub.value)); });
      const fire = () => emit('timeline', { day: st.day });
      on(disposers, scrub, 'pointerup', fire);
      on(disposers, scrub, 'keyup', fire);
    }
    on(disposers, replay, 'click', () => { play(); });
    setDay(0);
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver((es) => {
        es.forEach((e) => { if (e.isIntersecting && e.intersectionRatio >= 0.5 && !played) { play(); io.disconnect(); } });
      }, { threshold: [0.5] });
      io.observe(el);
      disposers.push(() => io.disconnect());
    } else { setDay(MAX); }
    disposers.push(stop);
    return { reset() { stop(); played = false; setDay(0); }, snap() { stop(); setDay(MAX); } };
  };

  /* ===== W5 comparison ===== */
  mods.compare = (el) => {
    const table = $('#ft-cmp-table', el);
    if (!table) return null;
    const mq = window.matchMedia ? window.matchMedia('(min-width:48em)') : null;
    const st = (state.compare = { view: 'both' });
    let userChose = false;
    let grp = $('#ft-cmp-view', el);
    if (!grp) {
      grp = document.createElement('div'); grp.id = 'ft-cmp-view';
      table.parentNode.insertBefore(grp, table);
    }
    grp.classList.add('ft-cmpview');
    grp.setAttribute('role', 'radiogroup'); grp.setAttribute('aria-label', 'Show');
    grp.textContent = '';
    const defs = [['both', 'Both'], ['adv', 'Faster advance'], ['sba', 'FastTrack®']];
    const btns = defs.map(([v, label]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ft-cmpview__b'; b.dataset.ftView = v; b.textContent = label;
      grp.appendChild(b); return b;
    });
    const apply = (v) => {
      st.view = v; table.dataset.view = v;
      btns.forEach((b) => { const s = b.dataset.ftView === v; b.setAttribute('aria-checked', String(s)); b.tabIndex = s ? 0 : -1; });
    };
    radioGroup(disposers, grp, btns, (b) => { userChose = true; apply(b.dataset.ftView); emit('compare', { view: st.view }); });
    const auto = () => { if (!userChose) apply(mq && mq.matches ? 'both' : 'sba'); };
    apply(mq && mq.matches ? 'both' : 'sba');
    if (mq) { const h = auto; mq.addEventListener ? mq.addEventListener('change', h) : mq.addListener(h); disposers.push(() => (mq.removeEventListener ? mq.removeEventListener('change', h) : mq.removeListener(h))); }
    const rows = $$('tbody tr', table);
    rows.forEach((r) => {
      const hot = (v) => () => r.classList.toggle('is-hot', v);
      on(disposers, r, 'pointerenter', hot(true)); on(disposers, r, 'pointerleave', hot(false));
      on(disposers, r, 'focusin', hot(true)); on(disposers, r, 'focusout', hot(false));
    });
    return { reset() { userChose = false; auto(); } };
  };

  /* ===== W6 checklist + ring ===== */
  mods.docs = (el) => {
    const boxes = $$('input[type="checkbox"][name="doc"]', el), count = $('#ft-docs-count', el), done = $('#ft-docs-done', el);
    if (!boxes.length) return null;
    const total = boxes.length;
    const st = (state.docs = { count: 0 });
    const update = (user) => {
      const n = boxes.filter((b) => b.checked).length;
      st.count = n;
      el.style.setProperty('--ft-p', String(n / total));
      el.dataset.state = n === 0 ? 'none' : n === total ? 'done' : 'some';
      if (count) count.textContent = n + ' of ' + total + ' ready';
      if (done) done.hidden = n !== total;
      store.set('ft_docs', JSON.stringify(boxes.filter((b) => b.checked).map((b) => b.value)));
      if (user) emit('docs', { count: n });
    };
    try {
      const saved = JSON.parse(store.get('ft_docs') || '[]');
      if (Array.isArray(saved)) boxes.forEach((b) => { b.checked = saved.includes(b.value); });
    } catch (e) { /* ignore */ }
    boxes.forEach((b) => on(disposers, b, 'change', () => update(true)));
    update(false);
    if (count && count.textContent === '0 of ' + total + ' ready') { /* initial state already correct and not announced */ }
    return { reset() { boxes.forEach((b) => { b.checked = false; }); update(false); } };
  };

  /* ===== W7 next-move picker ===== */
  const INTENTS = {
    hire: { need: 'wc', theme: 'green', chip: 'Working capital', line: 'Say yes to the next hire. Payroll and hiring are a classic use of working capital.' },
    stock: { need: 'wc', theme: 'citron', chip: 'Working capital', line: 'Stock up before the busy season. Inventory is on the list of working capital uses.' },
    grow: { need: 'wc', theme: 'oasis', chip: 'Working capital', line: 'Back the next project, from a marketing push to more room to operate.' },
    refi: { need: 'refi', theme: 'lake', chip: 'Eligible debt refinance', line: 'Put your debt to work. Eligible business debt may be refinanced, subject to lender review.' }
  };
  mods.next = (el) => {
    const btns = $$('[data-ft-intent]', el), out = $('#ft-next-out', el);
    if (!btns.length) return null;
    const st = (state.next = { intent: null, need: null });
    let lineEl = $('[data-ft-out-line], .ft-out__line', out || el), chipEl = $('[data-ft-out-chip], .ft-out__chip', out || el);
    if (out && !lineEl) { lineEl = document.createElement('p'); lineEl.className = 'ft-out__line'; out.insertBefore(lineEl, out.firstChild); }
    if (out && !chipEl) { chipEl = document.createElement('span'); chipEl.className = 'ft-out__chip'; chipEl.hidden = true; lineEl.insertAdjacentElement('afterend', chipEl); }
    const prompt = lineEl ? (lineEl.textContent.trim() || 'Pick one to see how it could help.') : '';
    const show = (key) => {
      const d = INTENTS[key];
      st.intent = key; st.need = d.need;
      el.dataset.intent = key;
      if (out) {
        out.dataset.theme = d.theme;
        out.classList.remove('is-in');
        void out.offsetWidth; /* restart the 240ms opacity/translate entry */
        if (lineEl) lineEl.textContent = d.line;
        if (chipEl) { chipEl.textContent = d.chip; chipEl.hidden = false; }
        out.classList.add('is-in');
      }
      const detail = { intent: key, need: d.need };
      emit('intent', detail); docEvent('ft:intent', detail);
    };
    const group = btns[0].parentElement;
    radioGroup(disposers, group, btns, (b) => show(b.dataset.ftIntent));
    btns.forEach((b) => { b.setAttribute('aria-checked', 'false'); b.tabIndex = b === btns[0] ? 0 : -1; });
    if (out) { out.setAttribute('aria-live', 'polite'); out.dataset.theme = 'green'; }
    return {
      reset() {
        btns.forEach((b, i) => { b.setAttribute('aria-checked', 'false'); b.tabIndex = i === 0 ? 0 : -1; });
        st.intent = null; st.need = null; delete el.dataset.intent;
        if (lineEl) lineEl.textContent = prompt;
        if (chipEl) chipEl.hidden = true;
      }
    };
  };

  /* ===== W8 related-reading carousel ===== */
  mods.carousel = (el) => {
    const links = $$('a[href]', el).filter((a) => /loanbud\.com\//.test(a.href) && !/\/resources\/?$/.test(a.href));
    const track = $('[data-ft-track], .ft-read__track, .ft-read__grid, .ft-cards', el) || (links[0] && links[0].parentElement) || el;
    const cards = Array.from(track.children).filter((c) => c.matches('a,article,li'));
    if (!cards.length) return null;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-roledescription', 'carousel');
    if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', 'Related articles');
    const dots = document.createElement('div');
    dots.className = 'ft-dots';
    const dotEls = cards.map((c, i) => {
      const d = document.createElement('button');
      d.type = 'button'; d.className = 'ft-dot';
      d.setAttribute('aria-label', 'Show article ' + (i + 1) + ' of ' + cards.length);
      on(disposers, d, 'click', () => {
        const tr = track.getBoundingClientRect(), cr = c.getBoundingClientRect();
        track.scrollTo({ left: track.scrollLeft + (cr.left - tr.left), behavior: paused() ? 'auto' : 'smooth' });
      });
      dots.appendChild(d);
      return d;
    });
    track.insertAdjacentElement('afterend', dots);
    disposers.push(() => dots.remove());
    const setCurrent = (i) => dotEls.forEach((d, j) => { if (j === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    setCurrent(0);
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver((es) => {
        if (track.scrollWidth <= track.clientWidth + 1) return;
        es.forEach((e) => { if (e.isIntersecting) setCurrent(cards.indexOf(e.target)); });
      }, { root: track, threshold: 0.6 });
      cards.forEach((c) => io.observe(c));
      disposers.push(() => io.disconnect());
    }
    on(disposers, el, 'click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || !el.contains(a)) return;
      const slug = a.pathname.split('/').filter(Boolean).pop() || '';
      emit('article', { slug });
    });
    return { reset() { track.scrollTo({ left: 0 }); setCurrent(0); } };
  };

  /* ---------- init all roots ---------- */
  const NAMES = ['range', 'pay', 'flip', 'timeline', 'compare', 'docs', 'next', 'carousel'];
  const live = {};
  NAMES.forEach((name) => {
    rootsOf(name).forEach((el) => {
      let api = null;
      try { api = mods[name](el); } catch (err) { api = null; if (typeof console !== 'undefined') console.warn('[ft] widget failed', name, err); }
      if (api) { el.setAttribute('data-ft-ready', ''); if (!live[name]) live[name] = api; }
    });
  });

  /* react to the page motion pause button: snap the timeline */
  let mo = null;
  if (typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver(() => { if (paused() && live.timeline) live.timeline.snap(); });
    mo.observe(html, { attributes: true, attributeFilter: ['class'] });
  }

  const api = {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (mo) mo.disconnect();
      tasks.clear(); if (raf) cancelAnimationFrame(raf);
      disposers.splice(0).forEach((d) => { try { d(); } catch (e) { /* noop */ } });
      $$('[data-ft-ready]', root).forEach((n) => n.removeAttribute('data-ft-ready'));
      if (instances.get(root) === api) instances.delete(root);
    },
    setReducedMotion(v) {
      rm = !!v;
      html.classList.toggle('ft-rm', rm);
      if (rm && live.timeline) live.timeline.snap();
    },
    onPanelShown(id) {
      /* timeline autoplay is IntersectionObserver driven: it fires when the hidden panel becomes visible */
      void id;
    },
    fillSchedule(tableEl) {
      if (!tableEl) return;
      const p = state.pay || { amount: 200000, years: 10, rate: 10 };
      const rows = schedule(p.amount, p.years, p.rate);
      tableEl.textContent = '';
      const cap = document.createElement('caption');
      cap.textContent = 'Hypothetical example: ' + fmtUSD(p.amount) + ' over ' + yrs(p.years) + (p.rate === null ? '' : ' at an assumed ' + p.rate + '%') + '. Illustrative only, excludes fees. Not an offer, quote, rate or approval.';
      tableEl.appendChild(cap);
      const thead = tableEl.createTHead(), hr = thead.insertRow();
      ['Year', 'Payments', 'Principal paid', 'Interest paid', 'Balance at year end'].forEach((h) => {
        const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; hr.appendChild(th);
      });
      const tb = tableEl.createTBody();
      if (!rows.length) {
        const tr = tb.insertRow(), td = tr.insertCell(); td.colSpan = 5; td.textContent = 'Enter an assumed rate to see the schedule.';
        return;
      }
      rows.forEach((r) => {
        const tr = tb.insertRow();
        [String(r.year), fmtUSD(r.payments), fmtUSD(r.principal), fmtUSD(r.interest), fmtUSD(r.balance)].forEach((v, i) => {
          const c = i === 0 ? document.createElement('th') : document.createElement('td');
          if (i === 0) c.scope = 'row';
          c.textContent = v; tr.appendChild(c);
        });
      });
    },
    reset(name) {
      (name ? [name] : Object.keys(live)).forEach((n) => { if (live[n] && live[n].reset) live[n].reset(); });
    },
    get(name) { return state[name] ? JSON.parse(JSON.stringify(state[name])) : null; }
  };
  instances.set(root, api);
  return api;
}

export default initWidgets;
