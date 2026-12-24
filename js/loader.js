import { createStage, pixelRatio, textField } from './gl.js';
import { DISPLAY } from './fit.js';

const LOAD_TIME = 1.3;   // shortest time (s) the loading line may take
const TIMEOUT = 12000;   // stop waiting for slow images after this (ms)
const REACH = 12;        // room around the wordmark for the line to swell into (px)

// Everything after the line is full, in seconds. `step` is the delay per card, counted from the middle.
const SHOW = {
  morph: [0, 0.85],
  rise: [0.95, 1.4],
  light: [1.15, 1.5],
  open: { at: 1.22, step: 0.06, time: 0.6 },
  spread: [1.22, 2.5],
  relax: 1.0,
  drop: { at: 2.4, step: 0.05, time: 0.62 },
  gather: { at: 2.66, step: 0.025, time: 0.62 },
  title: 2.78,
  end: 3.75,
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const span = (t, [a, b]) => clamp((t - a) / (b - a));
const outCubic = (t) => 1 - (1 - t) ** 3;
const inOutSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const inOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const staged = ({ at, step, time }, n, t) => clamp((t - at - n * step) / time);

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/**
 * A line loads, melts into the wordmark, posters open out from the portrait in a row,
 * then everything falls in a V and slides behind the portrait in its place on the page.
 */
export async function runLoader({ root, hero, portrait, movies, fonts, calm }) {
  const canvas = root.querySelector('.loader__canvas');
  const bar = root.querySelector('.loader__bar');
  const page = document.documentElement;
  const stage = calm ? null : createStage(canvas, ['sheet', 'mark']);
  if (!stage) root.classList.add('is-plain');

  // Real progress: every poster, the portrait and the font each count as one step.
  const posters = movies.filter((movie) => movie.posterSmall);
  const total = posters.length + 2;
  let settled = 0;
  let photo = null;
  let field = null;
  const settle = () => { settled += 1; };
  const textures = posters.map(() => null);

  posters.forEach((movie, i) => {
    loadImage(movie.posterSmall)
      .then((img) => { textures[i] = stage?.texture(img) ?? null; })
      .catch((error) => console.warn(`Poster skipped: ${movie.title}`, error))
      .finally(settle);
  });
  portrait.decode().then(() => { photo = stage?.texture(portrait) ?? null; }).catch(console.warn).finally(settle);
  const blank = document.createElement('canvas');
  blank.width = blank.height = 1;
  const empty = stage?.texture(blank);

  function buildMark() {
    if (field) stage.drop(field);
    const { mark } = hero.place;
    field = stage.texture(textField({
      text: hero.text, font: DISPLAY, size: mark.size, width: mark.w, height: mark.h, reach: REACH,
    }));
  }
  fonts.then(() => { if (stage) buildMark(); }).catch(console.warn).finally(settle);
  const giveUp = setTimeout(() => { settled = total; }, TIMEOUT);

  // main.js has already laid the hero out again by the time this runs.
  const onResize = () => {
    canvas.width = canvas.height = 1;
    if (stage && field) buildMark();
  };
  window.addEventListener('resize', onResize);

  let progress = 0;
  let show = -1;      // seconds since the line filled up, -1 while loading
  let cards = [];
  let titled = false;

  function begin() {
    show = 0;
    // Posters sit on both sides of the portrait in list order; any that failed to load leave no gap.
    const ready = textures.filter(Boolean);
    const left = Math.ceil(ready.length / 2);
    cards = ready.map((texture, i) => {
      const n = i < left ? i - left : i - left + 1;
      return { texture, side: Math.sign(n), n: Math.abs(n) };
    }).sort((a, b) => b.n - a.n);
  }

  function step(dt) {
    if (show >= 0) { show += dt; return; }
    const target = Math.min(1, settled / total);
    const ease = (target - progress) * (1 - Math.exp(-10 * dt));
    progress += Math.min(ease, dt / LOAD_TIME);
    if (target === 1 && progress > 0.992) progress = 1;
    bar.setAttribute('aria-valuenow', Math.round(progress * 100));
    bar.style.setProperty('--progress', progress);
    if (progress === 1) begin();
  }

  function frame() {
    const { w, h, slot, mark, focus, glow } = hero.place;
    const t = Math.max(0, show);
    const cx = w / 2;
    const cy = h / 2;
    const sx = slot.x + slot.w / 2;
    const sy = slot.y + slot.h / 2;
    const poster = [(slot.h * 2) / 3, slot.h];
    const most = Math.max(1, ...cards.map((card) => card.n));
    // Spread to the edges of the screen so every poster shows. Where that would make them touch, let the row run off.
    const fit = (w - poster[0] * 1.2) / (most * 2);
    const pitch = fit > poster[0] * 1.06 ? fit : poster[0] * 1.24;

    // Where a card is at a given moment; also used to find its speed.
    const at = (card, time) => [
      mix(
        cx + card.side * (card.n * pitch * mix(0.84, 1, outCubic(span(time, SHOW.spread))) + (slot.w - poster[0]) / 4),
        sx,
        inOutCubic(staged(SHOW.gather, card.n, time)),
      ),
      mix(cy, sy, inOutCubic(staged(SHOW.drop, card.n, time))),
    ];

    stage.frame(w, h, pixelRatio());
    for (const card of cards) {
      const open = outCubic(staged(SHOW.open, card.n - 1, t));
      if (open <= 0) continue;
      const center = at(card, t);
      const before = at(card, t - 0.06);
      const after = at(card, t + 0.02);
      const speed = center.map((_, i) => (after[i] - before[i]) / 0.08);
      // Opening bows a card outwards; after that it bends with its own speed, like cloth.
      const bow = 1 - inOutSine(clamp((t - SHOW.open.at - (card.n - 1) * SHOW.open.step - 0.1) / SHOW.relax));
      stage.sheet(card.texture, {
        center,
        size: [poster[0] * open, poster[1]],
        box: poster,
        bend: [
          card.side * poster[0] * 0.17 * bow + clamp(speed[0] * 0.006, -poster[0] * 0.17, poster[0] * 0.17) * (1 - bow),
          clamp(speed[1] * 0.009, -poster[1] * 0.13, poster[1] * 0.13),
        ],
      });
    }

    const fall = at({ side: 0, n: 0 }, t);
    const light = span(t, SHOW.light);
    if (photo && light > 0) {
      stage.sheet(photo, { center: fall, size: [slot.w, slot.h], focus, light: light * glow });
    }

    const above = slot.h / 2 + mark.gap + mark.h / 2;
    stage.mark(field ?? empty, {
      center: [fall[0], fall[1] - above * inOutCubic(span(t, SHOW.rise))],
      size: [mark.w + REACH * 2, mark.h + REACH * 2],
      reach: REACH,
      line: progress,
      morph: field ? inOutSine(span(t, SHOW.morph)) : 0,
    });
  }

  await new Promise((resolve) => {
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      step(dt);
      const live = stage && !stage.lost;
      if (live) frame();
      if (!titled && show >= (live ? SHOW.title : 0)) {
        // From here the page shows through, and its title rises while the posters land.
        titled = true;
        root.classList.add('is-clear');
        page.classList.add('is-in');
      }
      if (show >= (live ? SHOW.end : 0)) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  clearTimeout(giveUp);
  window.removeEventListener('resize', onResize);

  // The last frame matches the page, so the loader can simply be removed. Without WebGL, fade instead.
  if (!stage || stage.lost || !photo) {
    page.classList.remove('is-loading');
    root.classList.add('is-fading');
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  stage?.dispose();
}
