// Sizes lines of display type so their ink runs exactly from edge to edge of a box.

export const DISPLAY = '800 SIZE Archivo, "DIN Condensed", "Arial Narrow", sans-serif';
const CAP = 0.686;  // cap height of Archivo, in em
const GAP = 0.077;  // space between two lines, in em; keep in step with .line in style.css

const pen = document.createElement('canvas').getContext('2d');

export function ink(text, size = 100) {
  pen.font = DISPLAY.replace('SIZE', `${size}px`);
  return pen.measureText(text);
}

/**
 * Each block holds .line > span. Every line is stretched to the block's width, then the
 * whole block is scaled down if it is taller than `limit(block)`.
 */
export function fitLines(blocks, limit) {
  const jobs = blocks.map((block) => ({
    max: limit(block),
    width: block.clientWidth,
    lines: [...block.querySelectorAll('.line > span')].map((el) => ({ el, text: el.textContent.toUpperCase() })),
  }));
  for (const { lines } of jobs) for (const { el } of lines) { el.style.fontSize = '100px'; el.style.marginLeft = '0'; }
  for (const { lines } of jobs) {
    for (const line of lines) {
      const last = ink(line.text.at(-1));
      line.left = -ink(line.text[0]).actualBoundingBoxLeft;
      line.width = line.el.offsetWidth - line.left - (last.width - last.actualBoundingBoxRight);
    }
  }
  for (const { max, width, lines } of jobs) {
    const sizes = lines.map((line) => (100 * width) / line.width);
    const tall = sizes.reduce((sum, size, i) => sum + size * (CAP + (i ? GAP : 0)), 0);
    const scale = Math.min(1, max / tall);
    lines.forEach(({ el, left }, i) => {
      const size = sizes[i] * scale;
      el.style.fontSize = `${size}px`;
      el.parentElement.style.fontSize = `${size}px`;
      el.style.marginLeft = `${(-left * size) / 100}px`;
    });
  }
}
