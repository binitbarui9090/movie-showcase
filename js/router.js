// Moves between the list and a movie. The address is ?movie=<slug>, so links, reload and the back button all work.

const SLIDE = 'cubic-bezier(.65, 0, .1, 1)';
const frame = () => new Promise((done) => requestAnimationFrame(done));

export function createRouter({ home, movies, list, detail, hero, depth, scroll, calm }) {
  const title = document.title;
  let shown = null;
  let queue = Promise.resolve();

  const wanted = () => {
    const slug = new URLSearchParams(location.search).get('movie');
    return movies.find((movie) => movie.slug === slug) ?? null;
  };

  // The list opens in the middle: the chosen row and everything above it go up, the rest goes down,
  // and white turns to black in between. The row that stays becomes the heading of its page.
  async function open(movie) {
    const row = list.row(movie);
    scroll.stop();
    list.pause(movie);
    let top = row.getBoundingClientRect().top;
    if (top < -row.offsetHeight || top > window.innerHeight) {
      scroll.jump(window.scrollY + top);
      top = row.getBoundingClientRect().top;
    }
    row.classList.add('is-chosen');
    if (!calm) {
      home.classList.add('is-turning', 'is-dark');
      const slide = { duration: 640, delay: 60, easing: SLIDE, fill: 'forwards' };
      const parts = [
        home.animate([{ transform: 'none' }, { transform: `translateY(${-top}px)` }], slide),
        ...below(movie).map((el) => el.animate([{ transform: 'none' }, { transform: `translateY(${apart(row)}px)` }], slide)),
      ];
      await Promise.all(parts.map((part) => part.finished));
      detail.show(movie);
      home.hidden = true;
      for (const part of parts) part.cancel();
    } else {
      detail.show(movie);
      home.hidden = true;
    }
    scroll.jump(0);
    row.classList.remove('is-chosen');
    home.classList.remove('is-turning', 'is-dark');
    detail.enter();
    scroll.start();
  }

  // What has to make room below a row, and how far it goes: right out of the screen.
  const below = (movie) => [
    ...[...home.querySelectorAll('.row')].slice(movies.indexOf(movie) + 1, movies.indexOf(movie) + 7),
    home.querySelector('.foot'),
  ];
  const apart = (row) => window.innerHeight - row.offsetHeight + 40;

  // The same in reverse: the heading stays put and the rest of the list comes up around it. The heading of
  // the movie page plays the part of the big type in its row until everything has arrived, if it is on screen.
  async function close(movie) {
    const row = list.row(movie);
    scroll.stop();
    const lent = Math.abs(detail.heading.getBoundingClientRect().top) < 1;
    home.classList.add('is-under');
    if (!calm) home.classList.add('is-turning', 'is-dark');
    home.classList.toggle('is-back', !calm && lent);
    row.classList.add('is-chosen');
    depth.sync(home);
    home.hidden = false;
    hero.layout();
    const top = row.getBoundingClientRect().top - home.getBoundingClientRect().top;
    const rest = Math.max(0, Math.min(top, home.offsetHeight - window.innerHeight));
    if (!calm) {
      home.style.transform = `translateY(${-top}px)`;
      if (!lent) detail.heading.style.visibility = 'hidden';
      await frame();
      await frame();
      home.classList.remove('is-dark');
      detail.turn();
      const slide = { duration: 700, easing: SLIDE, fill: 'both' };
      await Promise.all([
        detail.leave(),
        // Rows at the end of the list cannot go all the way up, so they come to rest further down.
        detail.panel.animate([{ transform: 'none' }, { transform: `translateY(${top - rest}px)` }], slide).finished,
        home.animate([{ transform: `translateY(${-top}px)` }, { transform: `translateY(${-rest}px)` }], slide).finished,
        ...below(movie).map((el) => el.animate([{ transform: `translateY(${apart(row)}px)` }, { transform: 'none' }], { ...slide, fill: 'backwards' }).finished),
      ]);
    }
    detail.hide();
    home.getAnimations().forEach((animation) => animation.cancel());
    home.style.transform = '';
    home.classList.remove('is-under', 'is-turning', 'is-back', 'is-dark');
    row.classList.remove('is-chosen');
    scroll.jump(rest);
    scroll.start();
    hero.scroll();
    row.focus({ preventScroll: true });
    list.resume();
  }

  async function swap(movie) {
    scroll.stop();
    await detail.leave();
    detail.show(movie);
    scroll.jump(0);
    detail.enter({ heading: true });
    scroll.start();
  }

  function update() {
    queue = queue.then(async () => {
      const next = wanted();
      if (next === shown) return;
      const last = shown;
      shown = next;
      document.title = next ? `${next.title} — ${title}` : title;
      if (!last) await open(next);
      else if (!next) await close(last);
      else await swap(next);
    }).catch((error) => {
      // Never leave the page half way through a move.
      console.error(error);
      location.reload();
    });
  }

  function go(search) {
    history.pushState(null, '', search || location.pathname);
    update();
  }

  document.addEventListener('click', (event) => {
    const a = event.target.closest('a[href^="?movie="], a[href="./"]');
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!a) {
      // A click anywhere else on a movie page closes it, unless it was meant for another link or for selecting text.
      if (location.search && detail.contains(event.target) && !event.target.closest('a, button') && !String(getSelection())) go('');
      return;
    }
    event.preventDefault();
    if (a.search === location.search) return;
    go(a.search);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && location.search && !event.defaultPrevented) go('');
  });
  window.addEventListener('popstate', update);

  return {
    /** Shows the movie in the address straight away. Returns false if there is none. */
    start() {
      shown = wanted();
      if (!shown) return false;
      list.pause(shown);
      home.hidden = true;
      detail.show(shown);
      detail.enter({ heading: true });
      document.title = `${shown.title} — ${title}`;
      return true;
    },
    update,
  };
}
