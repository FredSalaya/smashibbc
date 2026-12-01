import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INPUT_HEAVY,
  INPUT_JUMP,
  INPUT_LEFT,
  INPUT_LIGHT,
  INPUT_NONE,
  INPUT_RIGHT,
} from '../src/engine/inputs.js';
import { checksumState } from '../src/engine/state.js';
import {
  decodePacket,
  encodeChecksumPacket,
  encodeInputPacket,
  encodePingPacket,
  encodeRematchPacket,
  PACKET_CHECKSUM,
  PACKET_INPUT,
  PACKET_PING,
  PACKET_REMATCH,
} from '../src/netcode/protocol.js';
import { RollbackManager } from '../src/netcode/rollbackManager.js';

test('binary protocol encodes and decodes all packet types cleanly', () => {
  const inputBuf = encodeInputPacket({
    senderId: 1,
    ackFrame: 42,
    frameAdvantage: 1.5,
    startFrame: 40,
    inputs: [INPUT_LEFT, INPUT_JUMP, INPUT_LIGHT],
  });
  const decodedInput = decodePacket(inputBuf);
  assert.equal(decodedInput.type, PACKET_INPUT);
  assert.equal(decodedInput.senderId, 1);
  assert.equal(decodedInput.ackFrame, 42);
  assert.equal(decodedInput.frameAdvantage, 1.5);
  assert.equal(decodedInput.startFrame, 40);
  assert.deepEqual(Array.from(decodedInput.inputs), [INPUT_LEFT, INPUT_JUMP, INPUT_LIGHT]);

  const ping = decodePacket(encodePingPacket(12345.5));
  assert.equal(ping.type, PACKET_PING);
  assert.equal(ping.timestampMs, 12345.5);

  const chk = decodePacket(encodeChecksumPacket(60, 0xdeadbeef));
  assert.equal(chk.type, PACKET_CHECKSUM);
  assert.equal(chk.frame, 60);
  assert.equal(chk.checksum, 0xdeadbeef);

  const rematch = decodePacket(encodeRematchPacket(777));
  assert.equal(rematch.type, PACKET_REMATCH);
  assert.equal(rematch.seed, 777);
});

test('two RollbackManager peers converge to identical state under 5-frame latency & packet loss', () => {
  const inFlightToP1 = []; // { deliverAtFrame, buffer }
  const inFlightToP0 = [];
  let simTick = 0;

  const p0 = new RollbackManager({
    playerCount: 2,
    localPlayerId: 0,
    inputDelay: 2,
    seed: 5555,
    onSendPacket: (buf) => {
      // Simulate 20% packet loss + 5-frame one-way latency
      if (simTick % 5 !== 0) {
        inFlightToP1.push({ deliverAtFrame: simTick + 5, buffer: buf });
      }
    },
  });

  const p1 = new RollbackManager({
    playerCount: 2,
    localPlayerId: 1,
    inputDelay: 2,
    seed: 5555,
    onSendPacket: (buf) => {
      if (simTick % 7 !== 0) {
        inFlightToP0.push({ deliverAtFrame: simTick + 5, buffer: buf });
      }
    },
  });

  const p0Script = (f) => {
    if (f < 25) return INPUT_RIGHT;
    if (f === 25) return INPUT_RIGHT | INPUT_JUMP;
    if (f === 40) return INPUT_LIGHT;
    if (f >= 60 && f < 80) return INPUT_LEFT;
    if (f === 85) return INPUT_HEAVY;
    return INPUT_NONE;
  };

  const p1Script = (f) => {
    if (f < 20) return INPUT_LEFT;
    if (f === 22) return INPUT_LEFT | INPUT_JUMP;
    if (f === 42) return INPUT_HEAVY;
    if (f >= 55 && f < 75) return INPUT_RIGHT;
    if (f === 80) return INPUT_LIGHT;
    return INPUT_NONE;
  };

  // Run 140 frames with latency + drops
  for (simTick = 0; simTick < 140; simTick++) {
    // Deliver packets scheduled for this tick
    for (let i = inFlightToP0.length - 1; i >= 0; i--) {
      if (inFlightToP0[i].deliverAtFrame <= simTick) {
        p0.handlePacket(decodePacket(inFlightToP0[i].buffer));
        inFlightToP0.splice(i, 1);
      }
    }
    for (let i = inFlightToP1.length - 1; i >= 0; i--) {
      if (inFlightToP1[i].deliverAtFrame <= simTick) {
        p1.handlePacket(decodePacket(inFlightToP1[i].buffer));
        inFlightToP1.splice(i, 1);
      }
    }

    p0.advanceFrame(p0Script(simTick));
    p1.advanceFrame(p1Script(simTick));
  }

  // Drain remaining in-flight packets and reconcile both peers
  while (inFlightToP0.length > 0) {
    p0.handlePacket(decodePacket(inFlightToP0.shift().buffer));
  }
  while (inFlightToP1.length > 0) {
    p1.handlePacket(decodePacket(inFlightToP1.shift().buffer));
  }
  p0.reconcile();
  p1.reconcile();

  assert.equal(p0.currentFrame, 140);
  assert.equal(p1.currentFrame, 140);
  assert.ok(p0.metrics.rollbackCount > 0, 'P0 should have performed rollbacks under 5f latency');
  assert.ok(p1.metrics.rollbackCount > 0, 'P1 should have performed rollbacks under 5f latency');
  assert.equal(p0.metrics.desyncDetected, false);
  assert.equal(p1.metrics.desyncDetected, false);
  assert.equal(
    checksumState(p0.state),
    checksumState(p1.state),
    'Both peers MUST converge to the exact same deterministic GameState after rollback reconciliation'
  );
  assert.deepEqual(p0.state, p1.state);
});
