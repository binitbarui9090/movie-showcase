import { HEAD, SWIRL, pixelRatio } from './gl.js';
import { LIFE, STEP, createBrush, createWet } from './wet.js';

const HURRY = 3.4;     // times faster it dries when the page changes
const DETAIL = 0.5;    // resolution of the blurred big type

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

const WASH_FS = `${HEAD}
in vec2 spot;
uniform sampler2D field;
uniform vec2 view;
uniform vec4 wash;
out vec4 color;
void main(){
  float wet = texture(field, vec2(spot.x, view.y - spot.y) / view).z;
  float grit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  float a = smoothstep(0., .7, wet) * wash.a + grit / 255. * step(.004, wet);
  color = vec4(wash.rgb * a, a);
}`;

// The type of one block. `map` is sharp, `soft` holds three blurs of it, each about twice as wide as the last.
const TYPE_FS = `${HEAD}${SWIRL}
in vec2 uv, spot;
uniform sampler2D field, map, soft;
uniform vec2 view;
uniform vec4 box;
uniform float radius, top, bend, fade;
uniform vec3 tint;
out vec4 color;
void main(){
  vec4 s = texture(field, vec2(spot.x, view.y - spot.y) / view);
  float deep = s.w;
  vec2 paper = vec2(spot.x, spot.y + top) / radius; // fixed to the page, so it scrolls along
  vec2 sway = vec2(swirl(paper * 1.1), swirl(paper * 1.1 + 40.)) * radius * .16;
  vec2 q = uv - (s.xy + sway * deep) * bend / box.zw;
  float level = smoothstep(0., 1., deep) * 2.6;
  vec3 blur = texture(soft, q).rgb;
  float ink = mix(texture(map, q).r, blur.r, min(level, 1.));
  ink = mix(ink, blur.g, clamp(level - 1., 0., 1.));
  ink = mix(ink, blur.b, clamp(level - 2., 0., 1.));
  // Where it is wettest the ink thins out, in large soft patches.
  float thin = smoothstep(.2, 1., deep) * smoothstep(-.42, .4, swirl(paper * .62 + s.xy / radius * .5 + 9.));
  ink *= 1. - fade * thin;
  color = vec4(tint * ink, ink);
}`;

/** Blurs a w by h picture in place. Three box blurs in a row come very close to a Gaussian. */
function blur(data, w, h, sigma) {
  const reach = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  const line = new Float32Array(Math.max(w, h));
  const pass = (start, step, n) => {
    for (let i = 0; i < n; i++) line[i] = data[start + i * step];
    let sum = 0;
    for (let i = 0; i <= reach && i < n; i++) sum += line[i];
    for (let i = 0; i < n; i++) {
      data[start + i * step] = sum / (reach * 2 + 1);
      if (i + reach + 1 < n) sum += line[i + reach + 1];
      if (i - reach >= 0) sum -= line[i - reach];
    }
  };
  for (let i = 0; i < 3; i++) {
    for (let y = 0; y < h; y++) pass(y * w, 1, w);
    for (let x = 0; x < w; x++) pass(x, w, h);
  }
  return data;
}

function createPrinter(canvas) {
  const wet = createWet(canvas, { wash: WASH_FS, type: TYPE_FS });
  if (!wet) return null;
  const { gl } = wet;
  return {
    get lost() { return wet.lost; },
    resize: wet.resize,
    flow: wet.flow,
    dry() { wet.dry(); wet.page(); },
    page(view, wash, zones) { wet.page(); for (const box of zones) wet.draw('wash', { view, wash, box }); },
    type(values) { wet.draw('type', values); },

    /** One byte per pixel, from a canvas with white type on black. */
    sharp(source) {
      const id = wet.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, source);
      return id;
    },

    soft(data, w, h) {
      const id = wet.texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, w, h, 0, gl.RGB, gl.UNSIGNED_BYTE, data);
      return id;
    },

    drop(id) { gl.deleteTexture(id); },
  };
}

/** Text to paint on: elements that move together. `big` type keeps its paint while the page changes. */
export const block = (els, big = false) => ({ els: [els].flat(), big });

/**
 * Type goes soft and wet under the mouse. One canvas on top draws it; the real text stays in the page
 * underneath and is hidden only while it is wet. `wash` is the colour of wet paper, `depth` says how
 * far the text floats from its place.
 */
export function createInk({ wash, depth }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ink';
  canvas.setAttribute('aria-hidden', 'true');
  const printer = createPrinter(canvas);
  if (!printer) return null;

  const places = [];    // used when the mouse gets there and nothing else is attached
  let root = null;
  let items = [];
  let sheets = [];      // the parts of the root that count as paper; the rest never gets a wash
  const brush = createBrush();
  let mouse = null;     // where the mouse is, on the screen
  let view = [0, 0];
  let radius = 0;
  let ratio = 1;
  let top = 0;          // of the canvas, in the root
  let owed = 0;
  let lastTime = 0;
  let running = false;
  let hurry = 1;        // how much faster than usual it dries
  let shut = false;     // while the page is changing the mouse does not paint

  function layout() {
    ratio = pixelRatio();
    view = [root.clientWidth, Math.min(window.innerHeight, root.clientHeight)];
    if (!view[0] || !view[1]) { view = [0, 0]; return false; }
    radius = document.documentElement.clientWidth * 0.052;
    canvas.style.width = `${view[0]}px`;
    canvas.style.height = `${view[1]}px`;
    items.forEach(measure);
    printer.resize(...view, ratio);
    return true;
  }

  const place = (el) => {
    const home = root.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return [box.left - home.left, box.top - home.top, box.width, box.height];
  };

  // Where a block is, with room around it for the blur, and how strongly it reacts: small type stays readable.
  function measure(item) {
    let [left, up, right, down] = [Infinity, Infinity, -Infinity, -Infinity];
    let size = 0;
    for (const el of item.els) {
      const [x, y, w, h] = place(el);
      if (!w || !h) continue;
      const [dx, dy] = depth.at(el);
      left = Math.min(left, x - dx);
      up = Math.min(up, y - dy);
      right = Math.max(right, x - dx + w);
      down = Math.max(down, y - dy + h);
      size = Math.max(size, parseFloat(getComputedStyle(el.querySelector('.line > span') ?? el).fontSize));
    }
    item.box = null;
    if (!size) return;
    item.reach = Math.min(radius, size * 0.9);              // of the widest blur, in relation to the brush
    item.bend = clamp(size / radius, 0.24, 1);
    const pad = Math.ceil(radius * 0.6 * item.bend + 4);
    const snap = (v) => Math.floor(v * ratio) / ratio;      // whole pixels, so drawn type lands exactly on real type
    const x = snap(left - pad);
    const y = snap(up - pad);
    item.box = [x, y, snap(right + pad + 1) - x, snap(down + pad + 1) - y];
  }

  // Every word of a block: the text, its font and where the browser drew it.
  function read(item) {
    const words = [];
    const home = root.getBoundingClientRect();
    const range = document.createRange();
    for (const el of item.els) {
      const [dx, dy] = depth.at(el);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const style = getComputedStyle(node.parentElement);
        const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const add = (from, to) => {
          range.setStart(node, from);
          range.setEnd(node, to);
          const boxes = range.getClientRects();
          if (!boxes.length) return;
          // A word that runs on in the next line goes letter by letter.
          if (boxes.length > 1 && to - from > 1) { for (let i = from; i < to; i++) add(i, i + 1); return; }
          const text = node.data.slice(from, to);
          words.push({
            text: style.textTransform === 'uppercase' ? text.toUpperCase() : text,
            font,
            x: boxes[0].left - home.left - dx,
            y: boxes[0].top - home.top - dy,
          });
        };
        for (const { 0: word, index } of node.data.matchAll(/\S+/g)) add(index, index + word.length);
      }
    }
    return words;
  }

  // White on black, drawn where the browser drew it.
  function lettering([left, up, w, h], words, scale, readable = false) {
    const sheet = document.createElement('canvas');
    sheet.width = Math.round(w * scale);
    sheet.height = Math.round(h * scale);
    const ctx = sheet.getContext('2d', { willReadFrequently: readable });
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.scale(sheet.width / w, sheet.height / h);
    ctx.fillStyle = '#fff';
    for (const { text, font, x, y } of words) {
      if (ctx.font !== font) ctx.font = font;
      // Browsers round the height of a font above its baseline.
      ctx.fillText(text, x - left, y - up + Math.round(ctx.measureText(text).fontBoundingBoxAscent));
    }
    return sheet;
  }

  function print(item) {
    if (item.print) return item.print;
    const words = read(item);
    const scale = item.bend < 1 ? ratio : DETAIL;
    const small = lettering(item.box, words, scale, true);
    const { width: w, height: h } = small;
    const pixels = small.getContext('2d').getImageData(0, 0, w, h).data;
    const layer = new Float32Array(w * h);
    for (let i = 0; i < layer.length; i++) layer[i] = pixels[i * 4];
    const data = new Uint8Array(w * h * 3);
    // Blurring a blur adds up, so each round only brings what is missing.
    let done = 0;
    [0.035, 0.075, 0.15].forEach((share, channel) => {
      const sigma = share * item.reach * scale;
      blur(layer, w, h, Math.sqrt(sigma ** 2 - done ** 2));
      done = sigma;
      for (let i = 0; i < layer.length; i++) data[i * 3 + channel] = layer[i] + 0.5;
    });
    item.print = { map: printer.sharp(lettering(item.box, words, ratio)), soft: printer.soft(data, w, h) };
    return item.print;
  }

  function draw(item, tint) {
    const { map, soft } = print(item);
    const [x, y, w, h] = item.box;
    const [dx, dy] = depth.at(item.els[0]);
    printer.type({
      view, radius, top, map, soft, tint,
      bend: item.bend, fade: item.bend < 1 ? 0.55 : 0.74, box: [x + dx, y + dy - top, w, h],
    });
  }

  const wet = (item, on) => {
    if (item.wet === on) return;
    item.wet = on;
    for (const el of item.els) el.classList.toggle('is-wet', on);
  };

  // Where the mouse is, in the root.
  function hand() {
    if (!mouse) return null;
    const home = root.getBoundingClientRect();
    return [mouse.x - home.left, mouse.y - home.top];
  }

  function tick(time) {
    if (!root?.clientWidth || !view[0]) { stop(); return; }
    const now = performance.now();
    owed += clamp((time - lastTime) / 1000, 0, 1 / 20) * hurry;
    lastTime = time;

    // The canvas covers the part of the root on screen, and moves along with it in between frames.
    const last = top;
    top = Math.round(clamp(-root.getBoundingClientRect().top, 0, root.clientHeight - view[1]));
    let moved = top - last;
    if (moved) canvas.style.transform = `translateY(${top}px)`;

    while (owed >= STEP || moved) {
      const [x, y] = brush.follow(hand(), mouse?.moved, radius);
      if (mouse && brush.speed < 8) mouse.moved = false;
      if (brush.power > 0.01) {
        const far = radius * 1.7;
        const [left, right] = [Math.min(x, brush.x) - far, Math.max(x, brush.x) + far];
        const [low, high] = [Math.min(y, brush.y) - far, Math.max(y, brush.y) + far];
        for (const item of items) {
          if (!item.box) continue;
          const [ix, iy, iw, ih] = item.box;
          if (ix < right && ix + iw > left && iy < high && iy + ih > low) item.until = now + LIFE * 1000;
        }
      }
      printer.flow({
        view, radius, moved: [0, moved], power: brush.power,
        stroke: [x, y - top, brush.x, brush.y - top], drag: brush.drag,
      });
      moved = 0;
      owed = Math.max(0, owed - STEP);
    }

    let fresh = 1; // only so many are drawn for the first time in one frame; the others wait their turn, still dry
    for (const item of items) {
      if (item.still && !item.still()) item.until = 0;
      if (item.until > now && !item.print && fresh-- > 0) print(item);
      wet(item, item.until > now && Boolean(item.print));
    }
    printer.page(view, wash, sheets.map((el) => {
      const [x, y, w, h] = place(el);
      return [x, y - top, w, h];
    }));
    for (const item of items) {
      if (!item.wet || item.box[1] > top + view[1] || item.box[1] + item.box[3] < top) continue;
      draw(item, getComputedStyle(item.els[0]).color.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255));
    }
    running = Boolean(mouse?.moved) || items.some((item) => item.until > now) || now < lastWet();
    if (running) requestAnimationFrame(tick);
    else stop();
  }

  // Paper without type on it dries too, before the canvas goes away.
  let painted = 0;
  function lastWet() {
    if (brush.power > 0.01) painted = performance.now();
    return painted + (LIFE * 1000) / hurry;
  }

  function stop() {
    running = false;
    painted = 0;
    for (const item of items) { item.until = 0; wet(item, false); }
    canvas.style.visibility = 'hidden';
    if (!printer.lost) printer.dry();
  }

  function wake() {
    if (running || printer.lost) return;
    running = true;
    canvas.style.visibility = '';
    owed = 0;
    lastTime = performance.now() - 16;
    requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || printer.lost || shut) return;
    if (!root?.contains(event.target)) {
      const next = places.find((spot) => spot.root.contains(event.target));
      if (!next) { lift(); return; }
      ink.attach(next.root, next.items);
    }
    if (mouse && mouse.x === event.clientX && mouse.y === event.clientY) return; // sent by a scroll
    mouse = { x: event.clientX, y: event.clientY, moved: true };
    if (!view[0] && !layout()) return;
    if (!brush.down) brush.start(...hand());
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', lift);

  function lift() { mouse = null; brush.down = false; }

  function reset() {
    stop();
    for (const item of items) {
      if (item.print && !printer.lost) { printer.drop(item.print.map); printer.drop(item.print.soft); }
      item.print = null;
    }
    view = [0, 0];
    brush.down = false;
  }
  canvas.addEventListener('webglcontextlost', () => { reset(); canvas.remove(); });

  let settle = 0;
  const ink = {
    /** Works on these blocks inside `place` from now on. Without arguments it stops. */
    attach(place = null, blocks = [], paper = [place]) {
      reset();
      lift();
      shut = false;
      hurry = 1;
      root = place;
      sheets = paper;
      items = [];
      ink.add(blocks);
      if (root && !printer.lost) root.append(canvas);
      else canvas.remove();
    },

    /** More blocks in the same place. */
    add(blocks) {
      for (const item of blocks) {
        Object.assign(item, { until: 0, print: null, wet: false, box: null });
        if (view[0]) measure(item);
        items.push(item);
      }
    },

    /** Attaches by itself as soon as the mouse gets to this place. The first one that shows gets ready now. */
    offer(place, blocks) {
      places.push({ root: place, items: blocks });
      if (root || !place.clientWidth) return;
      ink.attach(place, blocks);
      ink.prepare();
    },

    /** The page is about to change: everything dries at once, except the big type in `el`, which dries quickly. */
    keep(el) {
      const now = performance.now();
      for (const item of items) {
        item.until = item.big && el?.contains(item.els[0]) ? now + Math.max(0, item.until - now) / HURRY : 0;
        if (!item.until) wet(item, false);
      }
      lift();
      brush.power = 0; // or the rest of the stroke would wet it all again
      shut = true;
      hurry = HURRY;
    },

    /** Draws the type ahead of time, one block at a time, so the first touch never has to wait. */
    async prepare() {
      shut = false;
      hurry = 1;
      if (printer.lost || !root?.clientWidth || (!view[0] && !layout())) return;
      const place = root;
      const { 0: width } = view;
      const same = () => !printer.lost && root === place && view[0] === width;
      let first = null;
      for (const item of [...items]) {
        if (!same()) return;
        if (!item.box || item.print) continue;
        print(item);
        first ??= item;
        await pause(24);
      }
      if (!first || !same() || running) return;
      // One invisible frame, so the shaders are warm before the first touch.
      printer.flow({ view, radius, moved: [0, 0], power: 0, stroke: [0, 0, 0, 0], drag: [0, 0] });
      printer.page(view, wash, [[0, 0, ...view]]);
      draw(first, [0, 0, 0]);
      printer.dry();
    },
  };
  window.addEventListener('resize', () => {
    reset();
    clearTimeout(settle);
    settle = setTimeout(ink.prepare, 300);
  });
  return ink;
}
