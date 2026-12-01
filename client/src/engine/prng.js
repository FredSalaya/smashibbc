/**
 * Pure, deterministic 32-bit PRNG (Mulberry32).
 * Never uses Math.random() or system clock.
 * Returns { value: float in [0, 1), nextSeed: uint32 }.
 */
export function nextRandom(seed) {
  let t = (seed + 0x6d2b79f5) | 0;
  const nextSeed = t >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextSeed };
}

/**
 * Deterministic integer in [min, max] inclusive.
 */
export function nextRandomInt(seed, min, max) {
  const { value, nextSeed } = nextRandom(seed);
  const intVal = min + Math.floor(value * (max - min + 1));
  return { value: intVal, nextSeed };
}
