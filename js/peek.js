import { createStage, pixelRatio } from './gl.js';
import { createFabric } from './fabric.js';

const SOAK = 0.68;   // seconds for a poster to soak in
const DRY = 0.5;     // seconds for it to dry up again
const HURRY = 2.2;   // how much faster it goes when the next poster is already waiting
const SHAPE = 1.45;  // height of the poster, relative to its width
const ROOM = 56;     // space around the poster for the cloth to stretch into (px)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (k) => (k + k * k * (3 - 2 * k)) / 2; // steady, with soft ends
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The poster in the middle of the screen while a movie in the list is hovered. */
export function createPeek({ canvas, calm }) {
  const stage = calm ? null : createStage(canvas, ['bloom']);
  const ctx = stage ? null : canvas.getContext('2d'); // plain fade instead
  const fabric = createFabric();
  const pictures = new Map();

  // Each poster soaks in on top of the one before. Bottom first; `k` moves towards `goal`.
  // Only one soaks in at a time, and it always gets to finish, however fast the rows go by.
  const layers = [];
  let size = [0, 0];
  let corner = [0, 0]; // of the poster, on the screen
  let hand = null;
  let wanted = null; // file name
  let target = null; // the picture itself, once loaded
  let pace = 1;
  let running = false;
  let lastTime = 0;

  // Pictures stay on the graphics card once loaded, so opening one never holds up a frame.
  function load(src) {
    if (!pictures.has(src)) {
      const img = new Image();
      img.src = src;
      const ready = img.decode().then(() => (stage ? stage.texture(img) : img));
      pictures.set(src, ready);
      ready.catch(() => pictures.delete(src)); // try again next time
    }
    return pictures.get(src);
  }

  function place() {
    const w = Math.round(Math.min(174 + window.innerWidth * 0.087, window.innerHeight * 0.4));
    const h = Math.round(w * SHAPE);
    const ratio = pixelRatio();
    size = [w, h];
    corner = [Math.round((document.documentElement.clientWidth - w) / 2), Math.round((window.innerHeight - h) / 2)];
    canvas.width = Math.round((w + ROOM * 2) * ratio);
    canvas.height = Math.round((h + ROOM * 2) * ratio);
    Object.assign(canvas.style, {
      width: `${w + ROOM * 2}px`,
      height: `${h + ROOM * 2}px`,
      left: `${corner[0] - ROOM}px`,
      top: `${corner[1] - ROOM}px`,
    });
  }

  // Decides what should be on its way in or out.
  function choose() {
    const top = layers.at(-1);
    if (!target) {
      for (const layer of layers) layer.goal = 0;
    } else if (top?.picture === target) {
      for (const layer of layers) layer.goal = 1; // back on the same movie: carry on from where it is
    } else if (top?.goal && top.k < 0.12) {
      top.picture = target; // still a drop: swap it before it spreads
    } else if (!top?.goal || top.k === 1) {
      if (!layers.length) place();
      layers.push({ picture: target, k: 0, goal: 1, seed: Math.random() * 40 });
    }
  }

  function paint(now = 0) {
    if (stage) {
      if (stage.lost) return;
      stage.frame(size[0] + ROOM * 2, size[1] + ROOM * 2, pixelRatio());
      stage.drape(fabric.shape);
      for (const { picture, k, seed } of layers) {
        stage.bloom(picture, { size, t: ease(k), seed, beat: Math.floor(now / 70) % 512, speck: Math.max(1, Math.round(1.3 * pixelRatio())) / pixelRatio() });
      }
      return;
    }
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    for (const { picture: img, k } of layers) {
      const ratio = canvas.width / (size[0] + ROOM * 2);
      const scale = Math.min(img.naturalWidth / size[0], img.naturalHeight / size[1]);
      const w = size[0] * scale;
      const h = size[1] * scale;
      ctx.globalAlpha = k;
      ctx.drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h,
        ROOM * ratio, ROOM * ratio, size[0] * ratio, size[1] * ratio);
    }
  }

  function tick(now) {
    // A slow frame delays the motion instead of making it jump.
    const dt = clamp((now - lastTime) / 1000, 0, 1 / 30);
    lastTime = now;
    const late = target && layers.length && layers.at(-1).picture !== target;
    pace += ((late ? HURRY : 1) - pace) * (1 - Math.exp(-14 * dt));
    for (const layer of layers) layer.k = clamp(layer.k + (layer.goal ? (dt * pace) / SOAK : -dt / DRY), 0, 1);
    for (let i = layers.length - 1; i >= 0; i--) {
      if (!layers[i].goal && layers[i].k === 0) layers.splice(i, 1);
      else if (layers[i].k === 1) { layers.splice(0, i); break; } // covers everything below
    }
    choose();
    fabric.step(dt);
    paint(now);
    running = layers.some(({ k, goal }) => k !== goal) || (layers.length > 0 && !fabric.still);
    if (running) requestAnimationFrame(tick);
  }

  function wake() {
    if (running) return;
    running = true;
    lastTime = performance.now();
    requestAnimationFrame(tick);
  }

  // The pointer drags the cloth along as it crosses the poster.
  if (stage) {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const last = hand;
      hand = { x: event.clientX - corner[0], y: event.clientY - corner[1], at: event.timeStamp };
      if (!layers.length || !last || hand.at - last.at > 150) return;
      const [w, h] = size;
      if (hand.x < -ROOM || hand.x > w + ROOM || hand.y < -ROOM || hand.y > h + ROOM) return;
      fabric.push(hand.x, hand.y, hand.x - last.x, hand.y - last.y, w, h);
      wake();
    }, { passive: true });
  }

  window.addEventListener('resize', () => {
    layers.length = 0;
    wanted = target = null;
    if (size[0]) { place(); paint(); }
  });

  return {
    /** Loads the pictures one by one, leaving room for scrolling in between. */
    async prepare(list) {
      for (const src of list) {
        await load(src).catch(() => {});
        await pause(30);
      }
    },

    /** Pass null to put the poster away. */
    async show(src) {
      if (src === wanted) return;
      wanted = src;
      const picture = src && await load(src).catch(() => null);
      if (wanted !== src) return;
      target = picture;
      wake();
    },
  };
}
