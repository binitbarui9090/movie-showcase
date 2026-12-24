import { pixelRatio } from './gl.js';
import { createFabric } from './fabric.js';

const BLEED = 60;  // room around each image for the cloth to move in (px); same as .frame canvas in style.css
const MOST = 50;   // deepest bend while scrolling (px)
const GIVE = 1100; // scroll speed that gets about three quarters of the way there (px/s)
const DEPTH = 0.048; // how far the nearest things move with the mouse, in widths of the image

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * The images on a movie page are prints on cloth. They bend with the speed of the scroll, stretch under the mouse,
 * and what is near in the picture follows the mouse further than what is far away.
 * The plain images stay underneath in case WebGL goes away.
 */
export function createCloth(root, stage) {
  const source = stage.canvas;

  // One WebGL context draws every image, then copies it into a canvas that scrolls with the page.
  // That keeps text and images locked together, and avoids one context per image.
  const items = new Map();
  const bend = { x: 0, y: 0 };
  const look = { x: 0, y: 0 };  // eased position of the mouse, -1 to 1
  const mouse = { x: 0, y: 0, at: 0, seen: false };
  let exit = null;
  let lastY = window.scrollY;
  let lastTime = 0;
  let running = false;

  function draw(item) {
    const { frame, canvas, ctx, texture, fabric } = item;
    if (!texture || stage.lost) return;
    const w = frame.clientWidth;
    const h = frame.clientHeight;
    const ratio = pixelRatio();
    const pw = Math.round((w + BLEED * 2) * ratio);
    const ph = Math.round((h + BLEED * 2) * ratio);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    else ctx.clearRect(0, 0, pw, ph);
    stage.frame(w + BLEED * 2, h + BLEED * 2, ratio);
    stage.drape(fabric.shape);
    stage.print(texture, {
      size: [w, h],
      bend: [bend.x, bend.y],
      depth: item.depth,
      look: [look.x * DEPTH, (look.y * DEPTH * w) / h],
      light: item.light,
      grey: item.grey,
    });
    ctx.drawImage(source, 0, 0, pw, ph, 0, 0, pw, ph);
    item.stale = false;
    frame.classList.add('is-cloth');
  }

  function tick(now) {
    const dt = clamp((now - lastTime) / 1000, 0.004, 0.05);
    lastTime = now;

    const speed = (window.scrollY - lastY) / dt;
    lastY = window.scrollY;
    // The page moves up as you scroll down, so the middle of each image runs ahead upwards.
    // Soft limit: a gentle scroll already shows, a fast one does not go too far.
    const target = -MOST * Math.tanh(speed / GIVE);
    const before = [bend.x, bend.y, look.x, look.y];
    bend.y += (target - bend.y) * (1 - Math.exp(-(target ? 9 : 5.5) * dt));
    if (Math.abs(bend.y) < 0.2 && target === 0) bend.y = 0;
    if (exit) bend.x = -BLEED * 0.95 * clamp((now - exit.from) / exit.time, 0, 1) ** 1.4;

    const ease = 1 - Math.exp(-5 * dt);
    look.x += (mouse.x - look.x) * ease;
    look.y += (mouse.y - look.y) * ease;
    if (Math.hypot(mouse.x - look.x, mouse.y - look.y) < 0.002) { look.x = mouse.x; look.y = mouse.y; }
    const moved = before.some((v, i) => v !== [bend.x, bend.y, look.x, look.y][i]);

    let busy = moved || target !== 0 || Boolean(exit);
    for (const item of items.values()) {
      if (moved) item.stale = true;
      if (!item.fabric.still) { item.fabric.step(dt); item.stale = true; }
      if (item.lit && item.light < 1) { item.light = Math.min(1, item.light + (1.02 - item.light) * (1 - Math.exp(-3.4 * dt))); item.stale = true; }
      if (item.visible && item.stale) draw(item);
      busy ||= item.visible && (!item.fabric.still || (item.lit && item.light < 1));
    }
    running = busy;
    if (running) requestAnimationFrame(tick);
  }

  function wake() {
    if (running) return;
    running = true;
    lastY = window.scrollY;
    lastTime = performance.now() - 16;
    requestAnimationFrame(tick);
  }

  function point(event) {
    if (event.pointerType === 'touch') return;
    const dx = event.clientX - mouse.left;
    const dy = event.clientY - mouse.top;
    const fresh = mouse.seen && event.timeStamp - mouse.at < 150;
    Object.assign(mouse, {
      seen: true, at: event.timeStamp, left: event.clientX, top: event.clientY,
      x: (event.clientX / window.innerWidth) * 2 - 1, y: (event.clientY / window.innerHeight) * 2 - 1,
    });
    if (fresh && (dx || dy)) {
      for (const { visible: shown, frame, fabric } of items.values()) {
        if (!shown) continue;
        const box = frame.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        if (x < -BLEED || x > box.width + BLEED || y < -BLEED || y > box.height + BLEED) continue;
        fabric.push(x, y, dx, dy, box.width, box.height, 90);
      }
    }
    wake();
  }

  // Load textures a little ahead, and free them again once an image is far away.
  const near = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const item = items.get(target);
      item.near = isIntersecting;
      if (isIntersecting && !item.texture) {
        item.img.loading = 'eager';
        const relief = new Image();
        relief.src = item.img.dataset.depth;
        Promise.all([item.img.decode(), relief.decode().catch(() => null)]).then(([, flat]) => {
          if (!item.near || item.texture || stage.lost) return;
          item.texture = stage.texture(item.img);
          item.depth = flat === null ? stage.blank : stage.texture(relief);
          draw(item);
          wake();
        }).catch(() => {}); // the plain <img> keeps showing whatever it can
      } else if (!isIntersecting && item.texture) {
        free(item);
        item.frame.classList.remove('is-cloth');
        item.canvas.width = item.canvas.height = 0;
      }
    }
  }, { rootMargin: '100% 0px' });

  function free(item) {
    if (item.texture && !stage.lost) {
      stage.drop(item.texture);
      if (item.depth !== stage.blank) stage.drop(item.depth);
    }
    item.texture = item.depth = null;
  }

  const visible = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, intersectionRatio, intersectionRect } of entries) {
      const item = items.get(target);
      item.visible = isIntersecting;
      // Images wait in the dark until a good part of them is on screen.
      if (intersectionRatio > 0.14 || intersectionRect.height > window.innerHeight * 0.3) item.lit = true;
      if (isIntersecting) wake();
    }
  }, { rootMargin: `${BLEED}px`, threshold: [0, 0.15, 0.3] });

  const resized = new ResizeObserver((entries) => {
    for (const { target } of entries) draw(items.get(target));
  });

  for (const img of root.querySelectorAll('.frame img')) {
    const frame = img.parentElement;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 0;
    canvas.setAttribute('aria-hidden', 'true');
    frame.append(canvas);
    items.set(frame, {
      frame, img, canvas, ctx: canvas.getContext('2d'), texture: null, depth: null, fabric: createFabric(),
      light: 0.1, lit: false, stale: true, near: false, visible: false,
      grey: frame.classList.contains('frame--director') ? 1 : 0,
    });
    near.observe(frame);
    visible.observe(frame);
    resized.observe(frame);
  }

  const lost = () => { for (const { frame } of items.values()) frame.classList.remove('is-cloth'); };
  source.addEventListener('webglcontextlost', lost);
  window.addEventListener('scroll', wake, { passive: true });
  window.addEventListener('pointermove', point, { passive: true });

  return {
    /** The images have just been pulled up: start bent, and settle. */
    rise() { bend.y = -MOST; wake(); },

    /** The images are being pulled away to the left, the middle first. */
    leave(time) { root.classList.add('is-leaving'); exit = { from: performance.now(), time }; wake(); },

    stop() {
      for (const observer of [near, visible, resized]) observer.disconnect();
      source.removeEventListener('webglcontextlost', lost);
      window.removeEventListener('scroll', wake);
      window.removeEventListener('pointermove', point);
      exit = null;
      for (const item of items.values()) {
        free(item);
        item.near = item.visible = false;
      }
    },
  };
}
