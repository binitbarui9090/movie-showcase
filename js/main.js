import { createDepth } from './depth.js';
import { createStage } from './gl.js';
import { createHero } from './hero.js';
import { block, createInk } from './ink.js';
import { createList } from './list.js';
import { createDetail } from './detail.js';
import { createRouter } from './router.js';
import { createScroll } from './scroll.js';
import { runLoader } from './loader.js';

const page = document.documentElement;
let opened = () => {}; // what is left to do once the first screen is there
const loader = document.getElementById('loader');
const home = document.getElementById('home');
const portrait = document.getElementById('portrait');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// The loader ends on the hero, so a reload always starts from the top.
history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

const hero = createHero({ root: document.querySelector('.hero'), portrait, calm });
const scroll = createScroll({ calm });
const layout = () => {
  if (!home.hidden) hero.layout();
};
layout();
window.addEventListener('resize', layout);
window.addEventListener('scroll', () => { if (!home.hidden) hero.scroll(); }, { passive: true });

// Type is measured, so measure it again once the real font is in.
const fonts = document.fonts.load('800 40px Archivo', 'TOP 15').catch(console.warn).then(layout);

try {
  const movies = await fetch('data/movies.json').then((r) => {
    if (!r.ok) throw new Error(`movies.json: ${r.status}`);
    return r.json();
  });

  const years = movies.map((movie) => movie.year);
  document.querySelector('[data-count]').textContent = movies.length;
  document.querySelector('[data-years]').textContent = `${Math.min(...years)}–${Math.max(...years)}`;
  document.querySelector('[data-first]').textContent = movies[0].title;
  document.querySelector('[data-last]').textContent = movies.at(-1).title;

  // An off-screen WebGL context draws the bending images. The poster and the wet type have their own.
  const stage = calm ? null : createStage(document.createElement('canvas'), ['print']);
  const depth = createDepth({ calm });
  const list = createList({ root: document.getElementById('movies'), canvas: document.getElementById('peek'), movies, depth, calm });
  // White type on black, on the first screen, at the bottom of the page and on a movie page: one at a time.
  const ink = calm || !matchMedia('(any-hover: hover)').matches ? null : createInk({ wash: [1, 1, 1, 0.12], depth });
  const detail = createDetail({ root: document.getElementById('detail'), movies, stage, depth, ink, calm });
  const router = createRouter({ home, movies, list, detail, hero, depth, scroll, calm });
  depth.scan(home);
  opened = () => hero.settled().then(() => {
    const foot = document.querySelector('.foot');
    ink?.offer(document.querySelector('.hero__copy'), hero.blocks);
    ink?.offer(foot, [...foot.querySelectorAll('p')].map((el) => block(el)));
  });

  // A link straight to a movie skips the loader.
  if (!router.start()) {
    await runLoader({ root: loader, hero, portrait, movies, fonts, calm });
    router.update();
    list.prepare();
  }
} catch (error) {
  console.error('Something went wrong while loading:', error);
} finally {
  // Whatever happens, never leave the visitor stuck behind the loader.
  page.classList.add('is-in');
  page.classList.remove('is-loading');
  loader.remove();
  scroll.start();
  opened();
}
