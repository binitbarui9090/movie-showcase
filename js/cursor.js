/** A few words that follow the mouse, to say what a click does. Not for touch screens. */
export function createCursor(text) {
  const label = document.createElement('span');
  label.className = 'cursor';
  label.setAttribute('aria-hidden', 'true');
  label.innerHTML = '<span></span>';
  label.firstChild.textContent = text;
  document.body.append(label);

  const at = { x: 0, y: 0 };
  let mouse = null;
  let on = false;
  let running = false;
  let lastTime = 0;

  // Links do something else, so the words step aside for them.
  function update() {
    const under = mouse && document.elementFromPoint(mouse.x, mouse.y);
    label.classList.toggle('is-shown', Boolean(on && under && !under.closest('a, button')));
  }

  function tick(now) {
    const k = 1 - Math.exp((-18 * Math.min(now - lastTime, 50)) / 1000);
    lastTime = now;
    at.x += (mouse.x - at.x) * k;
    at.y += (mouse.y - at.y) * k;
    // The words never leave the window.
    const room = document.documentElement.clientWidth - label.offsetWidth - 20;
    label.style.transform = `translate(${Math.min(at.x, room).toFixed(2)}px, ${at.y.toFixed(2)}px)`;
    running = on && Math.hypot(mouse.x - at.x, mouse.y - at.y) > 0.1;
    if (running) requestAnimationFrame(tick);
  }

  function wake() {
    if (running || !mouse || !on) return;
    running = true;
    lastTime = performance.now() - 16;
    requestAnimationFrame(tick);
  }

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const first = !mouse;
    mouse = { x: event.clientX, y: event.clientY };
    if (first || !on) Object.assign(at, mouse);
    if (on) { update(); wake(); }
  }, { passive: true });
  window.addEventListener('scroll', () => { if (on) update(); }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => label.classList.remove('is-shown'));

  return {
    show() { on = true; update(); wake(); },
    hide() { on = false; label.classList.remove('is-shown'); },
  };
}
