import {
  INPUT_DOWN,
  INPUT_HEAVY,
  INPUT_JUMP,
  INPUT_LEFT,
  INPUT_LIGHT,
  INPUT_NONE,
  INPUT_RIGHT,
  INPUT_SHIELD,
  INPUT_UP,
} from '../engine/inputs.js';

/**
 * Keyboard bindings for local 1v1 (P1 on WASD+FGH, P2 on Arrows+JKL)
 * and online 1v1 (single local player uses P1 bindings + optional Arrow keys).
 */
export const P1_BINDINGS = Object.freeze({
  KeyA: INPUT_LEFT,
  KeyD: INPUT_RIGHT,
  KeyW: INPUT_UP,
  KeyS: INPUT_DOWN,
  Space: INPUT_JUMP,
  KeyF: INPUT_LIGHT,
  KeyG: INPUT_HEAVY,
  KeyH: INPUT_SHIELD,
  ShiftLeft: INPUT_SHIELD,
});

export const P2_BINDINGS = Object.freeze({
  ArrowLeft: INPUT_LEFT,
  ArrowRight: INPUT_RIGHT,
  ArrowUp: INPUT_UP,
  ArrowDown: INPUT_DOWN,
  Enter: INPUT_JUMP,
  KeyJ: INPUT_LIGHT,
  KeyK: INPUT_HEAVY,
  KeyL: INPUT_SHIELD,
  ShiftRight: INPUT_SHIELD,
});

export class KeyboardInput {
  constructor() {
    this.pressedCodes = new Set();
    this._onKeyDown = (e) => {
      // Avoid capturing typing inside lobby text inputs
      if (
        e.target &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) {
        e.preventDefault();
      }
      this.pressedCodes.add(e.code);
    };
    this._onKeyUp = (e) => {
      this.pressedCodes.delete(e.code);
    };
    this._onBlur = () => {
      this.pressedCodes.clear();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  sampleMask(bindings) {
    let mask = INPUT_NONE;
    for (const [code, flag] of Object.entries(bindings)) {
      if (this.pressedCodes.has(code)) {
        mask |= flag;
      }
    }
    return mask & 0xff;
  }

  sampleLocalTwoPlayer() {
    return [this.sampleMask(P1_BINDINGS), this.sampleMask(P2_BINDINGS)];
  }

  sampleOnlineSinglePlayer() {
    // Allow either WASD+FGH or Arrows+JKL for comfort in online 1v1
    return (this.sampleMask(P1_BINDINGS) | this.sampleMask(P2_BINDINGS)) & 0xff;
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }
}
