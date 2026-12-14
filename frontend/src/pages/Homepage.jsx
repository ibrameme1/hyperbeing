import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import LandingNova from '../components/nova/LandingNova';
import usePlanCheckout, { PLAN_RANK, formatPlanDate } from '../hooks/usePlanCheckout';
import {
  thumb, full, SLIDE_ALT, ALL, WALL, CASE, RANGE, STUDIO_SLIDES, RAMBLE,
  PLANS, ULTRA_TIERS, ULTRA_FEATURES, FAQ, CREDITS_PER_DECK, FREE_CREDITS,
  BUSINESS_PLANS, ENTERPRISE_FEATURES, SALES_EMAIL,
} from './landingData';
import { useSeo } from '../seo';
import './landing.css';

// The marketing landing page. Ported from the approved standalone design:
// one midnight stage lit from below. Midnight Black carries the page,
// Electric Blue is the light, Cantaloupe only ever appears as warm light at
// the horizon.
//
// Two rules keep it crawlable:
//  1. Every word and image is in the JSX (no content built in effects), so
//     the build-time prerender (scripts/prerender.mjs) captures it as static
//     HTML for crawlers that don't run JavaScript.
//  2. Nothing reads window/document during render; motion is wired up in one
//     effect after mount.

const fmt = (n) => n.toLocaleString('en-US');

// Eased scroll to a section, landing just under the sticky nav. Duration grows
// with distance (capped) so long trips through the pinned sections still feel
// deliberate rather than teleporting. Any wheel/touch input cancels it.
let scrollAnim = 0;
function scrollToSection(id) {
  const el = id === 'top' ? document.body : document.getElementById(id);
  if (!el) return false;
  const NAV = 72;
  const to = id === 'top' ? 0 : Math.max(0, el.getBoundingClientRect().top + window.scrollY - NAV);
  const from = window.scrollY;
  const dist = to - from;
  if (window.history.replaceState) window.history.replaceState(null, '', id === 'top' ? window.location.pathname : '#' + id);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(dist) < 2) { window.scrollTo(0, to); return true; }
  const dur = Math.min(1600, 500 + Math.sqrt(Math.abs(dist)) * 9);
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  cancelAnimationFrame(scrollAnim);
  const stop = () => { cancelAnimationFrame(scrollAnim); window.removeEventListener('wheel', stop); window.removeEventListener('touchstart', stop); };
  window.addEventListener('wheel', stop, { passive: true, once: true });
  window.addEventListener('touchstart', stop, { passive: true, once: true });
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    window.scrollTo(0, from + dist * ease(p));
    if (p < 1) scrollAnim = requestAnimationFrame(step); else stop();
  };
  scrollAnim = requestAnimationFrame(step);
  return true;
}
const annualPrice = (monthly, discount) => Math.round(monthly * (1 - discount));
const pad = (n) => String(n).padStart(2, '0');

// The "just talk" demo: a mic card where a rambling brief streams in word by
// word, files drop in, the button is pressed and three real slides fly out.
// All words, chips and slides are in the server-rendered HTML (crawlers and
// no-JS visitors see the finished state); the effect only adds .run and
// replays the timeline while the card is on screen.
function RambleDemo() {
  const ref = useRef(null);
  const words = RAMBLE.text.split(' ');
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const ws = [...el.querySelectorAll('.rb-text .w')];
    const chips = [...el.querySelectorAll('.rb-file')];
    const time = el.querySelector('.rb-time');
    const TALK = 9000; const BOOM = 9900; const END = 16000;
    let raf = 0; let running = false; let t0 = 0;
    const render = (t) => {
      const talk = Math.min(1, t / TALK);
      const n = Math.round(talk * ws.length);
      ws.forEach((w, i) => { w.classList.toggle('on', i < n); w.classList.toggle('tail', t < TALK && i >= n - 3 && i < n); });
      chips.forEach((c, i) => c.classList.toggle('on', talk >= RAMBLE.files[i][1]));
      el.dataset.phase = t < TALK ? 'talk' : t < BOOM ? 'go' : 'boom';
      const secs = Math.round(talk * 34); time.textContent = '0:' + pad(secs);
    };
    const loop = (now) => { if (!running) return; render((now - t0) % END); raf = requestAnimationFrame(loop); };
    el.classList.add('run');
    render(0);
    const io = new IntersectionObserver(([en]) => {
      if (en.isIntersecting && !running) { running = true; t0 = performance.now(); raf = requestAnimationFrame(loop); }
      else if (!en.isIntersecting) { running = false; cancelAnimationFrame(raf); }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => { io.disconnect(); running = false; cancelAnimationFrame(raf); el.classList.remove('run'); };
  }, []);
  return (
    <div className="rb-demo rv" ref={ref} data-phase="boom">
      <div className="rb-card">
        <div className="rb-top">
          <span className="rb-mic" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </span>
          <span className="rb-wave" aria-hidden="true">{Array.from({ length: 40 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</span>
          <span className="rb-live">Listening</span>
          <span className="rb-time" aria-hidden="true">0:34</span>
        </div>
        <p className="rb-text">{words.map((w, i) => <span key={i} className="w">{w} </span>)}</p>
        <div className="rb-files">
          {RAMBLE.files.map(([f]) => <span key={f} className="rb-file"><i aria-hidden="true" />{f}</span>)}
        </div>
        <div className="rb-go"><span className="btn btn-primary">Make it <span className="arr">→</span></span></div>
      </div>
      <div className="rb-out">
        <span className="rb-boom" aria-hidden="true">Boom.</span>
        {RAMBLE.slides.map((id, i) => <img key={id} src={thumb(id)} alt={SLIDE_ALT[id]} loading="lazy" decoding="async" width="640" height="357" style={{ '--i': i }} />)}
      </div>
    </div>
  );
}

export default function Homepage() {
  const { user } = useAuth();
  const rootRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rangeKey, setRangeKey] = useState(Object.keys(RANGE)[0]);
  const [annual, setAnnual] = useState(true);
  const [ultraTier, setUltraTier] = useState(0);
  // Pricing audience: personal plans or per-seat business plans.
  const [audience, setAudience] = useState('individual');
  const [seats, setSeats] = useState(() => Object.fromEntries(BUSINESS_PLANS.map((p) => [p.key, p.defaultSeats])));
  const [lightbox, setLightbox] = useState(null); // { list, i }
  const [copied, setCopied] = useState('');
  const checkout = usePlanCheckout();

  const startHref = user ? '/dashboard' : '/login?mode=signup';
  const startLabel = user ? 'Open dashboard' : 'Start free';

  useSeo('/');

  /* ---------- lightbox ---------- */
  const openLightbox = useCallback((id, scope) => {
    const list = scope
      ? [...new Set([...scope.querySelectorAll('[data-full]')].map((e) => e.dataset.full))]
      : ALL;
    setLightbox({ list, i: Math.max(0, list.indexOf(id)), from: document.activeElement });
  }, []);
  const closeLightbox = useCallback(() => {
    setLightbox((lb) => {
      lb?.from?.focus?.({ preventScroll: true });
      return null;
    });
  }, []);
  const stepLightbox = useCallback((d) => {
    setLightbox((lb) => lb && { ...lb, i: (lb.i + d + lb.list.length) % lb.list.length });
  }, []);

  useEffect(() => {
    if (!lightbox) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') stepLightbox(1);
      if (e.key === 'ArrowLeft') stepLightbox(-1);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, [lightbox, closeLightbox, stepLightbox]);

  // One delegated click handler opens any slide with data-full.
  // In-page links (#pricing, #faq…) glide instead of jumping. Native smooth
  // scrolling is too fast over this page's tall pinned sections and can't
  // offset for the sticky nav, so we ease it ourselves.
  const onRootClick = (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a && !e.defaultPrevented && !e.metaKey && !e.ctrlKey) {
      const id = a.getAttribute('href').slice(1);
      if (scrollToSection(id)) { e.preventDefault(); return; }
    }
    const t = e.target.closest('[data-full]');
    if (t && !t.closest('.lb')) openLightbox(t.dataset.full, t.closest('.rows,.track,.bento,.fan'));
  };

  // Arriving from another page with a hash (/#pricing from the dashboard's
  // Upgrade, the old /pricing URL, Stripe's cancel_url): land on the section
  // straight away instead of showing the hero and gliding down the whole page.
  // Jump before first paint, then keep it pinned while images and the pinned
  // sections above settle (their height changes would otherwise push the
  // section away), until the visitor scrolls themselves. ?plans=business opens
  // the Business tab.
  // useLayoutEffect warns during SSR; the prerender never has a hash anyway.
  const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
  useIsoLayoutEffect(() => {
    const id = window.location.hash.slice(1);
    if (new URLSearchParams(window.location.search).get('plans') === 'business') setAudience('business');
    if (!id) return undefined;
    const el = document.getElementById(id);
    if (!el) return undefined;
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    const jump = () => window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 72));
    jump();
    let userMoved = false;
    const stop = () => { userMoved = true; };
    const opts = { passive: true, once: true };
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((ev) => window.addEventListener(ev, stop, opts));
    const timers = [0, 120, 400, 900, 1600].map((ms) => setTimeout(() => { if (!userMoved) jump(); }, ms));
    return () => {
      timers.forEach(clearTimeout);
      ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((ev) => window.removeEventListener(ev, stop, opts));
    };
  }, []);

  /* ---------- motion: everything imperative lives here ---------- */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    root.classList.add('lp-js');
    const $ = (s) => root.querySelector(s);
    const $$ = (s) => [...root.querySelectorAll(s)];
    const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const narrow = () => innerWidth <= 760;
    const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
    const cleanups = [];
    const on = (el, ev, fn, opts) => { el.addEventListener(ev, fn, opts); cleanups.push(() => el.removeEventListener(ev, fn, opts)); };
    const observe = (io, els) => { els.forEach((el) => io.observe(el)); cleanups.push(() => io.disconnect()); };

    /* compare: drag anywhere, keyboard via the hidden range */
    const cut = $('#cut');
    const cmp = $('#compare');
    let dragging = false;
    if (cut && cmp) {
      const setCut = (v) => { v = clamp(v, 0, 100); cmp.style.setProperty('--cut', v + '%'); cut.value = v; };
      on(cut, 'input', (e) => setCut(+e.target.value));
      let sx = 0; let sy = 0; let decided = false;
      const pos = (e) => { const r = cmp.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * 100; };
      on(cmp, 'pointerdown', (e) => { dragging = true; decided = e.pointerType === 'mouse'; sx = e.clientX; sy = e.clientY; if (decided) { cmp.setPointerCapture(e.pointerId); setCut(pos(e)); } });
      on(cmp, 'pointermove', (e) => {
        if (!dragging) return;
        if (!decided) {
          const dx = Math.abs(e.clientX - sx); const dy = Math.abs(e.clientY - sy);
          if (dx < 6 && dy < 6) return;
          decided = true;
          if (dy > dx) { dragging = false; return; } // a vertical swipe is a scroll, not a drag
          cmp.setPointerCapture(e.pointerId);
        }
        setCut(pos(e));
      });
      const end = (e) => { if (dragging && !decided && e.type === 'pointerup') setCut(pos(e)); dragging = false; };
      on(cmp, 'pointerup', end); on(cmp, 'pointercancel', end);
      on(cmp, 'click', () => cut.focus({ preventScroll: true }));
      // A little nudge so people discover the handle.
      if (!RM) {
        const tio = new IntersectionObserver((es) => {
          if (!es[0].isIntersecting) return;
          tio.disconnect();
          const t0 = performance.now();
          const a = (t) => { const p = Math.min(1, (t - t0) / 1600); setCut(50 + Math.sin(p * Math.PI * 2) * 22 * (1 - p)); if (p < 1 && !dragging) requestAnimationFrame(a); };
          requestAnimationFrame(a);
        }, { threshold: 0.6 });
        observe(tio, [cmp]);
      }
    }

    /* feature spotlight */
    $$('.feat').forEach((f) => on(f, 'pointermove', (e) => { const r = f.getBoundingClientRect(); f.style.setProperty('--mx', e.clientX - r.left + 'px'); f.style.setProperty('--my', e.clientY - r.top + 'px'); }));

    /* reveal */
    if (!RM) {
      const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.remove('pre'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
      const pending = $$('.rv').filter((el) => el.getBoundingClientRect().top > innerHeight);
      pending.forEach((el) => el.classList.add('pre'));
      observe(io, pending);
    }

    /* count up */
    const cio = new IntersectionObserver((es) => es.forEach((en) => {
      if (!en.isIntersecting) return;
      const b = en.target; const to = +b.dataset.count; const suf = b.dataset.suffix || '';
      cio.unobserve(b);
      const paint = (v) => { b.textContent = String(v); if (suf) { const s = document.createElement('small'); s.textContent = suf; b.appendChild(s); } };
      if (RM || to === 0) { paint(to); return; }
      b.dataset.counting = '1';
      const t0 = performance.now();
      const tick = (t) => { const p = Math.min(1, (t - t0) / 1400); paint(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }), { threshold: 0.5 });
    observe(cio, $$('[data-count]'));

    /* light field: thin blue beams rising from a warm horizon */
    function beamField(cv, o) {
      const ctx = cv?.getContext('2d');
      if (!ctx) return;
      let W = 0; let H = 0; let beams = []; let stars = []; let raf = 0; let running = false;
      const t0 = performance.now();
      const sprite = (rgb) => {
        const c = document.createElement('canvas'); c.width = 1; c.height = 256;
        const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 256, 0, 0);
        gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.3, `rgba(${rgb},.6)`); gr.addColorStop(0.7, `rgba(${rgb},.18)`); gr.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, 1, 256); return c;
      };
      const SB = sprite('2,151,222'); const SL = sprite('76,184,240'); const SI = sprite('214,241,255');
      function glow(cx, cy, r, stops) { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r); stops.forEach(([s, c]) => g.addColorStop(s, c)); ctx.fillStyle = g; ctx.fillRect(-W, -H, W * 3, H * 3); }
      function draw(now) {
        if (!W) return;
        const t = (now - t0) / 1000; ctx.clearRect(0, 0, W, H);
        const cx = W * o.cx; const sig = Math.max(W * o.spread, 160); const base = H * o.base;
        ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#D6F1FF';
        for (const s of stars) { ctx.globalAlpha = 0.12 + 0.38 * (0.5 + 0.5 * Math.sin(t * s.s + s.p)); ctx.fillRect(s.x, s.y, s.r, s.r); }
        ctx.globalCompositeOperation = 'lighter';
        ctx.save(); ctx.translate(cx, base); ctx.scale(1, 1.6); ctx.translate(-cx, -base);
        glow(cx, base, sig * 1.9, [[0, `rgba(2,151,222,${0.5 * o.haze})`], [0.5, `rgba(2,151,222,${0.18 * o.haze})`], [1, 'rgba(2,151,222,0)']]);
        ctx.restore();
        for (const b of beams) {
          const d = (b.x - cx) / sig; const env = Math.exp(-d * d * 0.9);
          const wave = 0.5 + 0.5 * Math.sin(b.x * 0.011 - t * 0.6);
          const flick = 0.6 + 0.4 * Math.sin(t * b.s + b.p);
          const a = env * (0.35 + 0.65 * wave * flick) * b.a * o.intensity;
          if (a < 0.015) continue;
          const h = base * o.reach * (0.18 + 0.82 * env) * b.h * (0.85 + 0.15 * Math.sin(t * 0.3 * b.s + b.p));
          ctx.globalAlpha = Math.min(1, a);
          ctx.drawImage(b.k > 0.85 ? SI : (b.k > 0.4 ? SL : SB), b.x, base - h, b.w, h);
        }
        ctx.globalAlpha = 1;
        const pulse = 1 + 0.05 * Math.sin(t * 0.7);
        ctx.save(); ctx.translate(cx, base); ctx.scale(1, 0.42); ctx.translate(-cx, -base);
        glow(cx, base, W * 0.6 * pulse, [[0, 'rgba(2,151,222,.55)'], [0.45, 'rgba(2,151,222,.16)'], [1, 'rgba(2,151,222,0)']]);
        ctx.globalCompositeOperation = 'source-over'; // warm light sits on the blue instead of adding to white
        glow(cx, base, W * 0.42 * pulse, [[0, `rgba(252,115,77,${0.95 * o.warm})`], [0.35, `rgba(252,115,77,${0.45 * o.warm})`], [0.7, `rgba(252,115,77,${0.1 * o.warm})`], [1, 'rgba(252,115,77,0)']]);
        glow(cx, base, W * 0.16 * pulse, [[0, `rgba(255,200,170,${0.75 * o.warm})`], [0.5, `rgba(253,140,100,${0.3 * o.warm})`], [1, 'rgba(253,140,100,0)']]);
        ctx.restore();
        ctx.globalCompositeOperation = 'source-over';
      }
      function size() {
        const r = cv.getBoundingClientRect(); if (!r.width) return;
        const dpr = Math.min(devicePixelRatio || 1, innerWidth < 760 ? 1.25 : 1.75);
        if (o.anchor) { const a = root.querySelector(o.anchor); if (a) o.base = Math.min(0.97, (a.getBoundingClientRect().top - r.top + (o.anchorOff || 0)) / r.height); }
        W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const step = innerWidth < 760 ? 3.4 : 2.6; beams = [];
        for (let x = 0; x < W; x += step + Math.random() * 1.6) beams.push({ x, w: Math.random() < 0.12 ? 1.8 : 0.9, p: Math.random() * 6.283, s: 0.35 + Math.random() * 1.3, a: 0.35 + Math.random() * 0.65, k: Math.random(), h: 0.7 + Math.random() * 0.3 });
        stars = Array.from({ length: Math.round((W * H) / 7000) }, () => ({ x: Math.random() * W, y: Math.random() * H * o.base * 0.75, r: Math.random() * 1.2 + 0.3, p: Math.random() * 6.283, s: 0.4 + Math.random() * 1.6 }));
        draw(performance.now());
      }
      const loop = (now) => { draw(now); if (running) raf = requestAnimationFrame(loop); };
      const start = () => { if (running || RM) return; running = true; raf = requestAnimationFrame(loop); };
      const stop = () => { running = false; cancelAnimationFrame(raf); };
      const vio = new IntersectionObserver((es) => es.forEach((en) => (en.isIntersecting ? start() : stop())), { rootMargin: '80px' });
      observe(vio, [cv]);
      on(document, 'visibilitychange', () => { if (document.hidden) stop(); else { const r = cv.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) start(); } });
      if ('ResizeObserver' in window) { const ro = new ResizeObserver(size); ro.observe(cv); cleanups.push(() => ro.disconnect()); } else on(window, 'resize', size);
      cleanups.push(stop);
      size();
    }
    beamField($('.hero .beams'), { cx: 0.5, spread: 0.27, base: 0.8, anchor: '.glass-row', anchorOff: 30, reach: 1.05, intensity: 1.9, warm: 1.15, haze: 1.1 });
    beamField($('.numbers .beams'), { cx: 0.5, spread: 0.32, base: 1.04, reach: 0.95, intensity: 1.3, warm: 0.8, haze: 0.7 });
    beamField($('.cta .beams'), { cx: 0.5, spread: 0.28, base: 1.0, reach: 1.05, intensity: 1.7, warm: 1, haze: 1 });

    /* scroll engine */
    const nav = $('.nav'); const hero = $('.hero'); const wall = $('.wall'); const studio = $('.studio');
    const caseS = $('.case'); const track = $('#track'); const mcta = $('#mcta'); const ctaSec = $('.cta'); const pricing = $('#pricing');
    const prog = (el) => { const r = el.getBoundingClientRect(); const span = r.height - innerHeight; return span > 0 ? clamp(-r.top / span) : clamp((innerHeight - r.top) / (innerHeight + r.height)); };
    const PROMPT = "Seed pitch for HyperBeing, an AI presentation maker. Audience: tier-1 VCs. Argue that presentations are the last productivity category AI hasn't eaten. Use our penetration data.";
    const ptext = $('#ptext'); const items = $$('#plan .it'); const canvasImgs = $$('#canvas img'); const strip = $$('#strip div');
    const canvas = $('#canvas'); const steps = $$('#steps li'); const caseN = $('#case-n');
    let lastSlide = -1;
    function sizeCase() {
      if (narrow()) { caseS.style.height = ''; return; }
      const extra = track.scrollWidth - innerWidth + 32;
      caseS.style.height = innerHeight + Math.max(0, extra) + 'px';
    }
    function studioState(p) {
      const stp = p < 0.22 ? 0 : p < 0.42 ? 1 : p < 0.86 ? 2 : 3;
      steps.forEach((s, i) => s.classList.toggle('on', i === stp));
      ptext.textContent = PROMPT.slice(0, Math.round(PROMPT.length * clamp(p / 0.2)));
      const nShow = Math.round(clamp((p - 0.22) / 0.18) * 6);
      items.forEach((it, i) => it.classList.toggle('show', i < nShow)); $('#pcount').textContent = nShow + ' / 6';
      const n = p < 0.42 ? -1 : Math.min(5, Math.floor(clamp((p - 0.42) / 0.42) * 6));
      items.forEach((it, i) => it.classList.toggle('cur', i === n));
      canvasImgs.forEach((im, i) => { im.classList.toggle('on', i === n); if (i === n) im.loading = 'eager'; });
      strip.forEach((s, i) => { s.classList.toggle('on', i <= n); s.classList.toggle('cur', i === n); });
      $('#canvas .empty').hidden = n >= 0;
      if (n !== lastSlide && n >= 0) { canvas.classList.remove('rendering'); void canvas.offsetWidth; canvas.classList.add('rendering'); }
      lastSlide = n;
      const secs = Math.round(167 * clamp(p / 0.9)); $('#timer').textContent = Math.floor(secs / 60) + ':' + pad(secs % 60);
      $('#export').classList.toggle('ready', p >= 0.88);
    }
    // Narrow screens: the studio plays itself while visible.
    let autoOn = false; let autoT0 = 0;
    function autoLoop(t) { if (!autoOn || innerWidth > 980) return; studioState(Math.min(1, ((t - autoT0) / 13000) % 1.15)); requestAnimationFrame(autoLoop); }
    const sio = new IntersectionObserver((es) => es.forEach((en) => {
      if (innerWidth > 980 || RM) return;
      if (en.isIntersecting && !autoOn) { autoOn = true; autoT0 = performance.now(); requestAnimationFrame(autoLoop); } else if (!en.isIntersecting) autoOn = false;
    }), { threshold: 0.25 });
    observe(sio, [studio]);
    cleanups.push(() => { autoOn = false; });

    let ticking = false;
    function frame() {
      ticking = false;
      const y = scrollY; const docH = document.documentElement.scrollHeight - innerHeight;
      root.style.setProperty('--sp', docH > 0 ? y / docH : 0);
      nav.classList.toggle('scrolled', y > 20);
      hero.style.setProperty('--hp', clamp(y / innerHeight));
      if (narrow()) {
        const hb = hero.getBoundingClientRect().bottom; const cr = ctaSec.getBoundingClientRect(); const pr = pricing.getBoundingClientRect();
        const inPricing = pr.top < innerHeight && pr.bottom > 0;
        mcta.classList.toggle('show', hb < 0 && cr.top > innerHeight * 0.9 && !nav.classList.contains('open') && !inPricing);
      }
      if (!RM) {
        const wp = prog(wall); wall.style.setProperty('--wp', clamp(wp / 0.7)); wall.style.setProperty('--wt', clamp((wp - 0.55) / 0.3));
        if (innerWidth > 980) studioState(prog(studio));
        if (!narrow()) {
          const cp = prog(caseS); const max = track.scrollWidth - innerWidth + 32;
          track.style.transform = `translate3d(${-cp * Math.max(0, max)}px,0,0)`; caseS.style.setProperty('--cp', cp);
          caseN.textContent = pad(Math.min(CASE.length, 1 + Math.floor(cp * CASE.length * 0.999))) + ' / ' + CASE.length;
        }
      }
    }
    // On phones the case counter follows the swipe.
    on(track, 'scroll', () => { if (!narrow()) return; const w = track.firstElementChild.offsetWidth + 12; caseN.textContent = pad(Math.min(CASE.length, 1 + Math.round(track.scrollLeft / w))) + ' / ' + CASE.length; }, { passive: true });
    const req = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
    on(window, 'scroll', req, { passive: true });
    let lastW = innerWidth;
    on(window, 'resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; sizeCase(); } req(); });
    on(window, 'load', () => { sizeCase(); req(); });
    sizeCase();
    studioState(RM ? 1 : 0);
    frame();

    return () => {
      cleanups.forEach((fn) => fn());
      root.classList.remove('lp-js');
    };
  }, []);

  // Keep the sticky bottom CTA out of the way while the menu is open.
  useEffect(() => {
    const nav = rootRef.current?.querySelector('.nav');
    nav?.classList.toggle('open', menuOpen);
  }, [menuOpen]);

  const copyMail = async () => {
    try { await navigator.clipboard.writeText(SALES_EMAIL); setCopied('Copied'); } catch { setCopied('Select it'); }
    setTimeout(() => setCopied(''), 1800);
  };

  const ultra = ULTRA_TIERS[ultraTier];
  const ultraPct = (ultraTier / (ULTRA_TIERS.length - 1)) * 100;
  // Discounts get their own colour (Cantaloupe pill, Midnight text: 7.9:1) so
  // they don't blend into the blue UI. Savings are first-month / first-year
  // facts; renewal prices are shown at checkout, not here.
  // Every price block has the same three rows so cards line up side by side:
  // price · savings pills (both on one line, row kept even when empty) ·
  // billing line.
  const priceBlock = (monthly, discount, monthlyOnly = false) => {
    const onAnnual = annual && !monthlyOnly && discount > 0;
    const yr1 = annualPrice(monthly, discount);
    return (
      <div className="pblock">
        <div className="price">
          <b className="amt">${onAnnual ? yr1 : monthly}</b>
          {onAnnual && <s className="was">${monthly}</s>}
          <span className="unit">/month</span>
        </div>
        <div className="deals">
          {onAnnual && <><span className="deal">Save {Math.round(discount * 100)}%</span><span className="save-amt">Save ${fmt((monthly - yr1) * 12)}/yr</span></>}
        </div>
        <div className="billed">
          {monthlyOnly ? 'Billed monthly · monthly plan only' : onAnnual ? `Billed $${fmt(yr1 * 12)}/year` : 'Billed monthly'}
        </div>
      </div>
    );
  };

  const bizPrice = (p) => (annual ? p.annual : p.monthly);
  const bizBlock = (p) => {
    const n = seats[p.key];
    const price = bizPrice(p);
    const pct = Math.round((1 - price / p.list) * 100);
    const months = annual ? 12 : 1;
    return (
      <div className="pblock">
        <div className="price">
          <b className="amt">${price}</b>
          <s className="was">${p.list}</s>
          <span className="unit">/seat/month</span>
        </div>
        <div className="deals">
          <span className="deal">Save {pct}%</span>
          <span className="save-amt">Save ${fmt((p.list - price) * n * months)}{annual ? '/yr' : ''}</span>
        </div>
        <div className="billed">
          {annual ? `Billed $${fmt(price * n * 12)}/year for ${n} seats` : `$${fmt(price * n)} for ${n} seats, billed monthly`}
        </div>
      </div>
    );
  };
  const setSeatCount = (p, v) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return;
    setSeats((s) => ({ ...s, [p.key]: Math.min(500, Math.max(p.minSeats, n)) }));
  };
  const maxSave = audience === 'business'
    ? Math.max(...BUSINESS_PLANS.map((p) => Math.round((1 - p.annual / p.list) * 100)))
    : Math.max(...ULTRA_TIERS.map((t) => Math.round(t.annualDiscount * 100)), ...PLANS.map((p) => Math.round(p.discount * 100)));

  const bizCta = (p) => {
    const { user: signedIn, sub, loading } = checkout;
    if (!signedIn) return { label: `Choose ${p.name}`, onClick: () => checkout.startTeam(p.key, { annual, seats: seats[p.key] }), primary: !!p.popular };
    if (sub?.team_role) return { label: 'Manage your team', onClick: checkout.openTeam, note: 'Your account already has a team seat' };
    const busy = loading === `team:${p.key}`;
    return { label: `Start ${p.name}`, onClick: () => checkout.startTeam(p.key, { annual, seats: seats[p.key] }), primary: !!p.popular, busy };
  };

  // What each plan's button does for this visitor: sign up, buy, upgrade,
  // downgrade, or manage (plus the pending-downgrade states the old /pricing
  // page handled).
  const planCta = (key, name) => {
    const { user: signedIn, sub, currentPlan, loading } = checkout;
    const busy = loading === key; // this card's checkout
    const portalBusy = loading === 'portal'; // only the Manage buttons wait on the portal
    const go = () => checkout.subscribe(key, { annual, ultraTier });
    if (!signedIn) return { label: `Choose ${name}`, onClick: go, primary: key === 'pro' };
    if (sub?.team_role) return { label: 'Manage your team', onClick: checkout.openTeam, note: 'Your account has a team seat' };
    const isCurrent = key === 'ultra' ? currentPlan.startsWith('ultra') : currentPlan === key;
    const pending = sub?.pending_plan;
    const end = formatPlanDate(sub?.current_period_end);
    if (isCurrent && pending) return { label: `Upgrade back to ${name}`, onClick: go, primary: true, busy, note: `${name} benefits active until ${end || 'the end of this billing period'}` };
    if (key === pending) return { label: 'Manage subscription', onClick: checkout.manage, busy: portalBusy, note: `Switching to ${name} on ${end || 'your next billing date'}` };
    if (isCurrent) {
      const cancelled = sub?.status === 'cancelled' || sub?.status === 'canceled';
      const cancelling = !cancelled && !!sub?.cancel_at_period_end;
      const renew = formatPlanDate(sub?.next_payment_date) || end;
      const note = cancelled ? `Cancelled. Access ends ${end}` : cancelling ? `Cancelled. Enjoy ${name} until ${end}` : renew ? `Your plan · renews ${renew}` : 'Your plan';
      return { label: 'Manage subscription', onClick: checkout.manage, busy: portalBusy, note, current: true };
    }
    const up = (PLAN_RANK[key] ?? 0) > (PLAN_RANK[currentPlan] ?? 0);
    return { label: `${up ? 'Upgrade to' : 'Downgrade to'} ${name}`, onClick: go, primary: up, busy };
  };
  const PlanButton = ({ k, name, cta }) => {
    const c = cta || planCta(k, name);
    return (
      <>
        <button type="button" className={'btn ' + (c.primary ? 'btn-primary' : 'btn-ghost')} onClick={c.onClick} disabled={c.busy} aria-busy={c.busy || undefined}>
          {c.busy ? 'One moment…' : c.label}{c.primary && !c.busy && <> <span className="arr">→</span></>}
        </button>
        {c.note && <p className={'plan-note' + (c.current ? ' cur' : '')}>{c.note}</p>}
      </>
    );
  };

  const lbId = lightbox ? lightbox.list[lightbox.i] : null;
  const navLinks = [['#studio', 'Product'], ['#work', 'Examples'], ['#pricing', 'Pricing'], ['#faq', 'FAQ']];

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="lp" ref={rootRef} onClick={onRootClick}>
      <div className="grain" aria-hidden="true" />
      <div className="progress" aria-hidden="true" />

      <header className="nav" id="top">
        <div className="wrap">
          <a href="#top" className="logo" aria-label="HyperBeing home"><b>HB</b>HyperBeing</a>
          <ul>
            {navLinks.map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}
          </ul>
          <div className="right">
            {!user && <Link className="signin" to="/login">Sign in</Link>}
            <Link className="btn btn-primary" to={startHref}>{startLabel} <span className="arr">→</span></Link>
            <button
              className="burger" type="button" aria-controls="sheet" aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen((o) => !o)}
            ><span /></button>
          </div>
        </div>
        <nav className="sheet" id="sheet" hidden={!menuOpen} aria-label="Mobile" onClick={(e) => { if (e.target.closest('a')) setMenuOpen(false); }}>
          {navLinks.map(([h, l]) => <a key={h} href={h}>{l}</a>)}
          {!user && <Link to="/login">Sign in</Link>}
          <Link className="btn btn-primary" to={startHref}>{startLabel} <span className="arr">→</span></Link>
        </nav>
      </header>

      <main>
        {/* HERO */}
        <section className="hero" data-nova="hero">
          <div className="lightfield" aria-hidden="true" />
          <canvas className="beams" aria-hidden="true" />
          <div className="wrap hero-in">
            <div className="nova-slot" data-nova-slot aria-hidden="true" />
            {/* The copy sits on its own soft shadow (.hero-copy::before) so the
                light field can stay bright at the edges without fighting the text. */}
            <div className="hero-copy">
              <span className="pill"><i />The AI employee for decks</span>
              <h1>Hire the AI that makes people ask <em className="how">how?</em></h1>
              <p className="lede">
                <span className="d-only">Brief it like a colleague: notes, numbers, old decks, half-formed ideas. HyperBeing reads it all, gets the whole picture and hands back a beautiful deck made for your brand. No templates. No hand-holding.</span>
                <span className="m-only">Brief it like a teammate. Get back a deck that looks like your brand.</span>
              </p>
              <div className="ctas">
                <Link className="btn btn-primary" to={startHref}>{user ? 'Open dashboard' : 'Hire it for free'} <span className="arr">→</span></Link>
                <a className="btn btn-ghost" href="#work">See its portfolio</a>
              </div>
              <p className="note"><b>{FREE_CREDITS} free credits</b> · no card, no interviews</p>
            </div>
            <div className="glass-row fan">
              <div className="gp l" style={{ '--d': 0 }}><span className="lab">Nova studio</span><button type="button" className="frame" data-full="s23" aria-label="Open slide: HyperBeing studio"><img src={thumb('s23')} alt={SLIDE_ALT.s23} width="640" height="357" /></button></div>
              <div className="gp c" style={{ '--d': 1 }}><span className="lab">Art direction</span><button type="button" className="frame" data-full="s06" aria-label="Open slide: Launched at 30,000 feet"><img src={full('s06')} alt={SLIDE_ALT.s06} width="1600" height="893" fetchpriority="high" /></button></div>
              <div className="gp r" style={{ '--d': 2 }}><span className="lab">Data storytelling</span><button type="button" className="frame" data-full="s20" aria-label="Open slide: Kestrel is outreaching us"><img src={thumb('s20')} alt={SLIDE_ALT.s20} width="640" height="362" /></button></div>
            </div>
          </div>
        </section>

        <div className="proof">
          <div className="wrap">
            <span>On the job for <b>brand teams</b></span>
            <span><b>Strategy</b> consultants</span>
            <span><b>Founders</b> &amp; investors</span>
            <span><b>Agencies</b> &amp; analysts</span>
            <span>Delivers <b>.pptx · PDF · PNG</b></span>
          </div>
        </div>

        {/* MARQUEE */}
        <section className="marquee" aria-labelledby="mq-h" data-nova="marquee">
          <div className="wrap head">
            <div style={{ display: 'grid', gap: 18 }}>
              <span className="eyebrow">The portfolio</span>
              <h2 id="mq-h">Not one template<br />in the <em>building.</em></h2>
            </div>
            <p className="lede" style={{ maxWidth: '40ch' }}>Every frame on this page is real work by HyperBeing. No mockups, no stock decks. Tap any one to see it full size.</p>
          </div>
          <div className="rows">
            {[ALL.filter((_, i) => i % 2 === 0), ALL.filter((_, i) => i % 2 === 1)].map((ids, r) => (
              <div key={r} className={'row' + (r ? ' rev' : '')} style={{ '--dur': (r ? 95 : 85) + 's' }}>
                {[...ids, ...ids].map((id, k) => {
                  const dup = k >= ids.length;
                  return (
                    <button key={k} type="button" data-full={id} tabIndex={dup ? -1 : undefined} aria-hidden={dup || undefined} aria-label={`Open slide: ${SLIDE_ALT[id]}`}>
                      <img loading="lazy" decoding="async" src={thumb(id)} alt={dup ? '' : SLIDE_ALT[id]} width="640" height="357" />
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </section>

        {/* WALL */}
        <section className="wall" aria-label="A wall of HyperBeing slides" data-nova="wall">
          <div className="stick">
            <div className="grid">
              {WALL.map((id) => <img key={id} loading="lazy" decoding="async" src={thumb(id)} alt="" width="640" height="357" />)}
            </div>
            <div className="vign" />
            <div className="over"><div>
              <h2>Templates just got <em>fired.</em></h2>
              <p>Your new hire designs every slide from scratch around its argument: the light, the layout, the data and the type.</p>
            </div></div>
          </div>
        </section>

        {/* RAMBLE */}
        <section className="sec ramble" id="ramble" aria-labelledby="rb-h" data-nova="ramble">
          <div className="wrap rb">
            <div className="copy rv">
              <span className="eyebrow">Brief it like a colleague</span>
              <h2 id="rb-h">Don't write a brief. <em>Just talk.</em></h2>
              <p className="lede">Hit the mic and brief it the way you'd brief a teammate over coffee: half-formed ideas, the numbers you remember, the vibe you're after. Your words land on the page while you're still talking. Drop in whatever files you have, hit go, and go grab that coffee.</p>
              <ol className="rb-steps">
                <li><b>01</b><span><strong>Open the mic.</strong> Words stream in as you speak.</span></li>
                <li><b>02</b><span><strong>Drop your files.</strong> Old decks, PDFs, spreadsheets, logos.</span></li>
                <li><b>03</b><span><strong>Consider it handled.</strong> A designed deck, built from your ramble.</span></li>
              </ol>
              <p className="rb-priv">Speech is turned into text on your own device with open-source Whisper. Your audio never leaves it.</p>
            </div>
            <RambleDemo />
          </div>
        </section>

        {/* STUDIO */}
        <section className="studio" id="studio" aria-labelledby="st-h" data-nova="studio">
          <div className="stick">
            <div className="wrap">
              <div>
                <span className="eyebrow">A day on the job</span>
                <h2 id="st-h" style={{ marginTop: 20, fontSize: 'clamp(32px,4.4vw,60px)' }}>You brief it. <em>It ships.</em></h2>
                <ol className="steps" id="steps">
                  <li className="on"><b>01 · Brief</b><span>Hand over the whole messy thing, or just say it out loud: notes, numbers, PDFs, the angle you want.</span></li>
                  <li><b>02 · Plan</b><span>It reads every word, then comes back with a slide plan built around your argument. Like your best hire would.</span></li>
                  <li><b>03 · Compose</b><span>Every slide is art-directed on its own, all at once, with real, editable text and charts.</span></li>
                  <li><b>04 · Export</b><span>PowerPoint, PDF or PNG, on your desk. You take the applause.</span></li>
                </ol>
              </div>
              <div className="app" aria-label="HyperBeing studio, building a seed deck">
                <div className="app-bar"><i /><i /><i /><span className="title">hyperbeing.co / studio / seed-pitch</span><span className="live">Nova online</span></div>
                <div className="app-body">
                  <div className="app-side">
                    <div className="prompt" id="prompt"><span id="ptext" /><span className="cur" /></div>
                    <div className="plan" id="plan">
                      <div className="lbl"><span>Slide plan</span><span id="pcount">0 / 6</span></div>
                      {STUDIO_SLIDES.map(([, t], i) => <div key={t} className="it"><em>{pad(i + 1)}</em>{t}</div>)}
                    </div>
                  </div>
                  <div className="app-main">
                    <div className="canvas" id="canvas">
                      <div className="empty">Awaiting slide plan</div>
                      {STUDIO_SLIDES.map(([id]) => <img key={id} src={full(id)} alt={SLIDE_ALT[id]} loading="lazy" width="1600" height="893" />)}
                      <div className="scan" />
                    </div>
                    <div className="strip" id="strip">
                      {STUDIO_SLIDES.map(([id]) => <div key={id}><img src={thumb(id)} alt="" loading="lazy" width="640" height="357" /></div>)}
                    </div>
                    <div className="export" id="export"><span>seed_pitch.pptx · <span className="timer" id="timer">0:00</span></span><span className="x">Export →</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* CASE */}
        <section className="case" id="work" aria-labelledby="case-h" data-nova="work">
          <div className="stick">
            <div className="wrap head">
              <div style={{ display: 'grid', gap: 18 }}>
                <span className="eyebrow">Case · FMCG campaign pitch</span>
                <h2 id="case-h" style={{ fontSize: 'clamp(32px,4.8vw,66px)' }}>A whole campaign,<br /><em>pitched in pictures.</em></h2>
              </div>
              <div className="meta"><b id="case-n">01 / {CASE.length}</b>A noodle launch told as a flight. One brief in, twelve slides out.</div>
            </div>
            <div className="track" id="track">
              {CASE.map(([id, c], i) => (
                <figure key={id}>
                  <button type="button" data-full={id} aria-label={`Open slide ${i + 1}: ${c}`}>
                    <img loading="lazy" decoding="async" src={full(id)} alt={SLIDE_ALT[id]} width="1600" height="893" />
                  </button>
                  <figcaption><b>{pad(i + 1)}</b>{c}</figcaption>
                </figure>
              ))}
            </div>
            <div className="wrap"><div className="bar"><i /></div><span className="swipe">Swipe to see all {CASE.length} →</span></div>
          </div>
        </section>

        {/* RANGE */}
        <section className="sec" aria-labelledby="range-h" data-nova="range">
          <div className="wrap">
            <div className="sec-head rv">
              <span className="eyebrow">Reads the room</span>
              <h2 id="range-h">One hire. <em>Every register.</em></h2>
              <p className="lede">A board update and a launch party shouldn't look alike. HyperBeing reads your industry and your audience before it designs a thing, so your fintech deck and your fashion deck come out nothing alike.</p>
            </div>
            <div className="tabs" role="tablist">
              {Object.keys(RANGE).map((k, i) => (
                <button
                  key={k} type="button" role="tab" id={'tab-' + i} aria-selected={k === rangeKey}
                  onClick={(e) => { setRangeKey(k); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }}
                >{k}</button>
              ))}
            </div>
            <div className="bento" role="tabpanel" aria-labelledby={'tab-' + Object.keys(RANGE).indexOf(rangeKey)} key={rangeKey}>
              {RANGE[rangeKey].ids.map((id, i) => (
                <button key={id} type="button" data-full={id} style={{ '--i': i }} aria-label={`Open slide: ${SLIDE_ALT[id]}`}>
                  <img loading="lazy" decoding="async" src={i === 0 ? full(id) : thumb(id)} alt={SLIDE_ALT[id]} />
                </button>
              ))}
            </div>
            <p className="range-note">{RANGE[rangeKey].note}</p>
          </div>
        </section>

        {/* BEFORE / AFTER */}
        <section className="sec" style={{ paddingTop: 0 }} aria-labelledby="ba-h" data-nova="compare">
          <div className="wrap ba">
            <div className="copy rv">
              <span className="eyebrow">Same data. Different outcome.</span>
              <h2 id="ba-h" style={{ fontSize: 'clamp(32px,4.4vw,60px)' }}>Drag the line. <em>Feel the difference.</em></h2>
              <p className="lede">Left: the slide most teams ship at 1 a.m. Right: what HyperBeing made from the exact same facts.</p>
              <ul>
                <li>Numbers kept exact. 2,916 towns stays 2,916.</li>
                <li>The headline argues a point instead of naming a topic.</li>
                <li>Every chart, photo and callout is composed for that one slide.</li>
              </ul>
            </div>
            <div className="compare rv" id="compare">
              <img className="after" src={full('s20')} alt="HyperBeing slide: Kestrel is outreaching us town by town, with map, bar chart and retail photos" loading="lazy" width="1600" height="905" />
              <div className="before" aria-hidden="true">
                <div className="t">Competitive Landscape - Rural Coverage</div>
                <ul>
                  <li>Kestrel covers 2,916 towns vs our 874</li>
                  <li>Kestrel distributors: 11,240 vs 3,180</li>
                  <li>Outlet reach in target towns: 98,450 vs 27,630</li>
                  <li>Gap is measurable - need to act in 2026</li>
                </ul>
                <div className="clip">📊</div>
                <div className="foot">Confidential · Slide 7</div>
              </div>
              <div className="handle" />
              <span className="lab l">Template</span><span className="lab r">HyperBeing</span>
              <input type="range" min="0" max="100" defaultValue="50" id="cut" aria-label="Compare template slide and HyperBeing slide" />
            </div>
          </div>
        </section>

        {/* NUMBERS */}
        <section className="numbers" aria-labelledby="num-h" data-nova="numbers">
          <canvas className="beams" aria-hidden="true" />
          <div className="wrap">
            <div className="top rv">
              <h2 id="num-h">Your evenings,<br /><i>back.</i></h2>
              <p>What changes when you delegate the deck instead of pushing boxes around a template.</p>
            </div>
            <div className="nums rv">
              <div><b data-count="4" data-suffix="h">4<small>h</small></b><span>The average professional spends this long building one deck.</span></div>
              <div><b>2:47</b><span>From brief to an export-ready 12-slide deck in our generation log.</span></div>
              <div><b data-count="6">6</b><span>Slides building in parallel on Pro. Unlimited on Ultra.</span></div>
              <div><b data-count="0">0</b><span>Templates. Every slide is designed for its own argument.</span></div>
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section className="sec" aria-labelledby="ft-h" data-nova="features">
          <div className="wrap">
            <div className="sec-head rv">
              <span className="eyebrow">The job description</span>
              <h2 id="ft-h">Everything you'd want <em>in a hire.</em></h2>
            </div>
            <div className="feats rv">
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 16 5-5 4 4 3-3 6 6" /><circle cx="16" cy="9" r="1.6" /></svg></div><h3>A designer's eye</h3><p>Each slide gets its own generated imagery, composed around that slide's argument, with real text, charts and shapes on top.</p></div>
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h13" /></svg></div><h3>Gets the whole context</h3><p>It reads your entire brief, PDFs, spreadsheets and old decks before it writes a word. Your details, numbers and story make it to the slides.</p></div>
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="m13 7 4 4" /></svg></div><h3>Takes feedback well</h3><p>Click any text to change it, or tell it what to rework in plain words. No ego, no attitude, and every version is kept.</p></div>
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg></div><h3>Learns your brand <small>SOON</small></h3><p>Hand over your brand kit once. Every deck after that stays on brand without a reminder.</p></div>
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg></div><h3>Delivers in your format</h3><p>Native PowerPoint with editable text boxes and charts, plus PDF and PNG. Exporting is always free.</p></div>
              <div className="feat"><div className="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z" /></svg></div><h3>Ready for the whole team</h3><p>SSO, audit logs, team workspaces and volume pricing on higher tiers.</p></div>
            </div>
          </div>
        </section>

        {/* PRICING */}
        <section className="sec" id="pricing" style={{ paddingTop: 0 }} aria-labelledby="pr-h" data-nova="pricing">
          <div className="wrap">
            <div className="sec-head rv">
              <span className="eyebrow">Pricing</span>
              <h2 id="pr-h">Hire it by the month. <em>Skip the recruiting.</em></h2>
              <p className="lede">No job posts, no onboarding, no notice period. Plans for one person or a whole team, and every one includes AI image generation, PowerPoint and PDF export and the full art-direction engine.</p>
            </div>
            <div className="pr-ctrl">
              <div className="bill aud" role="group" aria-label="Who is it for">
                <button type="button" aria-pressed={audience === 'individual'} onClick={() => setAudience('individual')}>Individual</button>
                <button type="button" aria-pressed={audience === 'business'} onClick={() => setAudience('business')}>Business</button>
              </div>
              <div className="bill" role="group" aria-label="Billing period">
                <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)}>Monthly</button>
                <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)}>Annual</button>
                <span className="deal">Save up to {maxSave}%</span>
              </div>
            </div>
            {checkout.notice && (
              <p className={'plan-notice ' + checkout.notice.tone} role={checkout.notice.tone === 'error' ? 'alert' : 'status'}>
                {checkout.notice.text}
                <button type="button" aria-label="Dismiss" onClick={() => checkout.setNotice(null)}>×</button>
              </p>
            )}
            {audience === 'individual' ? (
              <>
                <div className="plans">
                  {PLANS.map((p) => (
                    <div key={p.key} className={'plan-c' + (p.popular ? ' pop' : '')} data-plan={p.key}>
                      {p.popular && <span className="badge">Most popular</span>}
                      <div><h3>{p.name}</h3><p className="for">{p.for}</p></div>
                      {priceBlock(p.monthly, p.discount, p.monthlyOnly)}
                      <div className="credits">✦ {fmt(p.credits)} credits / month</div>
                      <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                      <div className="decks">About {Math.floor(p.credits / CREDITS_PER_DECK)} five-slide decks a month</div>
                      <PlanButton k={p.key} name={p.name} />
                    </div>
                  ))}
                  <div className="plan-c ultra" data-plan="ultra">
                    <span className="badge alt">Best value</span>
                    <div><h3>Ultra <span className="tier">Ultra {ultraTier + 1}</span></h3><p className="for">For power users. Pick your credit level.</p></div>
                    {priceBlock(ultra.price, ultra.annualDiscount)}
                    {/* Same credit slider as the pricing page, restyled for the dark stage. */}
                    <div className="ultra-slide">
                      <div className="ucount">
                        <label htmlFor="ultra-credits" className="lbl">Credits per month</label>
                        <b>{fmt(ultra.credits)}</b>
                      </div>
                      <input
                        id="ultra-credits" type="range" min={0} max={ULTRA_TIERS.length - 1} step={1}
                        value={ultraTier} onChange={(e) => setUltraTier(Number(e.target.value))}
                        aria-valuetext={`Ultra ${ultraTier + 1}, ${fmt(ultra.credits)} credits`}
                        style={{ '--fill': ultraPct + '%' }}
                      />
                      <div className="ticks">
                        {ULTRA_TIERS.map((t, idx) => (
                          <button key={t.credits} type="button" className={idx === ultraTier ? 'on' : ''} onClick={() => setUltraTier(idx)}>
                            Ultra {idx + 1}
                          </button>
                        ))}
                      </div>
                      <p className="hint">{Math.round(ultra.annualDiscount * 100)}% off on annual. More credits, bigger discount.</p>
                    </div>
                    <ul>{ULTRA_FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
                    <div className="decks">About {Math.floor(ultra.credits / CREDITS_PER_DECK)} five-slide decks a month</div>
                    <PlanButton k="ultra" name={`Ultra ${ultraTier + 1}`} />
                  </div>
                </div>
                <div className="ent">
                  <p><b>Buying for a team?</b> Per-seat plans with their own logins, invites and one invoice for everyone.</p>
                  <button type="button" className="btn btn-ghost" onClick={() => setAudience('business')}>See Business plans <span className="arr">→</span></button>
                </div>
              </>
            ) : (
              <div className="plans biz">
                {BUSINESS_PLANS.map((p) => (
                  <div key={p.key} className={'plan-c' + (p.popular ? ' pop' : '')} data-plan={p.key}>
                    {p.popular && <span className="badge">Most popular</span>}
                    <div><h3>{p.name}</h3><p className="for">{p.for}</p></div>
                    {bizBlock(p)}
                    <div className="seats">
                      <label className="lbl" htmlFor={`seats-${p.key}`}>Seats</label>
                      <div className="stepper">
                        <button type="button" aria-label={`Remove a ${p.name} seat`} onClick={() => setSeatCount(p, seats[p.key] - 1)} disabled={seats[p.key] <= p.minSeats}>−</button>
                        <input
                          id={`seats-${p.key}`} type="number" inputMode="numeric" min={p.minSeats} max={500}
                          value={seats[p.key]} onChange={(e) => setSeatCount(p, e.target.value)}
                        />
                        <button type="button" aria-label={`Add a ${p.name} seat`} onClick={() => setSeatCount(p, seats[p.key] + 1)} disabled={seats[p.key] >= 500}>+</button>
                      </div>
                      <span className="hint">Minimum {p.minSeats} seats</span>
                    </div>
                    <div className="credits">✦ {fmt(p.credits)} credits / seat / month</div>
                    <ul>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                    <div className="decks">About {Math.floor(p.credits / CREDITS_PER_DECK)} five-slide decks per person a month</div>
                    <PlanButton k={p.key} name={p.name} cta={bizCta(p)} />
                  </div>
                ))}
                <div className="plan-c ent-c" data-plan="enterprise">
                  <div><h3>Enterprise</h3><p className="for">For organizations with custom needs</p></div>
                  <div className="pblock">
                    <div className="price"><b className="amt">Custom</b></div>
                    <div className="deals" />
                    <div className="billed">Tailored to you</div>
                  </div>
                  <ul>{ENTERPRISE_FEATURES.map((f) => <li key={f}>{f}</li>)}</ul>
                  <div className="decks">Volume pricing for large teams</div>
                  <div className="ent-btns">
                    <a className="btn btn-primary" href={`mailto:${SALES_EMAIL}?subject=${encodeURIComponent('HyperBeing Enterprise')}`}>Contact sales <span className="arr">→</span></a>
                    <a className="btn btn-ghost" href="#faq">Learn more</a>
                  </div>
                  <div className="mail"><code>{SALES_EMAIL}</code><button type="button" className="copybtn" onClick={copyMail}>{copied || 'Copy'}</button></div>
                </div>
              </div>
            )}
            <p className="free">New accounts get <b>{FREE_CREDITS} free credits</b>. No card required.</p>
          </div>
        </section>

        {/* FAQ */}
        <section className="sec" id="faq" style={{ paddingTop: 0 }} aria-labelledby="faq-h" data-nova="faq">
          <div className="wrap faq">
            <div className="rv" style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
              <span className="eyebrow">FAQ</span>
              <h2 id="faq-h" style={{ fontSize: 'clamp(32px,4.4vw,60px)' }}>Questions, <em>answered.</em></h2>
            </div>
            <div className="rv">
              {FAQ.map(({ q, a }) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </div>
          </div>
          <script
            type="application/ld+json"
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'FAQPage',
              mainEntity: FAQ.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
            }) }}
          />
        </section>

        {/* CTA */}
        <section className="cta" aria-labelledby="cta-h" data-nova="cta">
          <canvas className="beams" aria-hidden="true" />
          <div className="wrap">
            <span className="eyebrow">Now hiring</span>
            <h2 id="cta-h" style={{ marginTop: 22 }}>Stop making decks.<br /><em>Start delegating them.</em></h2>
            <p>Hand your next deck to an AI that gets the whole picture. No design skills, no templates, no all-nighters. Just your ideas, made impossible to ignore.</p>
            <div className="ctas">
              <Link className="btn btn-primary" to={startHref}>{user ? 'Open dashboard' : 'Hire HyperBeing free'} <span className="arr">→</span></Link>
              <a className="btn btn-ghost" href="#pricing">Compare plans</a>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap">
          <div><a href="#top" className="logo"><b>HB</b>HyperBeing</a><p style={{ margin: '14px 0 0', maxWidth: '32ch' }}>The AI employee that builds your decks, beautifully.</p></div>
          <div><h4>Product</h4><ul><li><a href="#studio">How it works</a></li><li><a href="#work">Examples</a></li><li><a href="#pricing">Pricing</a></li></ul></div>
          <div><h4>Use cases</h4><ul><li><Link to="/services/marketing-decks">Marketing decks</Link></li><li><Link to="/services/consulting-decks">Consulting decks</Link></li></ul></div>
          <div><h4>Legal</h4><ul><li><Link to="/privacy">Privacy</Link></li><li><Link to="/terms">Terms</Link></li></ul></div>
          <div className="copy">© {new Date().getFullYear()} HyperBeing. All rights reserved.</div>
        </div>
      </footer>

      <div className="mcta" id="mcta"><Link className="btn btn-primary" to={startHref}>{user ? 'Open dashboard' : 'Hire it for free'} <span className="arr">→</span></Link></div>

      <LandingNova rootRef={rootRef} startHref={startHref} signedIn={!!user} />

      {checkout.downgrade && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div className="lp-modal" role="dialog" aria-modal="true" aria-labelledby="dg-h" onClick={(e) => { if (e.target === e.currentTarget) checkout.setDowngrade(null); }}>
          <div className="lp-modal-card">
            <h3 id="dg-h">Downgrade scheduled</h3>
            <p>
              Your <b>{checkout.downgrade.fromPlan}</b> plan stays fully active until <b>{formatPlanDate(checkout.downgrade.periodEnd)}</b>.
              On that date you switch to <b>{checkout.downgrade.pendingPlan}</b>. You keep every credit you have until then.
            </p>
            {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
            <button type="button" className="btn btn-primary" autoFocus onClick={() => checkout.setDowngrade(null)}>Got it</button>
          </div>
        </div>
      )}

      {lightbox && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div
          className="lb" role="dialog" aria-modal="true" aria-label="Slide viewer"
          onClick={(e) => { if (e.target === e.currentTarget) closeLightbox(); }}
          onTouchStart={(e) => { e.currentTarget.dataset.tx = e.touches[0].clientX; }}
          onTouchEnd={(e) => { const tx = +e.currentTarget.dataset.tx; const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) stepLightbox(dx < 0 ? 1 : -1); }}
        >
          <img src={full(lbId)} alt={SLIDE_ALT[lbId] || 'HyperBeing slide'} />
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <button type="button" className="close" aria-label="Close" onClick={closeLightbox} autoFocus>✕</button>
          <button type="button" className="prev" aria-label="Previous slide" onClick={() => stepLightbox(-1)}>←</button>
          <button type="button" className="next" aria-label="Next slide" onClick={() => stepLightbox(1)}>→</button>
          <span className="count">{lightbox.i + 1} / {lightbox.list.length}</span>
        </div>
      )}
    </div>
  );
}
