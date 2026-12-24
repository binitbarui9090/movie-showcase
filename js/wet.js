import { HEAD, build } from './gl.js';

export const STEP = 1 / 120;  // seconds per step of the simulation
export const LIFE = 2;        // seconds until everything is dry again; the decay in FLOW_FS ends just before
const CELL = 4;               // size of one cell of the wet field (px)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Every shader below draws one rectangle: `box` is x, y, w, h in px from the top left of `view`.
const BOX_VS = `${HEAD}
in vec2 at;
uniform vec2 view;
uniform vec4 box;
out vec2 uv, spot;
void main(){
  spot = box.xy + at * box.zw;
  gl_Position = vec4(spot.x / view.x * 2. - 1., 1. - spot.y / view.y * 2., 0., 1.);
  uv = at;
}`;

// The wet field, on a coarse grid. xy: how far things are dragged (px), z: wet paper, w: soft ink.
const FLOW_FS = `${HEAD}
in vec2 spot;
uniform sampler2D field;
uniform vec2 view, moved, drag;
uniform vec4 stroke;
uniform float dt, radius, power;
out vec4 next;
vec4 peek(vec2 p){
  vec2 q = p / view;
  return texture(field, vec2(q.x, 1. - q.y)) * step(0., q.y) * step(q.y, 1.);
}
void main(){
  vec2 p = spot + moved;
  vec2 e = vec2(${CELL}., 0.);
  vec4 s = peek(p);
  // Wet ink creeps outwards...
  s = mix(s, (peek(p + e) + peek(p - e) + peek(p + e.yx) + peek(p - e.yx)) * .25, vec4(.22, .22, .1, .12));
  // ...and dries: the type first, the paper last.
  s.xy *= exp(-3. * dt);
  s.z = max(s.z * exp(-.8 * dt) - .24 * dt, 0.);
  s.w = max(s.w * exp(-1.3 * dt) - .25 * dt, 0.);
  // The brush wets everything between where it was and where it is.
  vec2 a = stroke.xy, b = stroke.zw - a;
  float h = clamp(dot(spot - a, b) / max(dot(b, b), .01), 0., 1.);
  float near = (1. - smoothstep(radius * .3, radius, length(spot - a - b * h)));
  float k = (1. - exp(-34. * dt)) * power;
  s.zw = max(s.zw, mix(s.zw, vec2(near), k));
  s.xy = mix(s.xy, drag, near * k * .6);
  next = s;
}`;

/**
 * A canvas with a field on it that gets wet under a brush and dries by itself. `shaders` read that field
 * to draw something. Returns null when the browser cannot do it.
 */
export function createWet(canvas, shaders) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const programs = {};
  try {
    for (const [kind, source] of Object.entries({ flow: FLOW_FS, ...shaders })) programs[kind] = build(gl, BOX_VS, source);
  } catch (error) {
    console.warn(error);
    return null;
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied
  gl.clearColor(0, 0, 0, 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  let fields = [];
  let grid = [1, 1];

  const wet = {
    gl,
    lost: false,

    texture() {
      const id = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, id);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return id;
    },

    /** Sets the size and dries everything. */
    resize(w, h, ratio) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      for (const { id, target } of fields) { gl.deleteTexture(id); gl.deleteFramebuffer(target); }
      grid = [Math.ceil(w / CELL), Math.ceil(h / CELL)];
      fields = [0, 1].map(() => {
        const id = wet.texture();
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, ...grid);
        const target = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, 0);
        return { id, target };
      });
      wet.dry();
    },

    dry() {
      for (const { target } of fields) { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.clear(gl.COLOR_BUFFER_BIT); }
    },

    /** One step of the simulation. */
    flow(values) {
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fields[1].target);
      gl.viewport(0, 0, ...grid);
      wet.draw('flow', { dt: STEP, ...values, box: [0, 0, ...values.view] });
      fields.reverse();
    },

    /** Starts a new picture on the canvas. */
    page() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
    },

    draw(kind, given) {
      const { program, uniforms } = programs[kind];
      const values = { ...given, field: fields[0].id };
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
          gl.bindTexture(gl.TEXTURE_2D, value);
          gl.uniform1i(at, unit++);
        }
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
  canvas.addEventListener('webglcontextlost', () => { wet.lost = true; });
  return wet;
}

/** The brush runs after the mouse, a little behind it, which rounds off jerky movement. */
export function createBrush() {
  const brush = {
    x: 0, y: 0, power: 0, speed: 0, down: false,
    drag: [0, 0],

    /** A new stroke starts where the mouse comes in. */
    start(x, y) { Object.assign(brush, { x, y, power: 0, drag: [0, 0], down: true }); },

    /** One step towards `goal`, or null when there is no mouse. Returns the stroke: from x, y to x, y. */
    follow(goal, moving, radius) {
      const from = [brush.x, brush.y];
      brush.speed = 0;
      if (goal && brush.down) {
        const k = 1 - Math.exp(-22 * STEP);
        const mx = (goal[0] - brush.x) * k;
        const my = (goal[1] - brush.y) * k;
        brush.x += mx;
        brush.y += my;
        // Only the hand paints: a page scrolling under a still mouse does not.
        brush.speed = moving ? Math.hypot(mx, my) / STEP : 0;
        const pull = Math.min(radius * 0.17, brush.speed * 0.012) / Math.max(brush.speed * STEP, 0.001);
        const ease = 1 - Math.exp(-14 * STEP);
        brush.drag = [brush.drag[0] + (mx * pull - brush.drag[0]) * ease, brush.drag[1] + (my * pull - brush.drag[1]) * ease];
      }
      const wanted = clamp((brush.speed - 8) / 90, 0, 1);
      brush.power += (wanted - brush.power) * (1 - Math.exp(-(wanted > brush.power ? 26 : 12) * STEP));
      return [...from, brush.x, brush.y];
    },
  };
  return brush;
}
