// Drives the five Onyx Model scenes from the page's scroll. Loaded by the
// loader in sections/onyx/base.html after the first paint, and only when the
// visitor has not asked for less motion or saved data.
//
// Each scene (<section class="ox" data-scene="…">) is several screens tall
// with a stage that stays put while it plays. Its scroll (p, 0 to 1) holds two
// parts (timeline.js): the city's story first (q, 0 to 1 over its share), then
// the app's guided walkthrough on a 3D phone. This file:
// - fades the words in and out (data-in / data-out / data-back="from,to", in
//   story progress q, or in scene progress p when the element has data-p),
// - runs the scene's own bits (the Problem's panels, How it works' signals),
// - lights the walkthrough's steps (.ox-guide li[data-at], shares of the
//   recording) and scrubs the recording to the scroll,
// - and, once the city has loaded, draws it in the scene on screen. One canvas
//   (one WebGL context) moves from scene to scene. Until the city is ready, or
//   if WebGL fails, the two stills cross-fade and a flat phone shows the
//   recording's poster.
//
// Nothing moves on its own: it draws only while the scroll moves the story.

import { STORY, phoneAt, PHONE } from './timeline.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const span = (p, a, b) => clamp((p - a) / (b - a));
const pair = (s) => (s ? s.split(',').map(Number) : null);

const phone = matchMedia('(pointer: coarse)').matches;
const minGap = phone ? 1000 / 30 : 0; // phones: at most 30 frames a second

let world = null, worldLoading = null, glCanvas = null, onStage = null;
let SIGNAL_AT = null, globe = null;

export function mount(roots) {
  const scenes = roots.map((root) => ({
    root,
    name: root.dataset.scene,
    stage: root.querySelector('.ox-stage'),
    slot: root.querySelector('.ox-slot'),
    poster: root.querySelector('.ox-app img'),
    videoSrc: root.dataset.video,
    video: null,
    steps: [...root.querySelectorAll('.ox-guide li[data-at]')].map((el) => ({ el, at: Number(el.dataset.at) })),
    fades: [...root.querySelectorAll('[data-in],[data-out],[data-back]')].map((el) => ({
      el, in: pair(el.dataset.in), out: pair(el.dataset.out), back: pair(el.dataset.back), byP: el.hasAttribute('data-p'),
    })),
    shown: 0,
    target: 0,
  }));

  const progress = (s) => {
    const r = s.root.getBoundingClientRect();
    const room = r.height - s.stage.clientHeight;
    return room > 0 ? clamp(-r.top / room) : 0;
  };
  const storyOf = (s, p) => Math.min(1, p / (STORY[s.name] || 1));
  const onScreen = (s) => {
    const r = s.root.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight;
  };

  // The city loads when the first scene is near (the hero is, at once); each
  // scene's recording loads when that scene is near, and only with the city.
  const near = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      loadWorld();
      const s = scenes.find((x) => x.root === e.target);
      if (s) s.near = true;
      if (world) loadVideo(s);
    }
  }, { rootMargin: '60% 0px' });
  scenes.forEach((s) => near.observe(s.root));

  function loadWorld() {
    if (worldLoading) return;
    worldLoading = Promise.all([
      import('./world.js'),
      fetch('/assets/onyx/houston.json').then((r) => r.json()),
    ]).then(([mod, data]) => {
      SIGNAL_AT = mod.signalAt;
      glCanvas = document.createElement('canvas');
      glCanvas.className = 'ox-canvas';
      glCanvas.setAttribute('aria-hidden', 'true');
      world = mod.createWorld(glCanvas, data, { maxPixelRatio: phone ? 1.5 : 1.75 });
      scenes.filter((s) => s.near).forEach(loadVideo);
      kick(true);
    }).catch(() => { world = null; });
  }

  function loadVideo(s) {
    if (!s || s.video || !s.videoSrc) return;
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.src = s.videoSrc;
    v.addEventListener('loadeddata', () => { s.ready = true; kick(true); });
    v.addEventListener('seeked', () => { s.drawn = -1; kick(true); });
    s.video = v;
  }

  // The scene's recording follows the scroll. Going forward it plays (faster
  // the further behind it is), so the app moves smoothly instead of stepping
  // frame by frame; going back, or jumping far, it seeks.
  function scrub(s, t) {
    const v = s.video;
    if (!v || !s.ready || !v.duration) return;
    if (t < 0) { if (!v.paused) v.pause(); return; }
    const at = t * (v.duration - 0.05), d = at - v.currentTime;
    if (d > 0.04 && d < 3) {
      v.playbackRate = Math.min(4, Math.max(0.5, d * 2));
      if (v.paused) v.play().catch(() => {});
    } else if (d > -0.3 && d <= 0.04) {
      if (!v.paused) v.pause();
    } else {
      if (!v.paused) v.pause();
      if (!v.seeking) v.currentTime = at;
    }
  }

  // The scene that holds the screen gets the canvas.
  function place(s) {
    if (!world || onStage === s) return;
    if (onStage) onStage.root.classList.remove('ox-gl');
    s.slot.appendChild(glCanvas);
    world.resize(s.stage.clientWidth, s.stage.clientHeight);
    s.root.classList.add('ox-gl');
    onStage = s;
  }

  let raf = 0, last = 0, force = false;
  function frame(now) {
    raf = 0;
    if (now - last < minGap) { raf = requestAnimationFrame(frame); return; }
    last = now;
    let moving = false, best = null, bestArea = 0;
    for (const s of scenes) {
      if (!onScreen(s)) continue;
      const r = s.stage.getBoundingClientRect();
      const area = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (area > bestArea) { bestArea = area; best = s; }
      const before = s.shown;
      s.shown += (s.target - s.shown) * 0.1;
      if (Math.abs(s.target - s.shown) < 0.0005) s.shown = s.target;
      if (s.shown !== s.target) moving = true;
      if (s.shown === before && !force) continue;
      paint(s);
    }
    for (const s of scenes) if (s !== best && s.video && !s.video.paused) s.video.pause();
    if (best && world) {
      const changed = onStage !== best;
      const playing = !!(best.video && !best.video.paused);
      if (playing) moving = true;
      place(best);
      if (changed || force || playing || best.shown !== best.drawn) {
        const p = best.shown, t = phoneAt(best.name, p);
        scrub(best, t);
        const media = best.ready ? best.video : best.poster && best.poster.complete && best.poster.naturalWidth ? best.poster : null;
        world.draw(best.name, storyOf(best, p), p, media);
        best.drawn = p;
        follow(best);
      }
    }
    force = false;
    if (moving) raf = requestAnimationFrame(frame);
  }

  function paint(s) {
    const p = s.shown, q = storyOf(s, p);
    s.root.style.setProperty('--ox-p', p.toFixed(4));
    s.root.style.setProperty('--ox-q', q.toFixed(4));
    for (const f of s.fades) {
      const x = f.byP ? p : q;
      let o = 1;
      if (f.in) o = Math.min(o, span(x, f.in[0], f.in[1]));
      if (f.out) o = Math.min(o, 1 - span(x, f.out[0], f.out[1]));
      if (f.back) o = Math.max(o, span(x, f.back[0], f.back[1]));
      f.el.style.opacity = o.toFixed(3);
      f.el.style.visibility = o < 0.02 ? 'hidden' : 'visible';
    }
    // The walkthrough: the phone is up between its rise and its fall.
    const w = PHONE[s.name], t = phoneAt(s.name, p);
    s.root.classList.toggle('ox-phone-on', !!w && p > w[0] + 0.04 && p < w[1] - (w[1] < 1 ? 0.04 : -1));
    let now = -1;
    s.steps.forEach((st, i) => { if (t >= st.at) now = i; });
    s.steps.forEach((st, i) => {
      st.el.classList.toggle('ox-now', i === now);
      st.el.classList.toggle('ox-done', i < now);
    });
    const own = OWN[s.name];
    if (own) own(s, q);
  }

  // Words pinned to places in the city (the plan's stops).
  function follow(s) {
    const cards = s.root.querySelectorAll('.ox-card');
    if (!cards.length) return;
    const spots = world.anchors();
    cards.forEach((card, i) => {
      const a = spots[i];
      if (!a) return;
      card.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px)`;
      card.classList.toggle('ox-on', a.shown && a.front);
    });
  }

  function kick(all) {
    for (const s of scenes) s.target = progress(s);
    if (all) force = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  addEventListener('scroll', () => kick(false), { passive: true });
  addEventListener('resize', () => {
    if (world && onStage) world.resize(onStage.stage.clientWidth, onStage.stage.clientHeight);
    kick(true);
  });
  for (const s of scenes) { s.target = s.shown = progress(s); paint(s); }
  kick(true);
}

// Each scene's own bits, at the city story's progress q.
const OWN = {
  // The five ways people look for a plan float in, gather into one stack, and
  // become one Ask NAVI bar.
  problem(s, p) {
    const panels = s.root.querySelectorAll('.ox-panel');
    const wide = s.stage.clientWidth, k = Math.min(1, wide / 1100);
    const SPOT = [[-330, -150, -5], [300, -175, 4], [-260, 95, 3], [345, 85, -4], [10, -20, 2]];
    const gather = span(p, 0.3, 0.52), merge = span(p, 0.54, 0.64);
    let seen = 0;
    panels.forEach((el, i) => {
      const inT = span(p, 0.1 + i * 0.035, 0.15 + i * 0.035);
      if (inT > 0.5) seen++;
      const [x, y, r] = SPOT[i];
      const narrow = wide < 700;
      const ex = x * k * (narrow ? 0.7 : 1) * (1 - gather), ey = (y * (narrow ? 1.35 : 1)) * k * (1 - gather) + (i - 2) * 9 * gather;
      const sc = (0.96 + 0.04 * inT) * (1 - 0.08 * merge);
      el.style.transform = `translate(-50%, -50%) translate(${ex.toFixed(1)}px, ${(ey + 10 * (1 - inT)).toFixed(1)}px) rotate(${(r * (1 - gather)).toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      el.style.opacity = (inT * (1 - merge)).toFixed(3);
    });
    const tabs = merge > 0.5 ? 1 : Math.max(1, seen);
    const secs = 4 + Math.round(span(p, 0.1, 0.52) * 43);
    const t = s.root.querySelector('[data-time]'), n = s.root.querySelector('[data-tabs]'), wd = s.root.querySelector('[data-tabword]');
    if (t) t.textContent = `0:${String(secs).padStart(2, '0')}`;
    if (n) n.textContent = String(tabs);
    if (wd) wd.textContent = tabs === 1 ? 'tab' : 'tabs';
  },
  // The six signals take turns; the one whose layer shows is lit.
  how(s, p) {
    const at = SIGNAL_AT ? SIGNAL_AT(p) : Math.min(5, Math.floor(span(p, 0.1, 0.76) * 6) - (p < 0.1 ? 1 : 0));
    const done = p >= 0.76;
    s.root.querySelectorAll('.ox-sig').forEach((el, i) => {
      el.classList.toggle('ox-now', i === at);
      el.classList.toggle('ox-done', done || (at >= 0 && i < at));
    });
  },
  // The camera's rise ends on the night globe.
  final(s, p) {
    const c = s.root.querySelector('.ox-globe');
    if (!c) return;
    const t = span(p, 0.6, 0.84);
    s.root.style.setProperty('--ox-globe', t.toFixed(3));
    if (t > 0 || c.dataset.drawn !== '0') {
      if (!globe) globe = import('./globe.js');
      globe.then((m) => m.drawGlobe(c, span(p, 0.6, 1)));
      c.dataset.drawn = t > 0 ? '1' : '0';
    }
  },
};
