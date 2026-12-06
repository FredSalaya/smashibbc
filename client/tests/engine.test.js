import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INPUT_DOWN,
  INPUT_HEAVY,
  INPUT_JUMP,
  INPUT_LEFT,
  INPUT_LIGHT,
  INPUT_NONE,
  INPUT_RIGHT,
  INPUT_SHIELD,
} from '../src/engine/inputs.js';
import { GAME_MODE, MATCH_PHASE, PLAYER_STATE } from '../src/engine/constants.js';
import { checksumState, createInitialState } from '../src/engine/state.js';
import { step } from '../src/engine/simulation.js';
import { nextRandom } from '../src/engine/prng.js';

test('PRNG is strictly deterministic for a given seed', () => {
  const a1 = nextRandom(42);
  const a2 = nextRandom(42);
  assert.equal(a1.value, a2.value);
  assert.equal(a1.nextSeed, a2.nextSeed);
});

test('step(state, inputs) is pure and 100% deterministic across independent runs', () => {
  const script = [
    [INPUT_RIGHT, INPUT_LEFT],
    [INPUT_RIGHT | INPUT_JUMP, INPUT_LEFT],
    [INPUT_RIGHT, INPUT_LEFT | INPUT_JUMP],
    [INPUT_RIGHT | INPUT_LIGHT, INPUT_LEFT | INPUT_SHIELD],
    [INPUT_NONE, INPUT_LEFT | INPUT_HEAVY],
    [INPUT_LEFT, INPUT_RIGHT],
  ];

  const runSimulation = () => {
    let s = createInitialState({ playerCount: 2, seed: 9999 });
    const initialSnapshot = JSON.stringify(s);
    for (let f = 0; f < 180; f++) {
      const inputs = script[f % script.length];
      const next = step(s, inputs);
      if (f === 0) {
        // Verify original state was NOT mutated
        assert.equal(JSON.stringify(s), initialSnapshot);
      }
      s = next;
    }
    return s;
  };

  const runA = runSimulation();
  const runB = runSimulation();

  assert.equal(runA.frame, 180);
  assert.equal(checksumState(runA), checksumState(runB));
  assert.deepEqual(runA, runB);
});

test('semi-solid platform supports jump-through, landing, and drop-through with DOWN', () => {
  let s = createInitialState({ playerCount: 2, seed: 100 });
  // Place P1 under the left semi-solid platform (x: 162..266, y: 194) standing on main platform (y: 268)
  s.players[0].x = 210;
  s.players[0].y = 268;
  s.players[0].onGround = true;

  // Jump up through semi-solid platform
  s = step(s, [INPUT_JUMP, INPUT_NONE]);
  for (let f = 0; f < 45; f++) {
    s = step(s, [INPUT_NONE, INPUT_NONE]);
  }
  // Should have landed on the semi-solid platform at y === 194
  assert.equal(s.players[0].onGround, true);
  assert.equal(s.players[0].y, 194);

  // Press DOWN to drop through semi-solid platform
  s = step(s, [INPUT_DOWN, INPUT_NONE]);
  for (let f = 0; f < 30; f++) {
    s = step(s, [INPUT_NONE, INPUT_NONE]);
  }
  // Should have fallen down onto the main solid platform at y === 268
  assert.equal(s.players[0].onGround, true);
  assert.equal(s.players[0].y, 268);
});

test('combat hitboxes deal damage and knockback scales with accumulated percentage', () => {
  const measureLaunchSpeed = (initialDamage) => {
    let s = createInitialState({ playerCount: 2, seed: 1 });
    s.players[0].x = 300;
    s.players[0].y = 268;
    s.players[0].facing = 1;
    s.players[0].onGround = true;

    s.players[1].x = 322;
    s.players[1].y = 268;
    s.players[1].facing = -1;
    s.players[1].onGround = true;
    s.players[1].damage = initialDamage;

    // Trigger P1 heavy attack
    s = step(s, [INPUT_HEAVY, INPUT_NONE]);
    for (let f = 0; f < 15; f++) {
      s = step(s, [INPUT_NONE, INPUT_NONE]);
      if (s.players[1].state === PLAYER_STATE.HITSTUN) {
        return {
          damage: s.players[1].damage,
          speed: Math.hypot(s.players[1].vx, s.players[1].vy),
        };
      }
    }
    return null;
  };

  const lowPct = measureLaunchSpeed(0);
  const highPct = measureLaunchSpeed(120);

  assert.ok(lowPct, 'Low % hit should connect');
  assert.ok(highPct, 'High % hit should connect');
  assert.equal(lowPct.damage, 15);
  assert.equal(highPct.damage, 135);
  assert.ok(
    highPct.speed > lowPct.speed * 1.8,
    `Expected high-% knockback (${highPct.speed}) to be much stronger than low-% (${lowPct.speed})`
  );
});

test('blast zone KO decrements stocks and ends match when last opponent is eliminated', () => {
  let s = createInitialState({ playerCount: 2, stocks: 1, seed: 7 });
  // Push P2 outside right blast zone
  s.players[1].x = 900;
  s = step(s, [INPUT_NONE, INPUT_NONE]);

  assert.equal(s.players[1].stocks, 0);
  assert.equal(s.players[1].state, PLAYER_STATE.ELIMINATED);
  assert.equal(s.phase, MATCH_PHASE.FINISHED);
  assert.equal(s.winnerId, 0);
});

test('engine dynamically supports 4 players without rewriting simulation', () => {
  let s = createInitialState({ playerCount: 4, stocks: 3, seed: 2025 });
  assert.equal(s.players.length, 4);

  for (let f = 0; f < 60; f++) {
    s = step(s, [INPUT_RIGHT, INPUT_LEFT, INPUT_JUMP, INPUT_LIGHT]);
  }
  assert.equal(s.frame, 60);
  assert.equal(s.players.length, 4);
});

test('horde mode spawns level-1 1HP NPCs, pauses between waves, scales waves, and levels up player HP & ATK', () => {
  let s = createInitialState({ playerCount: 2, seed: 42, gameMode: GAME_MODE.HORDE });
  assert.equal(s.horde.wave, 1);

  // Advance until first wave-1 NPC spawns
  for (let f = 0; f < 65; f++) {
    s = step(s, [INPUT_NONE, INPUT_NONE]);
  }
  assert.ok(s.horde.npcs.length >= 1, 'Wave 1 NPC should spawn');
  assert.equal(s.horde.npcs[0].level, 1);
  assert.equal(s.horde.npcs[0].maxHp, 1);

  // Simulate clearing wave 1 -> enters breather intermission & levels up players immediately
  s.horde.enemiesRemainingToSpawn = 0;
  s.horde.npcs = [];
  const prevMaxHp = s.players[0].maxHp;
  const prevAtk = s.players[0].attackBonus;

  s = step(s, [INPUT_NONE, INPUT_NONE]);
  assert.ok(s.horde.intermissionFrames > 0, 'Should enter breather pause between waves');
  assert.equal(s.players[0].level, 2);
  assert.ok(s.players[0].maxHp > prevMaxHp, 'Player maxHp should increase on wave up');
  assert.ok(s.players[0].attackBonus > prevAtk, 'Player attackBonus should increase on wave up');

  // Advance through breather pause (270 frames) + wave-2 spawn delay
  for (let f = 0; f < 325; f++) {
    s = step(s, [INPUT_NONE, INPUT_NONE]);
  }
  assert.equal(s.horde.wave, 2);
  assert.ok(s.horde.npcs.length >= 1, 'Wave 2 NPC should spawn after breather');
  assert.equal(s.horde.npcs[0].level, 2);
  assert.ok(s.horde.npcs[0].maxHp > 1, 'Wave 2 NPC HP should scale above 1');
});

test('Smash gives each fighter 10000 HP per stock and ends after the last KO', () => {
  let state = createInitialState();
  assert.ok(state.players.every(p => p.hp === 10000 && p.stocks === 3 && p.level === 1));
  for (let remaining = 2; remaining >= 0; remaining--) {
    state.players[1].hp = 0;
    state = step(state, [0, 0]);
    assert.equal(state.players[1].stocks, remaining);
    assert.equal(state.players[1].hp, remaining ? 10000 : 0);
    while (state.players[1].state === PLAYER_STATE.RESPAWN) state = step(state, [0, 0]);
  }
  assert.equal(state.winnerId, 0);
});
