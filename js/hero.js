import { fitLines, ink } from './fit.js';
import { block } from './ink.js';
import { createPortrait } from './portrait.js';

const GAP = 6;               // space between the wordmark and the portrait (px)
const GLOW = 2.1;            // the night photo is very dark at thumbnail size, so it starts brighter
const FOCUS = [0.56, 0.4];   // the part of the photo kept when it is cropped; same as .portrait in style.css

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const inOutSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);

export function createHero({ root, portrait, calm }) {
  const title = root.querySelector('.hero__title');
  const mark = root.querySelector('.hero__mark');
  const slot = root.querySelector('.hero__slot');
  const stage = root.querySelector('.hero__stage');
  const words = title.getAttribute('aria-label').split(' ');
  let shape = '';
  let canvasSize = '';
  let place = null;

  // WebGL draws the portrait from here on; the image itself only shows until then, or when there is none.
  const show = () => { portrait.style.opacity = photo?.ready ? 0 : ''; hero.scroll(); };
  const photo = calm ? null : createPortrait({ root: stage, img: portrait, focus: FOCUS, onLost: show });
  photo?.loaded.then(show, console.warn);

  // One line on wide screens, one word per line on tall ones. Letters are split so they can rise one by one.
  function writeTitle() {
    const next = window.innerWidth > window.innerHeight * 0.9 ? 'wide' : 'tall';
    if (next === shape) return;
    shape = next;
    const letters = (word) => [...word].map((c, i) => `<span class="letter" style="--i:${i}">${c}</span>`).join('');
    const lines = next === 'wide' ? [words] : words.map((word) => [word]);
    title.innerHTML = lines.map((line) => `<span class="line" aria-hidden="true"><span>${line.map(letters).join(' ')}</span></span>`).join('');
  }

  const hero = {
    text: mark.textContent,

    /** The text on the first screen, in pieces that move together. */
    blocks: [
      ...[title, ...root.querySelectorAll('.hero__info, .hero__links > *, .hero__foot span')].map((el) => block(el)),
      { ...block(mark), still: () => window.scrollY < 1 }, // it leaves with the portrait
    ],

    /** Resolves when the letters of the title have come up. */
    settled: () => Promise.allSettled(root.getAnimations({ subtree: true }).map((animation) => animation.finished)),

    layout() {
      writeTitle();
      fitLines([title], () => window.innerHeight * 0.4);

      const home = root.getBoundingClientRect();
      const box = slot.getBoundingClientRect();
      const m = ink(hero.text);
      const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      const size = (100 * box.width) / width;
      const unit = size / 100;
      place = {
        w: stage.clientWidth,
        h: stage.clientHeight,
        end: root.offsetHeight,
        focus: FOCUS,
        glow: GLOW,
        slot: { x: box.left - home.left, y: box.top - home.top, w: box.width, h: box.height },
        mark: {
          size,
          gap: GAP,
          w: box.width,
          h: (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * unit,
          left: m.actualBoundingBoxLeft * unit,
          // From the bottom of the letters up to the top of a line box that is 1em tall.
          rise: (m.actualBoundingBoxDescent + m.fontBoundingBoxAscent) * unit
            + (size - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) * unit) / 2,
        },
      };
      mark.style.fontSize = `${size}px`;
      if (photo && canvasSize !== `${place.w} ${place.h}`) {
        canvasSize = `${place.w} ${place.h}`;
        photo.resize(place.w, place.h);
      }
      hero.scroll();
      return place;
    },

    get place() { return place; },

    // The first screen of scrolling grows the portrait from its slot to full screen.
    scroll() {
      if (!place) return;
      const { w, h, slot: s, mark: m } = place;
      const t = calm ? 0 : inOutSine(clamp(window.scrollY / (h * 1.1)));
      const x = mix(s.x, 0, t);
      const y = mix(s.y, 0, t);
      const box = { x, y, w: mix(s.w, w, t), h: mix(s.h, h, t), light: mix(GLOW, 1, t), t };
      photo?.place({ ...box, gone: window.scrollY > place.end });
      if (!photo?.ready) {
        Object.assign(portrait.style, {
          left: `${x}px`, top: `${y}px`, width: `${box.w}px`, height: `${box.h}px`,
          filter: t < 1 ? `brightness(${box.light})` : 'none',
        });
      }
      mark.style.transform = `translate(${mix(s.x, w / 2 - s.w / 2, t) + m.left}px, ${y - m.gap - m.rise}px)`;
      mark.style.opacity = 1 - clamp(t * 3);
    },
  };
  return hero;
}
