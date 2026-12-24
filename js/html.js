// Pieces of markup shared by the list and the details page.

export const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const two = (n) => String(n).padStart(2, '0');
export const link = (movie) => `?movie=${movie.slug}`;

/** The big "M.01  IM" of a movie. The list and the details page share it, so one can turn into the other. */
export const heading = (movie) => `
  <span class="row__code" aria-hidden="true">M.${two(movie.rank)}</span>
  <span class="row__initials" aria-hidden="true">${escape(movie.code)}</span>`;
