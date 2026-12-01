/**
 * Frame-data attack definitions.
 * All frame counts are integer 60Hz ticks.
 * Hitbox offsetX is relative to fighter center along facing direction (+1 right, -1 left).
 * Hitbox offsetY is relative to fighter center (negative is up).
 */
export const ATTACKS = Object.freeze({
  light_neutral: Object.freeze({
    id: 'light_neutral',
    label: 'Quick Jab',
    startup: 4,
    active: 4,
    recovery: 8,
    damage: 6,
    baseKnockback: 2.6,
    knockbackScaling: 2.2,
    angleDeg: 32,
    hitlag: 3,
    hitbox: Object.freeze({ offsetX: 18, offsetY: -2, width: 22, height: 14 }),
  }),
  light_up: Object.freeze({
    id: 'light_up',
    label: 'Up Tilt',
    startup: 5,
    active: 5,
    recovery: 9,
    damage: 7,
    baseKnockback: 3.1,
    knockbackScaling: 2.5,
    angleDeg: 78,
    hitlag: 3,
    hitbox: Object.freeze({ offsetX: 8, offsetY: -22, width: 22, height: 22 }),
  }),
  light_air: Object.freeze({
    id: 'light_air',
    label: 'Air Kick',
    startup: 5,
    active: 6,
    recovery: 9,
    damage: 8,
    baseKnockback: 3.0,
    knockbackScaling: 2.6,
    angleDeg: 38,
    hitlag: 4,
    hitbox: Object.freeze({ offsetX: 17, offsetY: 2, width: 24, height: 16 }),
  }),
  heavy_forward: Object.freeze({
    id: 'heavy_forward',
    label: 'Power Smash',
    startup: 10,
    active: 5,
    recovery: 16,
    damage: 15,
    baseKnockback: 4.5,
    knockbackScaling: 5.4,
    angleDeg: 36,
    hitlag: 7,
    hitbox: Object.freeze({ offsetX: 22, offsetY: -3, width: 28, height: 18 }),
  }),
  heavy_up: Object.freeze({
    id: 'heavy_up',
    label: 'Uppercut Smash',
    startup: 9,
    active: 5,
    recovery: 16,
    damage: 14,
    baseKnockback: 4.6,
    knockbackScaling: 5.2,
    angleDeg: 82,
    hitlag: 7,
    hitbox: Object.freeze({ offsetX: 10, offsetY: -24, width: 24, height: 26 }),
  }),
  heavy_air: Object.freeze({
    id: 'heavy_air',
    label: 'Meteor Spike',
    startup: 11,
    active: 5,
    recovery: 15,
    damage: 14,
    baseKnockback: 4.2,
    knockbackScaling: 4.8,
    angleDeg: -65, // downward spike!
    hitlag: 6,
    hitbox: Object.freeze({ offsetX: 14, offsetY: 14, width: 24, height: 20 }),
  }),
});

export function getAttackTotalFrames(attack) {
  return attack.startup + attack.active + attack.recovery;
}

export function isAttackActiveFrame(attack, attackFrame) {
  return attackFrame >= attack.startup && attackFrame < attack.startup + attack.active;
}
