/* film.js · LoanBud SBA FastTrack + Boost · model v2 hero film
 * Decorative, muted, looping background film. It never blocks first paint: the poster is the first frame of the film,
 * the video file is requested only after the page has loaded, and only when motion is allowed.
 *   - from 1100 px up the 16:9 film plays behind the copy (720p or 1080p by screen size); below that the 4:3 cut
 *     of the same film, laid out again with larger type, plays as a band above the copy
 *   - plays only while the hero is on screen and the tab is visible
 *   - stops with the page's pause control (ft_motion=paused), open dialogs (html.is-locked) and Save-Data; it keeps playing under reduced motion */

export function initFilm() {
  const doc = document, win = window, html = doc.documentElement;
  const v = doc.querySelector('.ft-film__v');
  if (!v || v.dataset.ftFilm) return;
  v.dataset.ftFilm = '1';
  const RM = win.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = win.matchMedia('(max-width: 1099.98px)');
  const conn = navigator.connection;
  const saveData = !!(conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')));
  const posterWide = v.dataset.posterWide || v.getAttribute('poster');
  let inView = false, wanted = '', failed = false;

  // The film is the hero itself, so the OS "reduce motion" setting (Windows "Animation effects: off" turns it on) does not
  // stop it; only the visitor's own pause click (stored as ft_motion=paused) and Save-Data do.
  const userPaused = () => { try { return win.sessionStorage.getItem('ft_motion') === 'paused'; } catch { return false; } };
  const allowed = () => !saveData && !userPaused();
  const running = () => allowed() && inView && !doc.hidden && !html.classList.contains('is-locked');
  const pick = () => {
    if (narrow.matches) return v.dataset.srcNarrow || v.dataset.srcWide;
    const px = win.innerWidth * Math.min(win.devicePixelRatio || 1, 2);          // device pixels the film has to fill
    const slow = conn && (conn.effectiveType === '3g' || (conn.downlink && conn.downlink < 4));
    return ((px <= 1500 || slow) && v.dataset.srcMid) || v.dataset.srcWide;
  };

  function setPoster() {            // the CSS background already shows the right poster; this only covers the gap while a new source loads
    const p = narrow.matches && v.dataset.posterNarrow ? v.dataset.posterNarrow : posterWide;
    if (p && v.getAttribute('poster') !== p) v.setAttribute('poster', p);
  }
  function sync() {
    if (failed) return;
    if (!running()) { if (!v.paused) v.pause(); return; }
    const src = pick();
    if (src && wanted !== src) {                       // first load, or the viewport crossed the phone breakpoint
      const t = v.currentTime || 0;
      wanted = src; v.src = src; v.load();
      if (t > 0) v.addEventListener('loadedmetadata', () => { try { v.currentTime = t % (v.duration || t + 1); } catch { /* ignore */ } }, { once: true });
    }
    const p = v.play();
    if (p && p.catch) p.catch(() => { /* autoplay refused: the poster stays */ });
  }
  v.addEventListener('error', () => { failed = true; v.removeAttribute('src'); try { v.load(); } catch { /* ignore */ } });
  // Infinite loop: the loop attribute does it in most browsers; this restarts the film where a browser ignores it.
  v.loop = true;
  v.addEventListener('ended', () => {
    try { v.currentTime = 0; } catch { /* ignore */ }
    if (running()) { const p = v.play(); if (p && p.catch) p.catch(() => { /* autoplay refused: the poster stays */ }); }
  });

  setPoster();
  const start = () => {
    new win.IntersectionObserver(es => { inView = es.some(e => e.isIntersecting); sync(); }, { threshold: .15 }).observe(v);
    new win.MutationObserver(sync).observe(html, { attributes: true, attributeFilter: ['class'] });
    doc.addEventListener('visibilitychange', sync);
    RM.addEventListener('change', sync);
    narrow.addEventListener('change', () => { setPoster(); sync(); });
  };
  const idle = cb => ('requestIdleCallback' in win ? win.requestIdleCallback(cb, { timeout: 2000 }) : win.setTimeout(cb, 400));
  if (doc.readyState === 'complete') idle(start); else win.addEventListener('load', () => idle(start), { once: true });
}

export default initFilm;
