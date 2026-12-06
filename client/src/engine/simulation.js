import {
  AIR_ACCEL,
  AIR_DRAG,
  AIR_MAX_SPEED,
  DODGE_COOLDOWN_FRAMES,
  DODGE_DURATION_FRAMES,
  DODGE_INVULN_END,
  DODGE_INVULN_START,
  DODGE_SPEED,
  DOUBLE_JUMP_VELOCITY,
  DROP_THROUGH_FRAMES,
  FAST_FALL_SPEED,
  FIGHTER_HEIGHT,
  FIGHTER_WIDTH,
  GAME_MODE,
  SMASH_HP_PER_DAMAGE,
  GRAVITY,
  GROUND_ACCEL,
  GROUND_FRICTION,
  GROUND_MAX_SPEED,
  HITSTUN_AIR_DRAG,
  HITSTUN_GRAVITY_MULT,
  HITSTUN_KNOCKBACK_MULT,
  HORDE_ATK_PER_LEVEL,
  HORDE_CAR_DAMAGE,
  HORDE_CAR_WARNING_FRAMES,
  HORDE_HP_PER_LEVEL,
  HORDE_INTERMISSION_FRAMES,
  HORDE_WAVE_BANNER_FRAMES,
  JUMP_VELOCITY,
  MATCH_PHASE,
  MAX_DAMAGE,
  MAX_FALL_SPEED,
  MAX_JUMPS,
  MAX_SHIELD_HP,
  PLAYER_STATE,
  RESPAWN_FRAMES,
  RESPAWN_INVULN_FRAMES,
  SHIELD_BREAK_STUN_FRAMES,
  SHIELD_DAMAGE_MULT,
  SHIELD_DRAIN_PER_FRAME,
  SHIELD_KNOCKBACK_MULT,
  SHIELD_REGEN_PER_FRAME,
} from './constants.js';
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
  isHeld,
  isJustPressed,
} from './inputs.js';
import { ATTACKS, getAttackTotalFrames } from './attacks.js';
import { nextRandom } from './prng.js';
import { DEFAULT_STAGE } from './stage.js';
import { cloneState, getPlayerActiveHitbox, getPlayerHurtbox } from './state.js';

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function approachZero(val, amount) {
  if (val > amount) return val - amount;
  if (val < -amount) return val + amount;
  return 0;
}

function clamp(val, min, max) {
  if (val < min) return min;
  if (val > max) return max;
  return val;
}

/**
 * Pure deterministic step function:
 * Advances a GameState by exactly 1 frame (1/60s) without mutating the input state.
 * @param {object} state - Current GameState
 * @param {number[]} inputs - Array of input bitmasks indexed by playerId
 * @param {object} [stage=DEFAULT_STAGE]
 * @returns {object} Next GameState
 */
export function step(state, inputs, stage = DEFAULT_STAGE) {
  const next = cloneState(state);
  stepInPlace(next, inputs, stage);
  return next;
}

/**
 * Deterministic in-place step function (used internally after cloning or inside rollback re-sim).
 */
export function stepInPlace(state, inputs, stage = DEFAULT_STAGE) {
  state.frame += 1;

  // Tick visual effects even during hitlag
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].ttl -= 1;
    if (state.effects[i].ttl <= 0) {
      state.effects.splice(i, 1);
    }
  }

  if (state.phase === MATCH_PHASE.FINISHED) {
    return state;
  }

  // Hitlag freeze frames (impact feel)
  if (state.hitlagFrames > 0) {
    state.hitlagFrames -= 1;
    // Still update prevButtons so edge triggers don't misfire after hitlag
    for (let i = 0; i < state.players.length; i++) {
      state.players[i].prevButtons = inputs[i] ?? INPUT_NONE;
    }
    return state;
  }

  // 1. Update each player's timers, state transitions, and movement
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    const btn = (inputs[i] ?? INPUT_NONE) & 0xff;
    updatePlayer(p, btn, stage, state.gameMode === GAME_MODE.HORDE);
  }

  // 2. Resolve combat & mode-specific entities
  if (state.gameMode === GAME_MODE.HORDE && state.horde) {
    updateHorde(state, stage);
  } else {
    resolveCombat(state);
  }

  // 3. Check blast zone KOs and victory conditions
  resolveBlastZones(state, stage);

  // 4. Persist prevButtons for next frame's rising-edge detection
  for (let i = 0; i < state.players.length; i++) {
    state.players[i].prevButtons = (inputs[i] ?? INPUT_NONE) & 0xff;
  }

  return state;
}

function updatePlayer(p, btn, stage, isHordeStreet = false) {
  if (p.state === PLAYER_STATE.ELIMINATED) {
    return;
  }

  p.stateFrame += 1;

  if (p.dropThroughFrames > 0) p.dropThroughFrames -= 1;
  if (p.dodgeCooldown > 0) p.dodgeCooldown -= 1;
  if (p.invulnFrames > 0 && p.state !== PLAYER_STATE.DODGE) {
    p.invulnFrames -= 1;
  }

  // Handle respawn countdown
  if (p.state === PLAYER_STATE.RESPAWN) {
    p.respawnFrames -= 1;
    p.x = stage.respawnPoint.x;
    p.y = stage.respawnPoint.y;
    p.vx = 0;
    p.vy = 0;
    if (p.respawnFrames <= 0) {
      p.state = PLAYER_STATE.FALL;
      p.stateFrame = 0;
      p.invulnFrames = RESPAWN_INVULN_FRAMES;
      p.jumpsRemaining = MAX_JUMPS;
    }
    return;
  }

  // Regenerate shield when not shielding
  if (p.state !== PLAYER_STATE.SHIELD && p.shieldHp < MAX_SHIELD_HP) {
    p.shieldHp = Math.min(MAX_SHIELD_HP, p.shieldHp + SHIELD_REGEN_PER_FRAME);
  }

  const moveDir = (isHeld(btn, INPUT_RIGHT) ? 1 : 0) - (isHeld(btn, INPUT_LEFT) ? 1 : 0);
  const jumpPressed = isJustPressed(btn, p.prevButtons, INPUT_JUMP);
  const lightPressed = isJustPressed(btn, p.prevButtons, INPUT_LIGHT);
  const heavyPressed = isJustPressed(btn, p.prevButtons, INPUT_HEAVY);
  const shieldHeld = isHeld(btn, INPUT_SHIELD);
  const shieldPressed = isJustPressed(btn, p.prevButtons, INPUT_SHIELD);
  const downHeld = isHeld(btn, INPUT_DOWN);
  const downPressed = isJustPressed(btn, p.prevButtons, INPUT_DOWN);
  const upHeld = isHeld(btn, INPUT_UP);

  // State-specific behavior
  if (p.state === PLAYER_STATE.HITSTUN) {
    p.hitstunFrames -= 1;
    // Slight directional influence (DI) during hitstun
    p.vx += moveDir * 0.08;
    p.vx = approachZero(p.vx, HITSTUN_AIR_DRAG);
    p.vy = Math.min(MAX_FALL_SPEED * 1.4, p.vy + GRAVITY * HITSTUN_GRAVITY_MULT);

    if (p.hitstunFrames <= 0) {
      p.state = p.onGround ? PLAYER_STATE.IDLE : PLAYER_STATE.FALL;
      p.stateFrame = 0;
    }
  } else if (p.state === PLAYER_STATE.SHIELD_BREAK) {
    p.hitstunFrames -= 1;
    p.vx = approachZero(p.vx, GROUND_FRICTION * 0.7);
    p.vy = Math.min(MAX_FALL_SPEED, p.vy + GRAVITY);
    if (p.hitstunFrames <= 0) {
      p.shieldHp = MAX_SHIELD_HP * 0.5;
      p.state = p.onGround ? PLAYER_STATE.IDLE : PLAYER_STATE.FALL;
      p.stateFrame = 0;
    }
  } else if (p.state === PLAYER_STATE.DODGE) {
    p.dodgeFrames += 1;
    const inInvuln =
      p.dodgeFrames >= DODGE_INVULN_START && p.dodgeFrames <= DODGE_INVULN_END;
    p.invulnFrames = inInvuln ? 1 : 0;

    if (p.dodgeFrames <= DODGE_INVULN_END) {
      p.vx = p.dodgeDirX * DODGE_SPEED;
      p.vy = p.dodgeDirY * DODGE_SPEED * 0.65;
    } else {
      p.vx = approachZero(p.vx, 0.45);
      p.vy = Math.min(MAX_FALL_SPEED, p.vy + GRAVITY * 0.8);
    }

    if (p.dodgeFrames >= DODGE_DURATION_FRAMES) {
      p.invulnFrames = 0;
      p.dodgeFrames = 0;
      p.state = p.onGround ? PLAYER_STATE.IDLE : PLAYER_STATE.FALL;
      p.stateFrame = 0;
    }
  } else if (p.state === PLAYER_STATE.ATTACK) {
    const attack = ATTACKS[p.attackId];
    p.attackFrame += 1;

    if (p.onGround) {
      p.vx = approachZero(p.vx, GROUND_FRICTION * 0.9);
    } else {
      // Mild air drift during aerial attacks
      if (moveDir !== 0) {
        p.vx = clamp(p.vx + moveDir * AIR_ACCEL * 0.5, -AIR_MAX_SPEED, AIR_MAX_SPEED);
      } else {
        p.vx = approachZero(p.vx, AIR_DRAG);
      }
      p.vy = Math.min(MAX_FALL_SPEED, p.vy + GRAVITY);
    }

    if (!attack || p.attackFrame >= getAttackTotalFrames(attack)) {
      p.attackId = null;
      p.attackFrame = 0;
      p.hitTargets = [];
      p.state = p.onGround ? PLAYER_STATE.IDLE : PLAYER_STATE.FALL;
      p.stateFrame = 0;
    }
  } else if (p.state === PLAYER_STATE.SHIELD) {
    p.vx = approachZero(p.vx, GROUND_FRICTION * 1.2);
    p.vy = Math.min(MAX_FALL_SPEED, p.vy + GRAVITY);
    p.shieldHp -= SHIELD_DRAIN_PER_FRAME;

    if (p.shieldHp <= 0) {
      p.shieldHp = 0;
      p.state = PLAYER_STATE.SHIELD_BREAK;
      p.stateFrame = 0;
      p.hitstunFrames = SHIELD_BREAK_STUN_FRAMES;
      p.vy = -5.5;
    } else if (moveDir !== 0 && p.dodgeCooldown === 0) {
      startDodge(p, moveDir, 0);
    } else if (!shieldHeld || !p.onGround) {
      p.state = p.onGround ? PLAYER_STATE.IDLE : PLAYER_STATE.FALL;
      p.stateFrame = 0;
    }
  } else {
    // Actionable states: IDLE, RUN, CROUCH, JUMP, FALL

    // 1. Check attacks (A button combines cleanly with direction just like Adventure Mode)
    const pressingBack = moveDir !== 0 && moveDir === -p.facing;
    const pressingForward = moveDir !== 0 && moveDir === p.facing;

    if (heavyPressed) {
      startAttack(p, selectAttackId(p, true, upHeld));
    } else if (lightPressed) {
      if (pressingBack && p.dodgeCooldown === 0) {
        // A + Back -> quick back-evade/dodge!
        startDodge(p, -p.facing, 0);
      } else if (pressingForward && p.onGround) {
        // A + Forward -> strong forward attack
        startAttack(p, 'heavy_forward');
      } else if (upHeld) {
        startAttack(p, p.onGround ? 'heavy_up' : 'light_up');
      } else {
        startAttack(p, selectAttackId(p, false, upHeld));
      }
    } else if (shieldPressed && !p.onGround && p.dodgeCooldown === 0) {
      // Air dodge
      startDodge(p, moveDir, downHeld ? 0.5 : upHeld ? -0.5 : 0);
    } else if (shieldHeld && p.onGround && p.shieldHp > 10) {
      if (moveDir !== 0 && shieldPressed && p.dodgeCooldown === 0) {
        startDodge(p, moveDir, 0);
      } else {
        p.state = PLAYER_STATE.SHIELD;
        p.stateFrame = 0;
      }
    } else {
      // 2. Drop through semi-solid platform
      if (p.onGround && downPressed) {
        p.dropThroughFrames = DROP_THROUGH_FRAMES;
      }

      // 3. Jump & Double Jump (also allow Jump to override crouch cleanly)
      if (jumpPressed && p.jumpsRemaining > 0) {
        const isFirstJump = p.onGround || p.jumpsRemaining === MAX_JUMPS;
        p.vy = isFirstJump ? JUMP_VELOCITY : DOUBLE_JUMP_VELOCITY;
        p.jumpsRemaining -= 1;
        p.onGround = false;
        p.isFastFalling = false;
        p.state = PLAYER_STATE.JUMP;
        p.stateFrame = 0;
      }

      // 4. Horizontal movement
      if (p.onGround) {
        if (downHeld && moveDir === 0) {
          p.vx = approachZero(p.vx, GROUND_FRICTION * 1.3);
          p.state = PLAYER_STATE.CROUCH;
        } else if (moveDir !== 0) {
          p.facing = moveDir;
          p.vx = clamp(p.vx + moveDir * GROUND_ACCEL, -GROUND_MAX_SPEED, GROUND_MAX_SPEED);
          p.state = PLAYER_STATE.RUN;
        } else {
          p.vx = approachZero(p.vx, GROUND_FRICTION);
          p.state = PLAYER_STATE.IDLE;
        }
      } else {
        if (moveDir !== 0) {
          p.facing = moveDir;
          p.vx = clamp(p.vx + moveDir * AIR_ACCEL, -AIR_MAX_SPEED, AIR_MAX_SPEED);
        } else {
          p.vx = approachZero(p.vx, AIR_DRAG);
        }

        // Fast-fall when descending and pressing DOWN
        if (downHeld && p.vy > 0.5) {
          p.isFastFalling = true;
        }
        const maxFall = p.isFastFalling ? FAST_FALL_SPEED : MAX_FALL_SPEED;
        p.vy = Math.min(maxFall, p.vy + GRAVITY * (p.isFastFalling ? 1.55 : 1));
        p.state = p.vy < 0 ? PLAYER_STATE.JUMP : PLAYER_STATE.FALL;
      }
    }
  }

  // Integrate position and resolve stage platform collisions
  const prevY = p.y;
  p.x += p.vx;
  p.y += p.vy;

  if (isHordeStreet) {
    resolveHordeStreetCollisions(p, prevY, stage);
  } else {
    resolveStageCollisions(p, prevY, stage);
  }
}

function resolveHordeStreetCollisions(p, prevY, stage) {
  const groundY = 268;
  let landed = false;

  // Keep fighters inside horizontal street bounds
  p.x = clamp(p.x, 22, stage.width - 22);

  // Full-width street floor
  if (p.vy >= 0 && prevY <= groundY + 6 && p.y >= groundY) {
    p.y = groundY;
    p.vy = 0;
    landed = true;
  }

  // Also allow landing on the 2 semi-solid street awnings/platforms
  const halfW = p.width / 2;
  for (let i = 0; i < stage.platforms.length; i++) {
    const plat = stage.platforms[i];
    if (plat.type !== 'semisolid') continue;
    const withinX = p.x + halfW > plat.x && p.x - halfW < plat.x + plat.width;
    if (
      withinX &&
      p.vy >= 0 &&
      p.dropThroughFrames === 0 &&
      prevY <= plat.y + 2 &&
      p.y >= plat.y
    ) {
      p.y = plat.y;
      p.vy = 0;
      landed = true;
    }
  }

  p.onGround = landed;
  if (landed) {
    p.jumpsRemaining = MAX_JUMPS;
    p.isFastFalling = false;
  }
}

function selectAttackId(p, isHeavy, upHeld) {
  if (!p.onGround) {
    return isHeavy ? 'heavy_air' : 'light_air';
  }
  if (upHeld) {
    return isHeavy ? 'heavy_up' : 'light_up';
  }
  return isHeavy ? 'heavy_forward' : 'light_neutral';
}

function startAttack(p, attackId) {
  p.state = PLAYER_STATE.ATTACK;
  p.stateFrame = 0;
  p.attackId = attackId;
  p.attackFrame = 0;
  p.hitTargets = [];
}

function startDodge(p, dirX, dirY) {
  p.state = PLAYER_STATE.DODGE;
  p.stateFrame = 0;
  p.dodgeFrames = 0;
  p.dodgeCooldown = DODGE_COOLDOWN_FRAMES;
  p.dodgeDirX = dirX;
  p.dodgeDirY = dirY;
  p.isFastFalling = false;
  if (dirX !== 0) {
    p.facing = dirX > 0 ? 1 : -1;
  }
}

function resolveStageCollisions(p, prevY, stage) {
  const halfW = p.width / 2;
  let landed = false;

  for (let i = 0; i < stage.platforms.length; i++) {
    const plat = stage.platforms[i];
    const withinX = p.x + halfW > plat.x && p.x - halfW < plat.x + plat.width;

    if (plat.type === 'semisolid') {
      // One-way platform: only land when falling from above and not dropping through
      if (
        withinX &&
        p.vy >= 0 &&
        p.dropThroughFrames === 0 &&
        prevY <= plat.y + 2 &&
        p.y >= plat.y
      ) {
        p.y = plat.y;
        p.vy = 0;
        landed = true;
      }
    } else {
      // Solid main platform: top landing, side walls, and underside
      if (withinX && p.vy >= 0 && prevY <= plat.y + 4 && p.y >= plat.y) {
        p.y = plat.y;
        p.vy = 0;
        landed = true;
      } else {
        // Side / underside collision against solid block
        const pTop = p.y - p.height;
        const pBottom = p.y;
        const pLeft = p.x - halfW;
        const pRight = p.x + halfW;

        const platBottom = plat.y + plat.height;
        const overlapsY = pBottom > plat.y + 2 && pTop < platBottom;
        const overlapsX = pRight > plat.x && pLeft < plat.x + plat.width;

        if (overlapsX && overlapsY) {
          // Check underside bump first
          if (p.vy < 0 && prevY - p.height >= platBottom - 4) {
            p.y = platBottom + p.height;
            p.vy = 0.5;
          } else if (p.x < plat.x + plat.width / 2) {
            p.x = plat.x - halfW;
            if (p.vx > 0) p.vx = 0;
          } else {
            p.x = plat.x + plat.width + halfW;
            if (p.vx < 0) p.vx = 0;
          }
        }
      }
    }
  }

  p.onGround = landed;
  if (landed) {
    p.jumpsRemaining = MAX_JUMPS;
    p.isFastFalling = false;
  }
}

function resolveCombat(state) {
  const players = state.players;

  for (let i = 0; i < players.length; i++) {
    const attacker = players[i];
    const hitbox = getPlayerActiveHitbox(attacker);
    if (!hitbox) continue;

    for (let j = 0; j < players.length; j++) {
      if (i === j) continue;
      const defender = players[j];

      // Prevent multi-hit from the same swing
      if (attacker.hitTargets.includes(defender.id)) continue;

      const hurtbox = getPlayerHurtbox(defender);
      if (!hurtbox || hurtbox.invulnerable) continue;

      if (rectsOverlap(hitbox, hurtbox)) {
        attacker.hitTargets.push(defender.id);
        applyHit(state, attacker, defender, hitbox.attack, hitbox);
      }
    }
  }
}

function applyHit(state, attacker, defender, attack, hitbox) {
  const isShielding = defender.state === PLAYER_STATE.SHIELD && defender.shieldHp > 0;

  // Spark effect at midpoint between hitbox and defender
  const sparkX = (hitbox.x + hitbox.width / 2 + defender.x) / 2;
  const sparkY = (hitbox.y + hitbox.height / 2 + (defender.y - defender.height / 2)) / 2;

  if (isShielding) {
    // Blocked by shield: reduced damage, heavy shield drain, small pushback
    const chipDamage = Math.round(attack.damage * SHIELD_DAMAGE_MULT);
    const hpLost = chipDamage * SMASH_HP_PER_DAMAGE;
    defender.hp = Math.max(0, defender.hp - hpLost);
    defender.damage = Math.min(MAX_DAMAGE, defender.damage + chipDamage);
    defender.shieldHp -= attack.damage * 2.2;
    defender.vx = attacker.facing * attack.baseKnockback * SHIELD_KNOCKBACK_MULT;
    state.hitlagFrames = Math.max(state.hitlagFrames, Math.max(2, Math.floor(attack.hitlag / 2)));

    state.effects.push({
      type: 'shield_hit',
      x: sparkX,
      y: sparkY,
      ttl: 8,
      maxTtl: 8,
      playerId: defender.id,
    });

    if (defender.shieldHp <= 0) {
      defender.shieldHp = 0;
      defender.state = PLAYER_STATE.SHIELD_BREAK;
      defender.stateFrame = 0;
      defender.hitstunFrames = SHIELD_BREAK_STUN_FRAMES;
      defender.vy = -5.5;
    }
    return;
  }

  // Direct hit: accumulate damage % and compute Smash-style knockback scaling
  const hpLost = attack.damage * SMASH_HP_PER_DAMAGE;
  defender.hp = Math.max(0, defender.hp - hpLost);
  defender.damage = Math.min(MAX_DAMAGE, defender.damage + attack.damage);

  const dmgRatio = defender.damage / 100;
  const knockback =
    attack.baseKnockback + dmgRatio * attack.knockbackScaling * (1 + defender.damage / 160);

  const angleRad = (attack.angleDeg * Math.PI) / 180;
  const dirX = Math.cos(angleRad) * attacker.facing;
  const dirY = -Math.sin(angleRad); // negative Y is upward in screen coords

  defender.vx = dirX * knockback;
  defender.vy = dirY * knockback;
  defender.onGround = false;
  defender.isFastFalling = false;
  defender.attackId = null;
  defender.attackFrame = 0;
  defender.hitTargets = [];
  defender.state = PLAYER_STATE.HITSTUN;
  defender.stateFrame = 0;
  defender.hitstunFrames = Math.max(8, Math.round(knockback * HITSTUN_KNOCKBACK_MULT));

  state.hitlagFrames = Math.max(state.hitlagFrames, attack.hitlag);

  state.effects.push({
    type: 'hit_spark',
    x: sparkX,
    y: sparkY,
    ttl: 10,
    maxTtl: 10,
    playerId: attacker.id,
  });
}

function resolveBlastZones(state, stage) {
  const bz = stage.blastZones;
  let aliveCount = 0;
  let lastAliveId = null;

  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.state === PLAYER_STATE.ELIMINATED) {
      continue;
    }

    const outOfBounds =
      p.x < bz.left || p.x > bz.right || p.y < bz.top || p.y > bz.bottom;

    if ((outOfBounds || (state.gameMode === GAME_MODE.SMASH && p.hp <= 0)) && p.state !== PLAYER_STATE.RESPAWN) {
      if (state.gameMode === GAME_MODE.HORDE) {
        // In Horde mode, falling off costs 25 HP and respawns until HP reaches 0
        p.hp = Math.max(0, p.hp - 25);
        p.vx = 0;
        p.vy = 0;
        p.attackId = null;
        p.attackFrame = 0;
        p.hitTargets = [];
        p.hitstunFrames = 0;

        state.effects.push({
          type: 'ko_blast',
          x: clamp(p.x, 20, stage.width - 20),
          y: clamp(p.y, 20, stage.height - 20),
          ttl: 20,
          maxTtl: 20,
          playerId: p.id,
        });

        if (p.hp <= 0) {
          p.stocks = 0;
          p.state = PLAYER_STATE.ELIMINATED;
          p.stateFrame = 0;
        } else {
          p.state = PLAYER_STATE.RESPAWN;
          p.stateFrame = 0;
          p.respawnFrames = RESPAWN_FRAMES;
          p.x = stage.respawnPoint.x;
          p.y = stage.respawnPoint.y;
        }
      } else {
        p.stocks -= 1;
        p.hp = p.stocks > 0 ? p.maxHp : 0;
        p.damage = 0;
        p.vx = 0;
        p.vy = 0;
        p.attackId = null;
        p.attackFrame = 0;
        p.hitTargets = [];
        p.hitstunFrames = 0;
        p.shieldHp = MAX_SHIELD_HP;

        state.effects.push({
          type: 'ko_blast',
          x: clamp(p.x, 20, stage.width - 20),
          y: clamp(p.y, 20, stage.height - 20),
          ttl: 24,
          maxTtl: 24,
          playerId: p.id,
        });

        if (p.stocks <= 0) {
          p.stocks = 0;
          p.state = PLAYER_STATE.ELIMINATED;
          p.stateFrame = 0;
        } else {
          p.state = PLAYER_STATE.RESPAWN;
          p.stateFrame = 0;
          p.respawnFrames = RESPAWN_FRAMES;
          p.x = stage.respawnPoint.x;
          p.y = stage.respawnPoint.y;
        }
      }
    }

    if (p.state !== PLAYER_STATE.ELIMINATED) {
      aliveCount += 1;
      lastAliveId = p.id;
    }
  }

  if (state.gameMode === GAME_MODE.HORDE) {
    if (aliveCount === 0) {
      state.phase = MATCH_PHASE.FINISHED;
      state.winnerId = null;
    }
  } else if (state.players.length > 1 && aliveCount <= 1) {
    state.phase = MATCH_PHASE.FINISHED;
    state.winnerId = lastAliveId;
  }
}

// ============================================================================
// Deterministic Horde Mode (Co-op waves vs scaling Chakal NPCs + Street Cars)
// ============================================================================
function updateHorde(state, stage) {
  const horde = state.horde;
  if (horde.bannerFrames > 0) horde.bannerFrames -= 1;

  // 0. Breather intermission between waves!
  if (horde.intermissionFrames > 0) {
    horde.intermissionFrames -= 1;
    // Still let any already-active car finish crossing cleanly
    if (horde.car && horde.car.active) {
      updateHordeCar(state, stage);
    }
    if (horde.intermissionFrames === 0) {
      horde.wave += 1;
      horde.enemiesRemainingToSpawn = 2 + horde.wave;
      horde.spawnCooldown = 40;
      horde.bannerFrames = HORDE_WAVE_BANNER_FRAMES;
    }
    return;
  }

  // 1. Spawn NPCs sequentially from left/right street edges (paced so players can breathe)
  if (horde.enemiesRemainingToSpawn > 0) {
    if (horde.spawnCooldown > 0) {
      horde.spawnCooldown -= 1;
    } else if (horde.npcs.length < 4) {
      const r = nextRandom(state.rngState);
      state.rngState = r.nextSeed;
      const fromRight = r.value >= 0.5;
      const spawnX = fromRight ? stage.width - 24 : 24;
      const wave = horde.wave;
      const npcHp = wave === 1 ? 1 : 1 + (wave - 1) * 14;

      horde.npcs.push({
        id: horde.nextNpcId++,
        level: wave,
        x: spawnX,
        y: 268,
        vx: 0,
        vy: 0,
        width: FIGHTER_WIDTH,
        height: FIGHTER_HEIGHT,
        facing: fromRight ? -1 : 1,
        onGround: true,
        hp: npcHp,
        maxHp: npcHp,
        attackPower: 4 + wave * 2,
        speed: Math.min(3.0, 1.2 + (wave - 1) * 0.2),
        state: 'run',
        stateFrame: 0,
        attackCooldown: 40,
        attackFrame: 0,
        didHit: false,
        hitstunFrames: 0,
      });

      horde.enemiesRemainingToSpawn -= 1;
      horde.spawnCooldown = Math.max(48, 105 - wave * 5);
    }
  }

  // 1b. Update passing street car hazard (same adventure street feel!)
  if (horde.car) {
    updateHordeCar(state, stage);
  }

  // 2. Update NPCs (AI, physics, attacks vs players)
  for (let i = horde.npcs.length - 1; i >= 0; i--) {
    const npc = horde.npcs[i];
    npc.stateFrame += 1;
    if (npc.attackCooldown > 0) npc.attackCooldown -= 1;

    // Find nearest alive player
    let target = null;
    let bestDist = Infinity;
    for (let pIdx = 0; pIdx < state.players.length; pIdx++) {
      const pl = state.players[pIdx];
      if (pl.state === PLAYER_STATE.ELIMINATED || pl.state === PLAYER_STATE.RESPAWN) continue;
      const d = Math.hypot(pl.x - npc.x, pl.y - npc.y);
      if (d < bestDist) {
        bestDist = d;
        target = pl;
      }
    }

    if (npc.hitstunFrames > 0) {
      npc.hitstunFrames -= 1;
      npc.state = 'hitstun';
      npc.vx = approachZero(npc.vx, 0.14);
      npc.vy = Math.min(MAX_FALL_SPEED, npc.vy + GRAVITY);
    } else if (npc.state === 'attack') {
      npc.attackFrame += 1;
      npc.vx = approachZero(npc.vx, 0.45);
      npc.vy = Math.min(MAX_FALL_SPEED, npc.vy + GRAVITY);

      // Active hit frames: 8..13
      if (!npc.didHit && npc.attackFrame >= 8 && npc.attackFrame <= 13) {
        const hb = {
          x: npc.x + npc.facing * 16 - 12,
          y: npc.y - npc.height / 2 - 10,
          width: 24,
          height: 20,
        };
        for (let pIdx = 0; pIdx < state.players.length; pIdx++) {
          const pl = state.players[pIdx];
          const hurt = getPlayerHurtbox(pl);
          if (!hurt || hurt.invulnerable) continue;
          if (rectsOverlap(hb, hurt)) {
            npc.didHit = true;
            applyNpcHitToPlayer(state, npc, pl);
            break;
          }
        }
      }

      if (npc.attackFrame >= 22) {
        npc.state = 'idle';
        npc.attackFrame = 0;
        npc.didHit = false;
        npc.attackCooldown = Math.max(30, 62 - npc.level * 3);
      }
    } else {
      if (target) {
        const dx = target.x - npc.x;
        const dy = target.y - npc.y;
        npc.facing = dx >= 0 ? 1 : -1;

        if (Math.abs(dx) < 30 && Math.abs(dy) < 28 && npc.attackCooldown === 0) {
          npc.state = 'attack';
          npc.stateFrame = 0;
          npc.attackFrame = 0;
          npc.didHit = false;
        } else {
          npc.vx = npc.facing * npc.speed;
          npc.state = npc.onGround ? 'run' : 'fall';
          if (npc.onGround && dy < -36 && npc.stateFrame % 40 === 0) {
            npc.vy = -7.8;
            npc.onGround = false;
          }
        }
      } else {
        npc.vx = approachZero(npc.vx, 0.3);
        npc.state = 'idle';
      }
      npc.vy = Math.min(MAX_FALL_SPEED, npc.vy + GRAVITY);
    }

    const prevY = npc.y;
    npc.x += npc.vx;
    npc.y += npc.vy;
    resolveHordeStreetCollisions(npc, prevY, stage);
  }

  // 3. Player hitboxes vs NPCs
  for (let i = 0; i < state.players.length; i++) {
    const attacker = state.players[i];
    const hitbox = getPlayerActiveHitbox(attacker);
    if (!hitbox) continue;

    for (let j = horde.npcs.length - 1; j >= 0; j--) {
      const npc = horde.npcs[j];
      if (attacker.hitTargets.includes(npc.id)) continue;

      const npcHurtbox = {
        x: npc.x - npc.width / 2,
        y: npc.y - npc.height,
        width: npc.width,
        height: npc.height,
      };

      if (rectsOverlap(hitbox, npcHurtbox)) {
        attacker.hitTargets.push(npc.id);
        const dmg = hitbox.attack.damage + attacker.attackBonus;
        npc.hp -= dmg;
        npc.vx = attacker.facing * (hitbox.attack.baseKnockback * 1.15);
        npc.vy = -2.8;
        npc.onGround = false;
        npc.hitstunFrames = 14;
        npc.state = 'hitstun';
        state.hitlagFrames = Math.max(state.hitlagFrames, Math.min(4, hitbox.attack.hitlag));

        state.effects.push({
          type: 'hit_spark',
          x: (hitbox.x + hitbox.width / 2 + npc.x) / 2,
          y: npc.y - npc.height / 2,
          ttl: 8,
          maxTtl: 8,
          playerId: attacker.id,
        });

        if (npc.hp <= 0) {
          horde.npcs.splice(j, 1);
          horde.totalKills += 1;
          state.effects.push({
            type: 'ko_blast',
            x: npc.x,
            y: npc.y - npc.height / 2,
            ttl: 16,
            maxTtl: 16,
            playerId: attacker.id,
          });
        }
      }
    }
  }

  // 4. Wave cleared -> level up players & start breather intermission!
  if (horde.enemiesRemainingToSpawn === 0 && horde.npcs.length === 0) {
    horde.intermissionFrames = HORDE_INTERMISSION_FRAMES;
    if (horde.car) {
      horde.car.warningFrames = 0;
    }

    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.state === PLAYER_STATE.ELIMINATED) continue;
      p.level += 1;
      p.maxHp += HORDE_HP_PER_LEVEL;
      p.hp = Math.min(p.maxHp, p.hp + HORDE_HP_PER_LEVEL + 10);
      p.attackBonus += HORDE_ATK_PER_LEVEL;
    }
  }
}

function updateHordeCar(state, stage) {
  const car = state.horde.car;
  if (!car) return;

  if (!car.active) {
    if (car.warningFrames > 0) {
      car.warningFrames -= 1;
      if (car.warningFrames === 0) {
        car.active = true;
        car.x = car.dir < 0 ? stage.width + 70 : -70;
        car.y = 268;
        car.speed = 5.8 + Math.min(2.4, (state.horde.wave - 1) * 0.35);
        car.hitIds = [];
      }
    } else if (car.cooldownFrames > 0) {
      car.cooldownFrames -= 1;
    } else {
      const r = nextRandom(state.rngState);
      state.rngState = r.nextSeed;
      car.dir = r.value >= 0.5 ? -1 : 1;
      car.warningFrames = HORDE_CAR_WARNING_FRAMES;
    }
    return;
  }

  // Car zooming across street
  car.x += car.dir * car.speed;

  const carBox = {
    x: car.x - 42,
    y: car.y - 26,
    width: 84,
    height: 26,
  };

  // Hit players who didn't jump over the car
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (car.hitIds.includes(p.id)) continue;
    const hurt = getPlayerHurtbox(p);
    if (!hurt || hurt.invulnerable) continue;
    if (rectsOverlap(carBox, hurt)) {
      car.hitIds.push(p.id);
      p.hp = Math.max(0, p.hp - HORDE_CAR_DAMAGE);
      p.vx = car.dir * 6.2;
      p.vy = -5.8;
      p.onGround = false;
      p.state = PLAYER_STATE.HITSTUN;
      p.hitstunFrames = 22;
      p.invulnFrames = 30;
      state.effects.push({
        type: 'hit_spark',
        x: p.x,
        y: p.y - 16,
        ttl: 12,
        maxTtl: 12,
        playerId: p.id,
      });
      if (p.hp <= 0) {
        p.stocks = 0;
        p.state = PLAYER_STATE.ELIMINATED;
      }
    }
  }

  // Also knock Chakal NPCs if they're in the car's path!
  for (let j = state.horde.npcs.length - 1; j >= 0; j--) {
    const npc = state.horde.npcs[j];
    if (car.hitIds.includes(npc.id)) continue;
    const npcBox = {
      x: npc.x - npc.width / 2,
      y: npc.y - npc.height,
      width: npc.width,
      height: npc.height,
    };
    if (rectsOverlap(carBox, npcBox)) {
      car.hitIds.push(npc.id);
      npc.hp -= 12;
      npc.vx = car.dir * 5.8;
      npc.vy = -4.5;
      npc.hitstunFrames = 18;
      npc.state = 'hitstun';
      if (npc.hp <= 0) {
        state.horde.npcs.splice(j, 1);
        state.horde.totalKills += 1;
      }
    }
  }

  if (car.x < -110 || car.x > stage.width + 110) {
    car.active = false;
    car.cooldownFrames = Math.max(240, 440 - state.horde.wave * 20);
  }
}

function applyNpcHitToPlayer(state, npc, defender) {
  const isShielding = defender.state === PLAYER_STATE.SHIELD && defender.shieldHp > 0;
  if (isShielding) {
    defender.shieldHp = Math.max(0, defender.shieldHp - npc.attackPower * 2);
    defender.vx = npc.facing * 2.2;
    state.effects.push({
      type: 'shield_hit',
      x: defender.x,
      y: defender.y - defender.height / 2,
      ttl: 8,
      maxTtl: 8,
      playerId: defender.id,
    });
    return;
  }

  defender.hp = Math.max(0, defender.hp - npc.attackPower);
  defender.vx = npc.facing * 3.6;
  defender.vy = -3.2;
  defender.onGround = false;
  defender.attackId = null;
  defender.attackFrame = 0;
  defender.hitTargets = [];
  defender.state = PLAYER_STATE.HITSTUN;
  defender.stateFrame = 0;
  defender.hitstunFrames = 14;

  state.effects.push({
    type: 'hit_spark',
    x: defender.x,
    y: defender.y - defender.height / 2,
    ttl: 10,
    maxTtl: 10,
    playerId: defender.id,
  });

  if (defender.hp <= 0) {
    defender.stocks = 0;
    defender.state = PLAYER_STATE.ELIMINATED;
    defender.stateFrame = 0;
  }
}
