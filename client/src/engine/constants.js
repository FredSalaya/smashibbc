// Logical resolution (16:9 crisp pixel art coordinate space)
export const STAGE_WIDTH = 640;
export const STAGE_HEIGHT = 360;

// Fixed 60Hz simulation timing
export const TICK_RATE = 60;
export const FIXED_DT_MS = 1000 / TICK_RATE;

// Fighter physical dimensions (standing)
export const FIGHTER_WIDTH = 24;
export const FIGHTER_HEIGHT = 34;
export const FIGHTER_CROUCH_HEIGHT = 24;

// Movement & physics constants (units: logical pixels per frame at 60Hz)
export const GRAVITY = 0.42;
export const MAX_FALL_SPEED = 6.2;
export const FAST_FALL_SPEED = 9.4;

export const GROUND_ACCEL = 0.65;
export const GROUND_MAX_SPEED = 4.2;
export const GROUND_FRICTION = 0.55;

export const AIR_ACCEL = 0.36;
export const AIR_MAX_SPEED = 3.8;
export const AIR_DRAG = 0.08;

export const JUMP_VELOCITY = -8.4;
export const DOUBLE_JUMP_VELOCITY = -7.6;
export const MAX_JUMPS = 2;

export const DROP_THROUGH_FRAMES = 10;

// Shield & Dodge
export const MAX_SHIELD_HP = 100;
export const SHIELD_DRAIN_PER_FRAME = 0.55;
export const SHIELD_REGEN_PER_FRAME = 0.35;
export const SHIELD_BREAK_STUN_FRAMES = 90;
export const SHIELD_KNOCKBACK_MULT = 0.25;
export const SHIELD_DAMAGE_MULT = 0.15;

export const DODGE_DURATION_FRAMES = 18;
export const DODGE_INVULN_START = 2;
export const DODGE_INVULN_END = 13;
export const DODGE_SPEED = 5.4;
export const DODGE_COOLDOWN_FRAMES = 22;

// Combat & KO
export const SMASH_HP = 10000;
export const SMASH_HP_PER_DAMAGE = 45;
export const DEFAULT_STOCKS = 3;
export const MAX_DAMAGE = 999;
export const HITSTUN_KNOCKBACK_MULT = 2.6;
export const HITSTUN_GRAVITY_MULT = 0.85;
export const HITSTUN_AIR_DRAG = 0.035;
export const RESPAWN_FRAMES = 50;
export const RESPAWN_INVULN_FRAMES = 90;

// Player states
export const PLAYER_STATE = Object.freeze({
  IDLE: 'idle',
  RUN: 'run',
  CROUCH: 'crouch',
  JUMP: 'jump',
  FALL: 'fall',
  ATTACK: 'attack',
  SHIELD: 'shield',
  DODGE: 'dodge',
  HITSTUN: 'hitstun',
  SHIELD_BREAK: 'shield_break',
  RESPAWN: 'respawn',
  ELIMINATED: 'eliminated',
});

// Match phases
export const MATCH_PHASE = Object.freeze({
  PLAYING: 'playing',
  FINISHED: 'finished',
});

// Game modes supported by the deterministic 60Hz engine
export const GAME_MODE = Object.freeze({
  SMASH: 'smash',
  HORDE: 'horde',
});

// Horde defaults
export const HORDE_BASE_PLAYER_HP = 100;
export const HORDE_HP_PER_LEVEL = 15;
export const HORDE_ATK_PER_LEVEL = 3;
export const HORDE_WAVE_BANNER_FRAMES = 90;
export const HORDE_INTERMISSION_FRAMES = 270; // 4.5s breather between waves
export const HORDE_CAR_WARNING_FRAMES = 75;   // 1.25s warning before car crosses
export const HORDE_CAR_DAMAGE = 22;


