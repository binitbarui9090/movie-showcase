import { createCloth } from './cloth.js';
import { createCursor } from './cursor.js';
import { block, createInk } from './ink.js';
import { escape, heading, link, two } from './html.js';

const RISE = 'cubic-bezier(.19, 1, .22, 1)';

const picture = ({ src, width, height, depth }, alt, kind) => `
  <div class="frame frame--${kind}" style="aspect-ratio:${width}/${height}">
    <img src="${escape(src)}" width="${width}" height="${height}" alt="${escape(alt)}" data-depth="${escape(depth)}" decoding="async">
  </div>`;

// Usually the director. Laila Majnu shows someone else who made it, with their own role.
function person({ person: other, director, directorPhoto: photo }) {
  const { name, role } = other ?? { name: director, role: 'Director' };
  return `<figure class="film__more">
    ${picture(photo, name, 'director')}
    <figcaption>
      <span><small>${escape(role)}:</small> ${escape(name)}</span>
      <span class="credit"><small>Photo:</small> <a href="${escape(photo.source)}">${escape(photo.credit)}</a>, <a href="${escape(photo.licenseUrl)}">${escape(photo.license)}</a></span>
    </figcaption>
  </figure>`;
}

const poster = ({ poster: src, posterSize, title }) => (src
  ? `<figure class="film__more film__poster">${picture({ src, ...posterSize }, `Poster of ${title}`, 'poster')}</figure>`
  : '');

const film = (movie, next) => `<article class="film" aria-labelledby="film-name">
  <div class="film__panel">
    <div class="row row--head">
      ${heading(movie)}
      <div class="row__meta">
        <a class="film__back" href="./">Back to home</a>
        <h1 id="film-name" tabindex="-1"><small>Name:</small> ${escape(movie.title)}</h1>
        <p class="row__extra film__fact"><small>Director:</small> ${escape(movie.director)}</p>
        <p class="row__year"><small>Year:</small> ${movie.year}</p>
      </div>
    </div>
    <a class="film__next" href="${link(next)}"><small>Next:</small> M.${two(next.rank)} ${escape(next.title)}</a>
    <div class="film__about">
      <p><small>About:</small> <span>${escape(movie.about)}</span></p>
      <p><small>Cast:</small> <span>${movie.cast.map(escape).join(',<br>')}</span></p>
    </div>
  </div>
  <div class="film__media">
    <figure class="film__still">${picture(movie.still, movie.still.alt, 'still')}</figure>
    ${person(movie)}
    ${poster(movie)}
  </div>
</article>`;

/** Splits text into the lines it is set in, so they can rise one after the other. Returns the moving parts. */
function splitLines(el) {
  const lines = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const { top } = range.getBoundingClientRect();
      if (last === null || Math.abs(top - last) > 4) lines.push([]);
      last = top;
      lines.at(-1).push(word);
    }
  }
  el.innerHTML = lines.map((words) => `<span class="rise"><span>${escape(words.join(' '))}</span></span>`).join('');
  return [...el.querySelectorAll('.rise > span')];
}

/** The page behind each row: a scene, the director, the poster, what the movie is about and who is in it. */
export function createDetail({ root, movies, stage, depth, ink, calm }) {
  let cloth = null;
  let visit = 0;
  const cursor = createCursor('Back to home');
  const mouse = matchMedia('(any-hover: hover)').matches;
  // The captions lie on top of the images, the rest of the text below them, so they need a canvas of their own.
  const captions = ink && createInk({ wash: [1, 1, 1, 0.12], depth });
  const find = (selector) => [...root.querySelectorAll(selector)];
  const move = (elements, frames, options) => (calm ? [] : elements.map((el) => el.animate(frames, { fill: 'both', ...options }).finished));

  function clear() {
    visit++;
    cloth?.stop();
    cloth = null;
    ink?.attach();
    captions?.attach();
    depth.drop(root);
  }

  // Lines come up from behind an edge. Afterwards the text goes back to normal, so it can wrap again.
  function rise(elements, delay) {
    if (calm) return null;
    let n = 0;
    const done = [];
    for (const el of elements) {
      const html = el.innerHTML;
      const parts = splitLines(el).map((line) => line.animate(
        [{ transform: 'translateY(110%)' }, { transform: 'none' }],
        { duration: 900, delay: delay + n++ * 55, easing: RISE, fill: 'both' },
      ).finished);
      done.push(Promise.all(parts).then(() => { el.innerHTML = html; }, () => {}));
    }
    return Promise.all(done);
  }

  const detail = {
    show(movie) {
      clear();
      root.classList.remove('is-leaving', 'is-turning');
      root.innerHTML = film(movie, movies[(movies.indexOf(movie) + 1) % movies.length]);
      root.hidden = false;
      depth.scan(root);
      cloth = stage && !calm ? createCloth(root, stage) : null;
    },

    hide() {
      clear();
      root.hidden = true;
      root.replaceChildren();
    },

    contains: (el) => root.contains(el),

    /** `heading` also brings in the big type; from the list it is already in place. */
    async enter({ heading: withHeading = false } = {}) {
      const rising = [{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(100%)' }, { clipPath: 'inset(-10% 0 -10% 0)', transform: 'none' }];
      const now = visit;
      cloth?.rise();
      const moving = [];
      moving.push(...move(find('.film__media'), [{ transform: 'translateY(60vh)' }, { transform: 'none' }], { duration: 1000, easing: RISE, fill: 'backwards' }));
      moving.push(...move(find('.film__next, .film__back, .film__fact'), rising, { duration: 800, easing: RISE, fill: 'backwards', delay: 160 }));
      move(find('.film__about small'), [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 300, fill: 'backwards' });
      moving.push(rise(find('.film__about p > span'), 220));
      root.querySelector('h1').focus({ preventScroll: true });
      if (mouse) cursor.show();
      if (withHeading) {
        moving.push(...move(find('h1, .row__year'), rising, { duration: 800, easing: RISE, fill: 'backwards' }));
        await Promise.all(move(find('.row__code, .row__initials'), [{ clipPath: 'inset(0 0 100% 0)', transform: 'translateY(80%)' }, { clipPath: 'inset(-5% 0 -5% 0)', transform: 'none' }], { duration: 850, easing: RISE, fill: 'backwards' })).catch(() => {});
      }
      // Type is only drawn as ink once it stands still: the big type first, the small type when it has come up.
      if (now !== visit || !ink) return;
      ink.attach(find('.film__panel')[0], [block(find('.row__code, .row__initials'), true)]);
      ink.prepare();
      await Promise.all(moving).catch(() => {});
      if (now !== visit) return;
      ink.add([block(find('.row__meta > *')), ...find('.film__next, .film__about p').map((el) => block(el))]);
      ink.prepare();
      const lines = find('figcaption');
      captions?.attach(find('.film__media')[0], lines.map((el) => block(el)), lines);
      captions?.prepare();
    },

    /** The images are pulled away to the left, middle first. */
    leave() {
      const time = 620;
      cursor.hide();
      ink?.keep(detail.heading);
      captions?.keep(null);
      cloth?.leave(time);
      const end = cloth ? 'translateX(-62vw)' : 'translateX(-65vw) skewX(-14deg)';
      return Promise.all([
        ...move(find('.film__media'), [{ transform: 'none' }, { transform: end }], { duration: time, easing: 'cubic-bezier(.6, 0, .8, .7)' }),
        ...move(find('.film__about, .film__next, .row__meta > *'), [{ opacity: 1 }, { opacity: 0 }], { duration: 220 }),
      ]);
    },

    /** The big type turns black along with the page, on its way back to the list. */
    turn() { root.classList.add('is-turning'); },

    /** What the heading moves along with. On narrow screens the panel has no box of its own. */
    get panel() {
      const panel = find('.film__panel')[0];
      return panel.clientWidth ? panel : detail.heading;
    },

    get heading() { return find('.row--head')[0]; },
  };
  return detail;
}
