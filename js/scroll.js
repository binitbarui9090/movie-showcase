// Smooth scrolling with Lenis (js/vendor). Touch screens and reduced motion keep the browser's own.

const LERP = 0.11;    // how much of the way is covered per frame at 60 Hz; lower is slower and softer
const SOFTEN = 14;    // how quickly a turn of the wheel is let through; lower starts more gently

const inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export function createScroll({ calm }) {
  let lenis = null;
  let owed = 0;       // what the wheel has asked for and the page has not been told yet (px)
  let lastTime = 0;

  // On its own, Lenis jumps to full speed the moment the wheel turns and only slows down smoothly.
  // Handing each turn over bit by bit makes the start as soft as the end.
  function virtualScroll({ event, deltaX, deltaY }) {
    if (event.type !== 'wheel' || event.ctrlKey || lenis.isStopped || Math.abs(deltaX) > Math.abs(deltaY)) return true;
    if (event.cancelable) event.preventDefault();
    owed = owed * deltaY < 0 ? deltaY : owed + deltaY; // turning back counts at once
    return false;
  }

  function tick(time) {
    const dt = Math.min((time - (lastTime || time)) / 1000, 0.05);
    lastTime = time;
    if (owed) {
      const part = Math.abs(owed) < 0.2 ? owed : owed * (1 - Math.exp(-SOFTEN * dt));
      owed -= part;
      lenis.scrollTo(lenis.targetScroll + part, { programmatic: false, lerp: LERP });
    }
    lenis.raf(time);
    requestAnimationFrame(tick);
  }

  // Links within the page glide there. data-glide is the time in seconds.
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-glide]');
    if (!link || !lenis || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    owed = 0;
    lenis.scrollTo(link.hash, { duration: Number(link.dataset.glide), easing: inOut });
  });

  return {
    start() {
      if (calm || !globalThis.Lenis) return;
      if (lenis) { lenis.start(); return; }
      lenis = new globalThis.Lenis({ lerp: LERP, virtualScroll });
      requestAnimationFrame(tick);
    },

    stop() {
      owed = 0;
      lenis?.stop();
    },

    /** Goes there at once, even while stopped or when the page has just changed height. */
    jump(y) {
      owed = 0;
      if (lenis) {
        lenis.resize();
        lenis.scrollTo(y, { immediate: true, force: true });
      }
      window.scrollTo(0, y);
    },
  };
}
