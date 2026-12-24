import { escape, heading, link, two } from './html.js';
import { createPeek } from './peek.js';
import { block, createInk } from './ink.js';

const ARROW = `<svg class="row__arrow" viewBox="0 0 100 60" aria-hidden="true">
  <path fill="currentColor" d="M0 28h89v4H0z"/>
  <path fill="currentColor" d="M72 7h5q8 17 23 21v4q-15 4-23 21h-5q5-15 14-23-9-8-14-23z"/>
</svg>`;

const row = (movie) => `<li><a class="row" href="${link(movie)}" data-slug="${movie.slug}">
  ${heading(movie)}
  ${ARROW}
  <span class="row__meta">
    <span class="row__label">Movie ${two(movie.rank)}</span>
    <span><small>Name:</small> ${escape(movie.title)}</span>
    <span class="row__extra"><small>With:</small> ${escape(movie.cast[0])}</span>
    <span class="row__year"><small>Year:</small> ${movie.year}</span>
  </span>
</a></li>`;

/** All movies as big rows. Hovering one shows its poster in the middle of the screen. */
export function createList({ root, canvas, movies, depth, calm }) {
  root.innerHTML = `<ol>${movies.map(row).join('')}</ol>`;
  const rows = [...root.querySelectorAll('.row')];
  const pictures = new Map(movies.map((movie, i) => [rows[i], movie.posterSmall ?? movie.still.src]));
  const peek = createPeek({ canvas, calm });
  const ink = calm ? null : createInk({ wash: [0, 0, 0, 0.165], depth });
  ink?.attach(root, rows.flatMap((el) => [
    block([...el.querySelectorAll('.row__code, .row__initials')], true),
    block([...el.querySelectorAll('.row__meta > *')]),
  ]));

  let current = null;
  let pointer = null;
  let paused = false;

  function choose(next) {
    if (next === current) return;
    current?.classList.remove('is-on');
    current = next;
    current?.classList.add('is-on');
    root.classList.toggle('is-active', Boolean(current));
    peek.show(current ? pictures.get(current) : null);
  }

  const under = ({ x, y }) => {
    const hit = document.elementFromPoint(x, y)?.closest('.row');
    return pictures.has(hit) ? hit : null;
  };

  window.addEventListener('pointermove', (event) => {
    pointer = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY };
    if (pointer && !paused) choose(under(pointer));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; choose(null); });

  // The page moves under a still mouse too.
  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued || !pointer || paused) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (pointer && !paused) choose(under(pointer)); });
  }, { passive: true });

  root.addEventListener('focusin', ({ target }) => {
    if (!paused && target.matches('.row:focus-visible')) choose(target);
  });
  root.addEventListener('focusout', () => { if (!pointer) choose(null); });

  const list = {
    row: (movie) => rows[movies.indexOf(movie)],
    /** Lets go of everything but the row that was picked. */
    pause(movie) { paused = true; choose(null); ink?.keep(list.row(movie)); },
    resume() { paused = false; list.prepare(); },

    /** Gets posters and type ready ahead of time, so no hover has to wait. Touch screens never need them. */
    prepare() {
      if (!matchMedia('(any-hover: hover)').matches) return;
      peek.prepare([...pictures.values()]);
      ink?.prepare();
    },
  };
  return list;
}
