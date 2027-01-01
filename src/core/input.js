/**
 * Shared input helper (owned by Agent A).
 * Keyboard + pointer lock mouse state with per-frame edge detection.
 */
export function createInput(canvas) {
  const keysDown = new Set();
  const keysPressed = new Set();
  const mouseButtonsDown = new Set();
  const mouseButtonsPressed = new Set();
  const input = {
    dx: 0,
    dy: 0,
    locked: false,
    down(code) { return keysDown.has(code); },
    pressed(code) { return keysPressed.has(code); },
    mouseDown(button) { return mouseButtonsDown.has(button); },
    mousePressed(button) { return mouseButtonsPressed.has(button); },
    requestLock() {
      if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
        try { canvas.requestPointerLock(); } catch (e) { /* ignore */ }
      }
    },
    endFrame() {
      keysPressed.clear();
      mouseButtonsPressed.clear();
      input.dx = 0;
      input.dy = 0;
    },
  };

  window.addEventListener('keydown', (e) => {
    if (!keysDown.has(e.code)) keysPressed.add(e.code);
    keysDown.add(e.code);
    if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keysDown.delete(e.code); });
  window.addEventListener('blur', () => {
    keysDown.clear();
    mouseButtonsDown.clear();
  });

  canvas.addEventListener('mousedown', (e) => {
    if (!mouseButtonsDown.has(e.button)) mouseButtonsPressed.add(e.button);
    mouseButtonsDown.add(e.button);
  });
  window.addEventListener('mouseup', (e) => { mouseButtonsDown.delete(e.button); });
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas) {
      input.dx += e.movementX || 0;
      input.dy += e.movementY || 0;
    }
  });

  document.addEventListener('pointerlockchange', () => {
    input.locked = document.pointerLockElement === canvas;
    if (!input.locked) {
      mouseButtonsDown.clear();
    }
  });

  return input;
}
