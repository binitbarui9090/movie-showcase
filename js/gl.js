// Small WebGL2 renderer shared by the loader, the movie list and the film images. No dependencies.
// Units are CSS pixels with the origin at the top left and y pointing down.

export const HEAD = '#version 300 es\nprecision highp float;\n';

// An image on a sheet of cloth: `bend` pushes the middle of the sheet ahead of its edges.
const SHEET_VS = `${HEAD}
in vec2 at;
uniform vec2 view, center, size, bend;
out vec2 uv;
void main(){
  vec2 p = center + at * size + bend * (1. - 4. * at.yx * at.yx);
  gl_Position = vec4(p.x / view.x * 2. - 1., 1. - p.y / view.y * 2., 0., 1.);
  uv = at + .5;
}`;

const SHEET_FS = `${HEAD}
in vec2 uv;
uniform sampler2D map;
uniform vec2 cover, focus;
uniform float light, grey;
out vec4 color;
void main(){
  vec3 c = texture(map, uv * cover + (1. - cover) * focus).rgb;
  c = mix(c, vec3(dot(c, vec3(.2126, .7152, .0722))), grey);
  color = vec4(c * light, 1.);
}`;

// The loading line, which swells into the wordmark by blending two distance fields.
const MARK_FS = `${HEAD}
in vec2 uv;
uniform sampler2D map;
uniform vec2 size;
uniform float reach, line, morph;
out vec4 color;
void main(){
  float word = (.5 - texture(map, uv).r) * 2. * reach;
  vec2 p = (uv - .5) * size;
  float full = size.x * .5 - reach;
  vec2 q = abs(vec2(p.x + full * (1. - line), p.y)) - vec2(full * line, .5);
  float bar = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
  float d = mix(bar, word, morph);
  float a = clamp(.5 - d / max(fwidth(d), .001), 0., 1.) * step(.001, line);
  color = vec4(vec3(1.) * a, a);
}`;

// Gradient noise: rounder shapes than value noise, without a visible grid.
export const SWIRL = `
vec2 slope(vec2 p){
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453) * 2. - 1.;
}
float swirl(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(dot(slope(i), f), dot(slope(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
             mix(dot(slope(i + vec2(0, 1)), f - vec2(0, 1)), dot(slope(i + 1.), f - 1.), u.x), u.y);
}
`;

// A picture on cloth: every corner of the grid can be pulled (shift.xy, px) and shaded (shift.z).
const CLOTH_VS = `${HEAD}
in vec2 at;
in vec3 shift;
uniform vec2 view, center, size, bend;
out vec2 uv, tug;
out float shade;
void main(){
  vec2 p = center + at * size + shift.xy + bend * (1. - 4. * at.yx * at.yx);
  gl_Position = vec4(p.x / view.x * 2. - 1., 1. - p.y / view.y * 2., 0., 1.);
  uv = at + .5;
  shade = shift.z;
  tug = shift.xy;
}`;

// A picture with some depth to it: near things follow the mouse further than far ones.
const PRINT_FS = `${HEAD}
in vec2 uv;
in float shade;
uniform sampler2D map, depth;
uniform vec2 cover, look;
uniform float light, grey;
out vec4 color;
void main(){
  vec2 p = uv;
  for (int i = 0; i < 6; i++) p = uv - look * (texture(depth, p).r - .35);
  p = (p - .5) * .955 + .5; // a little larger, so no edge comes into view
  vec3 c = texture(map, p * cover + (1. - cover) * .5).rgb;
  c = mix(c, vec3(dot(c, vec3(.2126, .7152, .0722))), grey);
  color = vec4(clamp(c * (1. + shade) * light, 0., 1.), 1.);
}`;

// A picture that soaks in from the middle: one soft cloud with a frayed edge.
const BLOOM_FS = `${HEAD}${SWIRL}
in vec2 uv, tug;
in float shade;
uniform sampler2D map;
uniform vec2 size, cover;
uniform float t, seed, beat, speck;
out vec4 color;
const mat2 TURN = mat2(.8, .6, -.6, .8);
const float BLOCK = 8.;
float chance(vec2 p){
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main(){
  vec2 p = (uv - .5) * size / length(size) * 2.; // 1 at the corners
  vec2 q = p * 1.9 + seed;
  float cloud = swirl(q);
  q = TURN * q * 2.1; cloud += swirl(q) * .5;
  q = TURN * q * 2.2; cloud += swirl(q) * .27;
  q = TURN * q * 2.3; cloud += swirl(q) * .15;
  q = TURN * q * 2.3; cloud += swirl(q) * .08;
  // The outline is calm while the cloud is small, so it starts as a single drop.
  float d = length(p) + clamp(cloud, -.8, .8) * mix(.1, .34, smoothstep(0., .45, t));
  float front = mix(-.08, 1.54, t) - d;
  float a = smoothstep(0., .26, front);

  // Just behind the front, and where the cloth is pulled, some blocks slip out of place before they settle.
  vec2 block = floor(uv * size / BLOCK);
  float fresh = (1. - smoothstep(.1, .62, front)) * (1. - smoothstep(.8, 1., t));
  float torn = min(length(tug) / 26., 1.);
  float slip = step(chance(block + beat * 17.), max(fresh * .55, torn * torn * .3));
  vec2 away = vec2(chance(block + beat + 5.) - .5, (chance(block + beat + 9.) - .5) * .4) * 34. * fresh - tug * 1.3 * torn;
  vec2 from = mix(uv, (block + .5) * BLOCK / size, slip * step(.5, chance(block + 3.))) + slip * away / size;
  vec3 c = texture(map, clamp(from, 0., 1.) * cover + (1. - cover) * .5, -.5).rgb;

  // Printed grain: one speck per pixel, with a little clumping.
  vec2 fleck = floor(uv * size / speck);
  float grain = chance(fleck) * .7 + chance(floor(fleck / 2.) + 70.) * .3;
  float dark = .18 * grain, pale = .08 * (1. - grain);
  c = c * (1. - dark - pale) + pale;
  color = vec4(clamp(c * (1. + shade), 0., 1.), 1.) * a;
}`;

export function build(gl, vs, fs) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'at');
  gl.bindAttribLocation(program, 1, 'shift');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`Shader failed: ${gl.getProgramInfoLog(program)}\n${logs}`);
  }
  const uniforms = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name, type } = gl.getActiveUniform(program, i);
    uniforms[name.replace('[0]', '')] = { at: gl.getUniformLocation(program, name), type };
  }
  return { program, uniforms };
}

/** Cells along each side of the grid that every picture is drawn on. */
export const GRID = 24;

function grid(gl, cols, rows) {
  const points = [];
  const index = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) points.push(x / cols - 0.5, y / rows - 0.5);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const a = y * (cols + 1) + x;
    const b = a + cols + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  return index.length;
}

export const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);

const FRAGMENTS = { sheet: SHEET_FS, mark: MARK_FS, bloom: BLOOM_FS, print: PRINT_FS };

/**
 * `kinds` lists what will be drawn, so nothing else is compiled.
 * Returns null when WebGL2 is unavailable, so callers can fall back to plain images.
 */
export function createStage(canvas, kinds) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!gl) return null;

  const programs = {};
  try {
    for (const kind of kinds) programs[kind] = build(gl, kind === 'bloom' || kind === 'print' ? CLOTH_VS : SHEET_VS, FRAGMENTS[kind]);
  } catch (error) {
    console.warn(error);
    return null;
  }
  const count = grid(gl, GRID, GRID);
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied
  gl.clearColor(0, 0, 0, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  let view = [1, 1];
  let shifts = null;

  function render(kind, values) {
    const { program, uniforms } = programs[kind];
    gl.useProgram(program);
    let unit = 0;
    for (const name in uniforms) {
      const { at, type } = uniforms[name];
      const value = values[name];
      if (type === gl.FLOAT) gl.uniform1f(at, value);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, value);
      else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value.id);
        gl.uniform1i(at, unit++);
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  }

  // Crop like object-fit: cover, as a scale on the texture coordinates.
  const crop = (box, texture) => {
    const shape = box[0] / box[1] / texture.aspect;
    return shape < 1 ? [shape, 1] : [1, 1 / shape];
  };

  const stage = {
    canvas,
    lost: false,

    /** Draw into a w by h area (CSS px) at the top left of the canvas. */
    frame(w, h, ratio) {
      view = [w, h];
      const pw = Math.round(w * ratio);
      const ph = Math.round(h * ratio);
      if (canvas.width < pw || canvas.height < ph) {
        canvas.width = Math.max(canvas.width, pw);
        canvas.height = Math.max(canvas.height, ph);
      }
      gl.viewport(0, canvas.height - ph, pw, ph);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    texture(source) {
      const id = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, id);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return { id, aspect: (source.naturalWidth || source.width) / (source.naturalHeight || source.height) };
    },

    drop(texture) { gl.deleteTexture(texture.id); },

    /** `box` is the shape the image is cropped to, like object-fit: cover, even while the sheet is narrower. */
    sheet(texture, { center, size, box = size, bend = [0, 0], focus = [0.5, 0.5], light = 1, grey = 0 }) {
      render('sheet', { map: texture, view, center, size, bend, cover: crop(box, texture), focus, light, grey });
    },

    mark(texture, { center, size, reach, line, morph }) {
      render('mark', { map: texture, view, center, size, bend: [0, 0], reach, line, morph });
    },

    /** Pulls the cloth of the next pictures into shape: x, y and shade for every corner of the grid. */
    drape(values) {
      if (!shifts) {
        shifts = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, shifts);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, shifts);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
    },

    /** A picture in the middle of the frame. `t` runs from 0 (nothing yet) to 1 (all of it), `beat` reshuffles the loose blocks, `speck` is the size of the grain. */
    bloom(texture, { size, t, seed, beat, speck }) {
      render('bloom', { map: texture, t, seed, beat, speck, view, center: [view[0] / 2, view[1] / 2], size, bend: [0, 0], cover: crop(size, texture) });
    },

    /** A picture in the middle of the frame. `look` is how far the nearest things have moved, in sizes of the picture. */
    print(texture, { size, bend, depth, look, light, grey }) {
      render('print', { map: texture, depth, look, light, grey, view, center: [view[0] / 2, view[1] / 2], size, bend, cover: crop(size, texture) });
    },

    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };

  /** Stands in for a missing depth map: everything equally far away. */
  const flat = document.createElement('canvas');
  flat.width = flat.height = 1;
  const pen = flat.getContext('2d');
  pen.fillStyle = 'rgb(89, 89, 89)';
  pen.fillRect(0, 0, 1, 1);
  stage.blank = stage.texture(flat);

  canvas.addEventListener('webglcontextlost', () => { stage.lost = true; });
  return stage;
}

// Exact squared distance along one line of a grid (Felzenszwalb and Huttenlocher).
function sweep(f, n, step, start, out) {
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  let k = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  const at = (i) => f[start + i * step];
  for (let q = 1; q < n; q++) {
    let s;
    do {
      const r = v[k];
      s = (at(q) + q * q - at(r) - r * r) / (2 * (q - r));
    } while (s <= z[k] && --k > -1);
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k += 1;
    out[q] = (q - v[k]) ** 2 + at(v[k]);
  }
  for (let q = 0; q < n; q++) f[start + q * step] = out[q];
}

/**
 * Turns the shapes on a canvas into a distance field, in red: 0.5 on the outline, more inside.
 * `reach` is the largest distance stored, in pixels of the canvas.
 */
function distanceField(canvas, reach) {
  const { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, w, h);
  const FAR = 1e9;
  const outside = new Float64Array(w * h);
  const inside = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = image.data[i * 4 + 3] / 255;
    outside[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
    inside[i] = a >= 1 ? FAR : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  const row = new Float64Array(Math.max(w, h));
  for (const field of [outside, inside]) {
    for (let x = 0; x < w; x++) sweep(field, h, w, x, row);
    for (let y = 0; y < h; y++) sweep(field, w, 1, y * w, row);
  }
  for (let i = 0; i < w * h; i++) {
    const d = Math.sqrt(outside[i]) - Math.sqrt(inside[i]);
    image.data[i * 4] = Math.round(255 * Math.min(1, Math.max(0, 0.5 - d / (2 * reach))));
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * The distance field of a line of text, which is what lets the loading line melt into it.
 * `reach` is the padding around the text, and also the largest distance stored (CSS px).
 */
export function textField({ text, font, size, width, height, reach, scale = 5 }) {
  const w = Math.ceil((width + reach * 2) * scale);
  const h = Math.ceil((height + reach * 2) * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = font.replace('SIZE', `${size * scale}px`);
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText(text);
  // Centre the ink rather than the em box, so the mark sits exactly on the line.
  ctx.fillText(
    text,
    (w - m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 2,
    (h + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
  );
  return distanceField(canvas, reach * scale);
}
