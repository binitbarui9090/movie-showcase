// All type floats a little above the page and follows the mouse; the bigger it is, the nearer it is.

// How far each kind of text moves (px, to either side). Up and down it is a bit less.
const LAYERS = [
  ['.hero__title', 12],
  ['.row__code, .row__initials', 10],
  ['.film__about p', 6],
  ['.hero__info, .hero__links > *, .film__next, figcaption', 5],
  ['.row__meta > *, .foot p', 4],
  ['.hero__foot span, .hero__mark', 3],
];
const RISE = 0.62;    // up and down, compared to sideways
const PACE = 6;       // how quickly it catches up with the mouse; higher is quicker

const none = [0, 0];

export function createDepth({ calm }) {
  if (calm || !matchMedia('(any-hover: hover)').matches) return { scan() {}, drop() {}, sync() {}, at: () => none };

  const layers = LAYERS.map(([selector, reach]) => ({ selector, reach, at: [0, 0] }));
  const floats = new Map(); // element -> { layer, near }
  const goal = [0, 0];      // where the mouse is, from -1 to 1
  let running = false;
  let lastTime = 0;

  function put(el, float) {
    const [x, y] = float.layer.at;
    float.at = [x, y];
    el.style.translate = x || y ? `${x.toFixed(3)}px ${y.toFixed(3)}px` : '';
  }

  // Only what is on screen, or nearly, moves.
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const float = floats.get(target);
      if (!float) continue;
      float.near = isIntersecting;
      target.style.willChange = isIntersecting ? 'translate' : '';
      if (isIntersecting) put(target, float);
    }
  }, { rootMargin: '30% 0px' });

  function tick(time) {
    const k = 1 - Math.exp((-PACE * Math.min(time - lastTime, 50)) / 1000);
    const ratio = window.devicePixelRatio || 1;
    lastTime = time;
    running = false;
    for (const { at, reach } of layers) {
      for (const axis of [0, 1]) {
        // It comes to rest on whole pixels, which keeps the type sharp.
        const end = Math.round(goal[axis] * reach * (axis ? RISE : 1) * ratio) / ratio;
        at[axis] += (end - at[axis]) * k;
        if (Math.abs(end - at[axis]) < 0.02) at[axis] = end;
        else running = true;
      }
    }
    for (const [el, float] of floats) if (float.near) put(el, float);
    if (running) requestAnimationFrame(tick);
  }

  function wake() {
    if (running) return;
    running = true;
    lastTime = performance.now() - 16;
    requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || document.documentElement.classList.contains('is-loading')) return;
    goal[0] = (event.clientX / window.innerWidth) * 2 - 1;
    goal[1] = (event.clientY / window.innerHeight) * 2 - 1;
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { goal.fill(0); wake(); });

  return {
    /** All text inside `root` floats from now on. */
    scan(root) {
      for (const layer of layers) {
        for (const el of root.querySelectorAll(layer.selector)) {
          const float = { layer, near: false, at: [0, 0] };
          floats.set(el, float);
          put(el, float);
          watch.observe(el);
        }
      }
    },

    drop(root) {
      for (const el of floats.keys()) if (root.contains(el)) { floats.delete(el); watch.unobserve(el); }
    },

    /** Puts everything inside `root` in place at once, for when it is about to come into view. */
    sync(root) { for (const [el, float] of floats) if (root.contains(el)) put(el, float); },

    /** How far an element is moved right now. */
    at: (el) => floats.get(el)?.at ?? none,
  };
}
