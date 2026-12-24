import { GRID } from './gl.js';

const SIDE = GRID + 1;
const COUNT = SIDE * SIDE;
const STEP = 1 / 120;  // seconds per step of the simulation

// Stiffness, damping, and how much each point follows its neighbours.
const PULL = { spring: 95, damp: 7, spread: 300 };  // along the cloth
const DENT = { spring: 42, damp: 7.5, spread: 210 }; // into the cloth, which only shows as shading

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** A sheet of cloth as a grid of small weights on springs. */
export function createFabric() {
  const make = () => ({ at: new Float32Array(COUNT), speed: new Float32Array(COUNT) });
  const across = make();
  const down = make();
  const dent = make();
  const shape = new Float32Array(COUNT * 3);
  let owed = 0;
  let still = true;

  function relax({ at, speed }, { spring, damp, spread }) {
    for (let j = 0, i = 0; j < SIDE; j++) {
      for (let k = 0; k < SIDE; k++, i++) {
        const here = at[i];
        const pull = (k ? at[i - 1] : here) + (k < GRID ? at[i + 1] : here)
          + (j ? at[i - SIDE] : here) + (j < GRID ? at[i + SIDE] : here) - 4 * here;
        speed[i] += (spread * pull - spring * here - damp * speed[i]) * STEP;
      }
    }
    let most = 0;
    for (let i = 0; i < COUNT; i++) {
      at[i] += speed[i] * STEP;
      most = Math.max(most, Math.abs(at[i]), Math.abs(speed[i]) * 0.08);
    }
    return most;
  }

  return {
    get still() { return still; },
    shape,

    /** The pointer moved by dx, dy and is now at x, y. The sheet is w by h. All in px. */
    push(x, y, dx, dy, w, h, radius = w * 0.24) {
      const far = Math.hypot(dx, dy);
      for (let j = 0, i = 0; j < SIDE; j++) {
        for (let k = 0; k < SIDE; k++, i++) {
          const a = ((k / GRID) * w - x) / radius;
          const b = ((j / GRID) * h - y) / radius;
          const near = Math.exp(-a * a - b * b);
          if (near < 0.004) continue;
          across.speed[i] += dx * near * 3.7;
          down.speed[i] += dy * near * 3.7;
          dent.speed[i] += Math.min(far, 60) * near * 0.075;
        }
      }
      still = false;
    },

    step(dt) {
      if (still) return;
      owed = Math.min(owed + dt, 0.05);
      let most = 1;
      while (owed >= STEP) {
        most = Math.max(relax(across, PULL), relax(down, PULL), relax(dent, DENT) * 10);
        owed -= STEP;
      }
      if (most < 0.06) {
        for (const { at, speed } of [across, down, dent]) { at.fill(0); speed.fill(0); }
        shape.fill(0);
        still = true;
        return;
      }
      for (let j = 0, i = 0; j < SIDE; j++) {
        for (let k = 0; k < SIDE; k++, i++) {
          // Light falls from above: the side of a fold that faces away goes darker.
          const above = dent.at[j ? i - SIDE : i];
          const below = dent.at[j < GRID ? i + SIDE : i];
          const lean = (below - above) * 1.9;
          shape[i * 3] = across.at[i];
          shape[i * 3 + 1] = down.at[i];
          shape[i * 3 + 2] = clamp(lean > 0 ? -lean : -lean * 0.35, -0.42, 0.14);
        }
      }
    },
  };
}
