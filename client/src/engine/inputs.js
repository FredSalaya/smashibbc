// Compact bitmask inputs per player (fits cleanly in 1 byte / uint8)
export const INPUT_NONE = 0;
export const INPUT_LEFT = 1 << 0;   // 1
export const INPUT_RIGHT = 1 << 1;  // 2
export const INPUT_UP = 1 << 2;     // 4
export const INPUT_DOWN = 1 << 3;   // 8
export const INPUT_JUMP = 1 << 4;   // 16
export const INPUT_LIGHT = 1 << 5;  // 32
export const INPUT_HEAVY = 1 << 6;  // 64
export const INPUT_SHIELD = 1 << 7; // 128

export const INPUT_MASK_ALL = 0xff;

/**
 * Returns true if the given button bit is currently held.
 */
export function isHeld(mask, flag) {
  return (mask & flag) !== 0;
}

/**
 * Returns true if the given button bit was just pressed this frame (rising edge).
 */
export function isJustPressed(currentMask, prevMask, flag) {
  return (currentMask & flag) !== 0 && (prevMask & flag) === 0;
}
