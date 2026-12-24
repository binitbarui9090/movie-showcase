import { HEAD, pixelRatio } from './gl.js';
import { LIFE, STEP, createBrush, createWet } from './wet.js';

const DEPTH = [0.14, 0.046]; // how far you move with the mouse, in widths of the photo: in its small slot, and at full screen

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;

// The photo as a deep scene printed on something soft. You are a layer of your own in front of the sky, and
// follow the mouse while the sky goes the other way. The mouse also leaves a dent that catches the light on one side.
// `layers`: r is you, g is the sky you cover, which comes from the picture `sky`, b is the trees and the wall.
const PHOTO_FS = `${HEAD}
in vec2 uv, spot;
uniform sampler2D field, map, layers, sky;
uniform vec2 paper, cover, focus, look;
uniform float light, zoom, trees;
out vec4 color;
float dent(vec2 p){ float h = texture(field, vec2(p.x, 1. - p.y)).w; return h * h * (3. - 2. * h); }
vec2 crop(vec2 p){ return p * cover + (1. - cover) * focus; }
void main(){
  vec2 e = 7. / paper;
  vec2 slope = vec2(dent(uv + vec2(e.x, 0.)) - dent(uv - vec2(e.x, 0.)), dent(uv + vec2(0., e.y)) - dent(uv - vec2(0., e.y)));
  vec2 drag = texture(field, vec2(uv.x, 1. - uv.y)).xy;
  vec2 from = (uv - .5) * zoom + .5 - (drag * 1.5 + slope * 26.) / paper;
  vec2 far = from + look * .3;
  for (int i = 0; i < 4; i++) far = from + look * (.3 - trees * texture(layers, crop(far)).b);
  vec2 near = crop(from - look * .55);
  far = crop(far);
  vec3 c = mix(texture(map, far).rgb, texture(sky, far).rgb, texture(layers, far).g);
  c = mix(c, texture(map, near).rgb, texture(layers, near).r) * light;
  // Light comes from the moon, above and a little to the left.
  float fold = clamp(dot(slope, vec2(.42, .9)) * 1.9, -1., 1.);
  float shine = max(fold, 0.), dark = max(-fold, 0.);
  c *= 1. + shine * .55 - dark * .72;
  c += shine * vec3(.050, .064, .088);
  float grit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
  color = vec4(c + grit / 255., 1.);
}`;

/**
 * Draws the portrait over its plain <img>, which stays underneath for when there is no WebGL.
 * hero.js says where; returns null when the browser cannot do it.
 */
export function createPortrait({ root, img, focus, onLost }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'portrait__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const wet = createWet(canvas, { photo: PHOTO_FS });
  if (!wet) return null;
  img.after(canvas);

  const { gl } = wet;
  const brush = createBrush();
  const look = { x: 0, y: 0, near: 0 };  // eased position of the mouse, -1 to 1, and how far it has come in
  let mouse = null;
  let picture = null;
  let place = null;    // x, y, w, h in the stage, light, and t: 0 in the slot, 1 at full screen
  let view = [0, 0];
  let wetUntil = 0;
  let owed = 0;
  let lastTime = 0;
  let running = false;

  function upload(source) {
    const id = wet.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return id;
  }

  // The wet field is stuck to the photo, whatever size the photo has at the moment.
  const radius = () => clamp((view[0] * 0.05 * view[0]) / place.w, view[0] * 0.05, view[0] * 0.3);
  function hand() {
    if (!mouse) return null;
    const home = root.getBoundingClientRect();
    return [((mouse.x - home.left - place.x) / place.w) * view[0], ((mouse.y - home.top - place.y) / place.h) * view[1]];
  }

  function draw() {
    const { x, y, w, h, light, t } = place;
    const shape = w / h / (img.naturalWidth / img.naturalHeight);
    const far = mix(...DEPTH, t);
    wet.page();
    wet.draw('photo', {
      view, box: [x, y, w, h], paper: view, focus, light,
      ...picture,
      cover: shape < 1 ? [shape, 1] : [1, 1 / shape],
      look: [look.x * far, (look.y * far * w) / h],
      // Held back where that would tear them, and a little larger while it moves, so no edge comes into view.
      trees: 0.3 * Math.min(1, DEPTH[1] / far),
      zoom: 1 - 0.62 * DEPTH[1] * look.near,
    });
  }

  function tick(time) {
    running = false;
    if (!picture || !place || !view[0] || wet.lost) return;
    const dt = clamp((time - lastTime) / 1000, 0, 1 / 20);
    lastTime = time;

    owed += dt;
    const now = performance.now();
    while (owed >= STEP) {
      owed -= STEP;
      const stroke = brush.follow(hand(), mouse?.moved, radius());
      if (mouse && brush.speed < 8) mouse.moved = false;
      if (brush.power > 0.01) wetUntil = now + LIFE * 1000;
      if (wetUntil > now) wet.flow({ view, radius: radius(), moved: [0, 0], power: brush.power, stroke, drag: brush.drag });
    }

    const ease = 1 - Math.exp(-4.2 * dt);
    const goal = mouse ? { x: mouse.lookX, y: mouse.lookY, near: 1 } : { x: 0, y: 0, near: look.near };
    let far = 0;
    for (const key in look) {
      look[key] += (goal[key] - look[key]) * ease;
      far = Math.max(far, Math.abs(goal[key] - look[key]));
    }
    draw();
    if (far > 0.0015 || wetUntil > now || mouse?.moved) request();
  }

  function request() {
    running = true;
    requestAnimationFrame(tick);
  }

  function wake() {
    if (running || !picture) return;
    lastTime = performance.now() - 16;
    owed = 0;
    request();
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || !place || place.gone || !root.clientWidth) return;
    if (document.documentElement.classList.contains('is-loading')) return; // the loader still draws it, at rest
    if (mouse && mouse.x === event.clientX && mouse.y === event.clientY) return; // sent by a scroll
    mouse = {
      x: event.clientX, y: event.clientY, moved: true,
      lookX: (event.clientX / window.innerWidth) * 2 - 1, lookY: (event.clientY / window.innerHeight) * 2 - 1,
    };
    const [x, y] = hand();
    const room = radius();
    const over = x > -room && x < view[0] + room && y > -room && y < view[1] + room;
    if (!over) brush.down = false;
    else if (!brush.down) brush.start(x, y);
    wake();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { mouse = null; brush.down = false; wake(); });

  canvas.addEventListener('webglcontextlost', () => { canvas.remove(); portrait.ready = false; onLost(); });

  const load = (src) => {
    const image = new Image();
    image.src = src;
    return image.decode().then(() => image);
  };
  const portrait = {
    ready: false,

    /** Resolves once the photo is on the canvas. */
    loaded: Promise.all([load(img.dataset.layers), load(img.dataset.sky), img.decode()]).then(([layers, sky]) => {
      if (wet.lost) return;
      picture = { map: upload(img), layers: upload(layers), sky: upload(sky) };
      portrait.ready = true;
      if (place) draw();
    }),

    resize(w, h) {
      if (wet.lost || !w || !h) return;
      view = [w, h];
      wetUntil = 0;
      wet.resize(w, h, pixelRatio());
    },

    place(next) {
      place = next;
      if (!place.gone) wake();
    },
  };
  return portrait;
}
