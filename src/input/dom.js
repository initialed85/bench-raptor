/**
 * DOM binding for the input router: keyboard on window, mouse fire on the
 * canvas, and pointer-driven touch controls (virtual joystick on the left
 * half, fire button on the right half). No game rules here — events are
 * forwarded into the router and it is main.js that polls it.
 *
 * Touch controls only appear on touch-capable devices (see
 * `isTouchDevice`); desktop keyboard/mouse stays primary.
 */
import { GAME_KEYS } from './router.js';

export function isTouchDevice(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return false;
  if (win.matchMedia && win.matchMedia('(pointer: coarse)').matches) return true;
  if ('ontouchstart' in win) return true;
  return Boolean(win.navigator && win.navigator.maxTouchPoints > 0);
}

/**
 * Attach listeners. `elements` may omit the touch controls (desktop
 * markup/tests). Returns a dispose() that removes every listener.
 */
export function bindInput(router, { canvas, touchControls, joystickZone, joystick, knob, fireButton } = {}) {
  const disposers = [];
  const on = (target, type, fn, options) => {
    target.addEventListener(type, fn, options);
    disposers.push(() => target.removeEventListener(type, fn, options));
  };

  const onKeyDown = (event) => {
    if (!GAME_KEYS.has(event.code)) return;
    event.preventDefault();
    router.keyDown(event.code, { repeat: event.repeat });
  };
  const onKeyUp = (event) => {
    if (!GAME_KEYS.has(event.code)) return;
    router.keyUp(event.code);
  };
  on(window, 'keydown', onKeyDown);
  on(window, 'keyup', onKeyUp);
  on(window, 'blur', () => router.releaseAll());

  if (canvas) {
    const onPointerDown = (event) => {
      if (event.pointerType === 'touch') return; // touch uses the zones below
      canvas.focus?.();
      router.setPointerFire(true);
    };
    const onPointerEnd = () => router.setPointerFire(false);
    on(canvas, 'pointerdown', onPointerDown);
    on(canvas, 'pointerup', onPointerEnd);
    on(canvas, 'pointercancel', onPointerEnd);
    on(canvas, 'pointerleave', onPointerEnd);
    on(canvas, 'contextmenu', (event) => event.preventDefault());
  }

  if (touchControls && joystickZone && joystick && knob) {
    const RADIUS = 48; // px of travel from the joystick origin
    let joyId = null;
    let origin = { x: 0, y: 0 };

    const setKnob = (dx, dy) => {
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    };
    const onJoyDown = (event) => {
      if (event.pointerType === 'mouse') return;
      event.preventDefault();
      joyId = event.pointerId;
      origin = { x: event.clientX, y: event.clientY };
      joystick.style.left = `${origin.x}px`;
      joystick.style.top = `${origin.y}px`;
      joystick.style.opacity = '1';
      joystick.setPointerCapture?.(event.pointerId);
      setKnob(0, 0);
    };
    const onJoyMove = (event) => {
      if (event.pointerId !== joyId) return;
      let dx = event.clientX - origin.x;
      let dy = event.clientY - origin.y;
      const len = Math.hypot(dx, dy);
      if (len > RADIUS) { dx *= RADIUS / len; dy *= RADIUS / len; }
      setKnob(dx, dy);
      router.setTouchVector(dx / RADIUS, dy / RADIUS);
    };
    const onJoyEnd = (event) => {
      if (event.pointerId !== joyId) return;
      joyId = null;
      joystick.style.opacity = '0';
      setKnob(0, 0);
      router.setTouchVector(0, 0);
    };
    // Move/up go on window: pointer capture retargets them to the
    // joystick visual, so zone-only listeners would miss the drag.
    on(joystickZone, 'pointerdown', onJoyDown);
    on(window, 'pointermove', onJoyMove);
    on(window, 'pointerup', onJoyEnd);
    on(window, 'pointercancel', onJoyEnd);

    if (fireButton) {
      const onFireDown = (event) => {
        if (event.pointerType === 'mouse') return;
        event.preventDefault();
        router.setTouchFire(true);
        fireButton.classList.add('active');
      };
      const onFireEnd = () => {
        router.setTouchFire(false);
        fireButton.classList.remove('active');
      };
      on(fireButton, 'pointerdown', onFireDown);
      on(fireButton, 'pointerup', onFireEnd);
      on(fireButton, 'pointercancel', onFireEnd);
      on(fireButton, 'pointerleave', onFireEnd);
    }
  }

  return () => disposers.forEach((dispose) => dispose());
}
