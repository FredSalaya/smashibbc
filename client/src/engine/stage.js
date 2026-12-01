import { STAGE_WIDTH, STAGE_HEIGHT } from './constants.js';

/**
 * Default Battlefield-style stage:
 * - 1 solid main platform
 * - 2 semi-solid floating platforms (passable from below, droppable with DOWN)
 * - Blast zones surrounding the stage
 * - 4 spawn points (supports 1v1 now and 2v2 / 4P FFA without engine changes)
 */
export const DEFAULT_STAGE = Object.freeze({
  name: 'Sky Sanctum',
  width: STAGE_WIDTH,
  height: STAGE_HEIGHT,
  platforms: Object.freeze([
    Object.freeze({
      id: 'main',
      x: 130,
      y: 268,
      width: 380,
      height: 26,
      type: 'solid',
    }),
    Object.freeze({
      id: 'left_semi',
      x: 162,
      y: 194,
      width: 104,
      height: 10,
      type: 'semisolid',
    }),
    Object.freeze({
      id: 'right_semi',
      x: 374,
      y: 194,
      width: 104,
      height: 10,
      type: 'semisolid',
    }),
  ]),
  blastZones: Object.freeze({
    left: -95,
    right: STAGE_WIDTH + 95,
    top: -115,
    bottom: STAGE_HEIGHT + 90,
  }),
  spawnPoints: Object.freeze([
    Object.freeze({ x: 220, y: 234, facing: 1 }),
    Object.freeze({ x: 420, y: 234, facing: -1 }),
    Object.freeze({ x: 280, y: 160, facing: 1 }),
    Object.freeze({ x: 360, y: 160, facing: -1 }),
  ]),
  respawnPoint: Object.freeze({ x: STAGE_WIDTH / 2, y: 120 }),
});
