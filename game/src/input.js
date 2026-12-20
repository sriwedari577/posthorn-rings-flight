// Keyboard and mouse controls. Keys give deliberate, stepped control; holding the
// mouse button and dragging (or simply moving with the button down) banks and
// pitches toward the pointer, flight-stick style.

export function createInput(canvas, hooks) {
  const keys = new Set();
  const input = { pitch: 0, bank: 0, throttleDelta: 0, drop: false, brake: false };
  let mouseDown = false;
  let mouseX = 0.5;
  let mouseY = 0.5;
  let dropQueued = false;

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    if (k === ' ' || k === 'x') dropQueued = true;
    if (k === 'enter') hooks.onConfirm();
    if (k === 'c') hooks.onToggleView();
    if (k === 'm') hooks.onToggleMute();
    if (k === 'p') hooks.onTogglePause();
    if (k === 'r') hooks.onRestart();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => { keys.clear(); mouseDown = false; });

  canvas.addEventListener('pointerdown', (e) => {
    mouseDown = true;
    mouseX = e.clientX / window.innerWidth;
    mouseY = e.clientY / window.innerHeight;
    hooks.onPointer();
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });
  window.addEventListener('pointermove', (e) => {
    mouseX = e.clientX / window.innerWidth;
    mouseY = e.clientY / window.innerHeight;
  });
  canvas.addEventListener('dblclick', () => { dropQueued = true; });

  // Read once per frame; converts held keys and mouse position into flight axes.
  input.read = () => {
    let bank = 0;
    let pitch = 0;
    if (keys.has('a') || keys.has('arrowleft')) bank -= 1;
    if (keys.has('d') || keys.has('arrowright')) bank += 1;
    if (keys.has('w') || keys.has('arrowup')) pitch += 1; // W climbs, like pulling the stick
    if (keys.has('s') || keys.has('arrowdown')) pitch -= 1;
    if (mouseDown) {
      bank += (mouseX - 0.5) * 2.4;
      pitch += (0.5 - mouseY) * 2.2;
    }
    input.bank = Math.max(-1, Math.min(1, bank));
    input.pitch = Math.max(-1, Math.min(1, pitch));
    input.throttleDelta = (keys.has('shift') || keys.has('e') ? 1 : 0)
      - (keys.has('control') || keys.has('q') ? 1 : 0);
    input.brake = keys.has('b');
    input.drop = dropQueued;
    dropQueued = false;
    return input;
  };
  return input;
}
