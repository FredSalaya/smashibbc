import {
  DEFAULT_STOCKS,
  SMASH_HP,
  FIGHTER_CROUCH_HEIGHT,
  FIGHTER_HEIGHT,
  FIGHTER_WIDTH,
  GAME_MODE,
  HORDE_BASE_PLAYER_HP,
  HORDE_WAVE_BANNER_FRAMES,
  MATCH_PHASE,
  MAX_JUMPS,
  MAX_SHIELD_HP,
  PLAYER_STATE,
} from './constants.js';
import { ATTACKS, isAttackActiveFrame } from './attacks.js';
import { DEFAULT_STAGE } from './stage.js';

/**
 * Creates a single fighter state object (plain, serializable).
 */
export function createPlayerState(id, spawn, stocks = DEFAULT_STOCKS) {
  return {
    id,
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    width: FIGHTER_WIDTH,
    height: FIGHTER_HEIGHT,
    facing: spawn.facing,
    onGround: false,
    jumpsRemaining: MAX_JUMPS,
    isFastFalling: false,
    dropThroughFrames: 0,

    state: PLAYER_STATE.FALL,
    stateFrame: 0,

    // Combat
    damage: 0,
    stocks,
    hp: HORDE_BASE_PLAYER_HP,
    maxHp: HORDE_BASE_PLAYER_HP,
    attackBonus: 0,
    level: 1,
    attackId: null,
    attackFrame: 0,
    hitTargets: [], // entity IDs already struck by the current attack swing
    hitstunFrames: 0,

    // Defense
    shieldHp: MAX_SHIELD_HP,
    dodgeFrames: 0,
    dodgeCooldown: 0,
    dodgeDirX: 0,
    dodgeDirY: 0,

    // Respawn / invulnerability
    invulnFrames: 0,
    respawnFrames: 0,

    // Previous frame button bitmask for deterministic edge-trigger detection
    prevButtons: 0,
  };
}

/**
 * Creates the initial deterministic GameState for N players (default 2 for 1v1).
 * Supports both 'smash' (PvP) and 'horde' (Co-op waves vs scaling NPCs).
 */
export function createInitialState({
  playerCount = 2,
  stocks = DEFAULT_STOCKS,
  seed = 1337,
  stage = DEFAULT_STAGE,
  gameMode = GAME_MODE.SMASH,
} = {}) {
  const players = [];
  for (let i = 0; i < playerCount; i++) {
    const spawn = stage.spawnPoints[i % stage.spawnPoints.length];
    const player = createPlayerState(i, spawn, gameMode === GAME_MODE.HORDE ? 1 : stocks);
    if (gameMode === GAME_MODE.SMASH) player.hp = player.maxHp = SMASH_HP;
    players.push(player);
  }

  return {
    frame: 0,
    gameMode,
    rngState: seed >>> 0,
    hitlagFrames: 0,
    phase: MATCH_PHASE.PLAYING,
    winnerId: null,
    players,
    // Horde mode state (empty in smash mode)
    horde:
      gameMode === GAME_MODE.HORDE
        ? {
            wave: 1,
            enemiesRemainingToSpawn: 3,
            spawnCooldown: 55,
            intermissionFrames: 0, // Breather countdown between waves
            nextNpcId: 1000,
            totalKills: 0,
            bannerFrames: HORDE_WAVE_BANNER_FRAMES,
            npcs: [],
            // Deterministic street traffic car
            car: {
              active: false,
              warningFrames: 0,
              cooldownFrames: 360,
              dir: -1,
              x: 720,
              y: 268,
              speed: 6.2,
              hitIds: [],
            },
          }
        : null,
    // Deterministic short-lived visual events (hit sparks, KO flashes) driven by frame counters
    effects: [],
  };
}

/**
 * Fast, allocation-minimal deep clone of GameState for 60Hz snapshot ring buffers.
 */
export function cloneState(state) {
  const players = new Array(state.players.length);
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    players[i] = {
      id: p.id,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      width: p.width,
      height: p.height,
      facing: p.facing,
      onGround: p.onGround,
      jumpsRemaining: p.jumpsRemaining,
      isFastFalling: p.isFastFalling,
      dropThroughFrames: p.dropThroughFrames,
      state: p.state,
      stateFrame: p.stateFrame,
      damage: p.damage,
      stocks: p.stocks,
      hp: p.hp,
      maxHp: p.maxHp,
      attackBonus: p.attackBonus,
      level: p.level,
      attackId: p.attackId,
      attackFrame: p.attackFrame,
      hitTargets: p.hitTargets.length > 0 ? p.hitTargets.slice() : [],
      hitstunFrames: p.hitstunFrames,
      shieldHp: p.shieldHp,
      dodgeFrames: p.dodgeFrames,
      dodgeCooldown: p.dodgeCooldown,
      dodgeDirX: p.dodgeDirX,
      dodgeDirY: p.dodgeDirY,
      invulnFrames: p.invulnFrames,
      respawnFrames: p.respawnFrames,
      prevButtons: p.prevButtons,
    };
  }

  const effects = new Array(state.effects.length);
  for (let i = 0; i < state.effects.length; i++) {
    const e = state.effects[i];
    effects[i] = {
      type: e.type,
      x: e.x,
      y: e.y,
      ttl: e.ttl,
      maxTtl: e.maxTtl,
      playerId: e.playerId,
    };
  }

  let horde = null;
  if (state.horde) {
    const npcs = new Array(state.horde.npcs.length);
    for (let i = 0; i < state.horde.npcs.length; i++) {
      const n = state.horde.npcs[i];
      npcs[i] = {
        id: n.id,
        level: n.level,
        x: n.x,
        y: n.y,
        vx: n.vx,
        vy: n.vy,
        width: n.width,
        height: n.height,
        facing: n.facing,
        onGround: n.onGround,
        hp: n.hp,
        maxHp: n.maxHp,
        attackPower: n.attackPower,
        speed: n.speed,
        state: n.state,
        stateFrame: n.stateFrame,
        attackCooldown: n.attackCooldown,
        attackFrame: n.attackFrame,
        didHit: n.didHit,
        hitstunFrames: n.hitstunFrames,
      };
    }
    horde = {
      wave: state.horde.wave,
      enemiesRemainingToSpawn: state.horde.enemiesRemainingToSpawn,
      spawnCooldown: state.horde.spawnCooldown,
      intermissionFrames: state.horde.intermissionFrames,
      nextNpcId: state.horde.nextNpcId,
      totalKills: state.horde.totalKills,
      bannerFrames: state.horde.bannerFrames,
      npcs,
      car: state.horde.car
        ? {
            active: state.horde.car.active,
            warningFrames: state.horde.car.warningFrames,
            cooldownFrames: state.horde.car.cooldownFrames,
            dir: state.horde.car.dir,
            x: state.horde.car.x,
            y: state.horde.car.y,
            speed: state.horde.car.speed,
            hitIds: state.horde.car.hitIds.length > 0 ? state.horde.car.hitIds.slice() : [],
          }
        : null,
    };
  }

  return {
    frame: state.frame,
    gameMode: state.gameMode,
    rngState: state.rngState,
    hitlagFrames: state.hitlagFrames,
    phase: state.phase,
    winnerId: state.winnerId,
    players,
    horde,
    effects,
  };
}

/**
 * Returns the world-space hurtbox rectangle { x, y, width, height } for a player,
 * or null if the player is currently invulnerable/respawning/eliminated.
 */
export function getPlayerHurtbox(player) {
  if (
    player.state === PLAYER_STATE.RESPAWN ||
    player.state === PLAYER_STATE.ELIMINATED
  ) {
    return null;
  }

  const isCrouching = player.state === PLAYER_STATE.CROUCH;
  const h = isCrouching ? FIGHTER_CROUCH_HEIGHT : player.height;
  const w = player.width;
  const x = player.x - w / 2;
  const y = player.y - h; // player.y is feet position

  return {
    x,
    y,
    width: w,
    height: h,
    invulnerable: player.invulnFrames > 0,
  };
}

/**
 * Returns the world-space active hitbox rectangle { x, y, width, height, attack }
 * for a player if they are in the active frames of an attack, otherwise null.
 */
export function getPlayerActiveHitbox(player) {
  if (player.state !== PLAYER_STATE.ATTACK || !player.attackId) {
    return null;
  }
  const attack = ATTACKS[player.attackId];
  if (!attack || !isAttackActiveFrame(attack, player.attackFrame)) {
    return null;
  }

  const centerX = player.x;
  const centerY = player.y - player.height / 2;
  const hb = attack.hitbox;
  const boxCenterX = centerX + hb.offsetX * player.facing;
  const boxCenterY = centerY + hb.offsetY;

  return {
    x: boxCenterX - hb.width / 2,
    y: boxCenterY - hb.height / 2,
    width: hb.width,
    height: hb.height,
    attack,
  };
}

/**
 * Computes a deterministic 32-bit FNV-1a checksum of the simulation state.
 * Used for desync detection in tests and online rollback sessions.
 */
export function checksumState(state) {
  let hash = 0x811c9dc5;
  const mixInt = (n) => {
    const v = Math.round(n) | 0;
    hash ^= v & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >>> 8) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >>> 16) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >>> 24) & 0xff;
    hash = Math.imul(hash, 0x01000193);
  };

  mixInt(state.frame);
  mixInt(state.rngState);
  mixInt(state.hitlagFrames);
  mixInt(state.winnerId === null ? -1 : state.winnerId);

  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    mixInt(p.id);
    mixInt(p.x * 1000);
    mixInt(p.y * 1000);
    mixInt(p.vx * 1000);
    mixInt(p.vy * 1000);
    mixInt(p.facing);
    mixInt(p.onGround ? 1 : 0);
    mixInt(p.jumpsRemaining);
    mixInt(p.damage * 100);
    mixInt(p.stocks);
    mixInt(p.hp);
    mixInt(p.attackBonus);
    mixInt(p.attackFrame);
    mixInt(p.hitstunFrames);
    mixInt(p.shieldHp * 100);
    mixInt(p.invulnFrames);
    mixInt(p.respawnFrames);
    mixInt(p.prevButtons);
  }

  if (state.horde) {
    mixInt(state.horde.wave);
    mixInt(state.horde.intermissionFrames);
    mixInt(state.horde.totalKills);
    mixInt(state.horde.npcs.length);
    if (state.horde.car) {
      mixInt(state.horde.car.active ? 1 : 0);
      mixInt(state.horde.car.x * 100);
    }
    for (let i = 0; i < state.horde.npcs.length; i++) {
      const n = state.horde.npcs[i];
      mixInt(n.id);
      mixInt(n.x * 1000);
      mixInt(n.y * 1000);
      mixInt(n.hp);
      mixInt(n.attackFrame);
    }
  }

  return hash >>> 0;
}
