import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createSignalingServer } from './index.js';

function waitForMessage(ws, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), 3000);
    const onMsg = (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    };
    ws.on('message', onMsg);
  });
}

test('signaling server handles /health, room creation/join, SDP relay, and cleanup', async () => {
  const { server, wss, rooms } = createSignalingServer();

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Health endpoint for Dokploy
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 200);
    const health = await res.json();
    assert.equal(health.status, 'ok');

    // 2. Connect two peers
    const ws1 = new WebSocket(`ws://127.0.0.1:${port}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${port}`);
    await Promise.all([
      new Promise((r) => ws1.once('open', r)),
      new Promise((r) => ws2.once('open', r)),
    ]);

    // 3. P1 creates room with characterId and gameMode
    const createdPromise = waitForMessage(ws1, (m) => m.type === 'room_created');
    ws1.send(JSON.stringify({ type: 'create_room', maxPlayers: 2, characterId: 'samy', gameMode: 'horde' }));
    const created = await createdPromise;
    assert.equal(created.playerId, 0);
    assert.equal(created.roomCode.length, 4);
    assert.equal(created.gameMode, 'horde');

    // 4. P2 joins room -> both receive room_ready with synced characters & gameMode
    const ready1 = waitForMessage(ws1, (m) => m.type === 'room_ready');
    const ready2 = waitForMessage(ws2, (m) => m.type === 'room_ready');
    ws2.send(JSON.stringify({ type: 'join_room', roomCode: created.roomCode, characterId: 'gatito' }));
    const [r1, r2] = await Promise.all([ready1, ready2]);
    assert.equal(r1.seed, r2.seed);
    assert.equal(r1.playerCount, 2);
    assert.equal(r1.gameMode, 'horde');
    assert.equal(r2.gameMode, 'horde');
    assert.deepEqual(r1.characters, ['samy', 'gatito']);
    assert.deepEqual(r2.characters, ['samy', 'gatito']);

    // 5. Relay WebRTC SDP offer from P1 to P2
    const signalReceived = waitForMessage(ws2, (m) => m.type === 'signal');
    ws1.send(
      JSON.stringify({
        type: 'signal',
        to: 1,
        payload: { kind: 'offer', sdp: { type: 'offer', sdp: 'v=0...' } },
      })
    );
    const sig = await signalReceived;
    assert.equal(sig.from, 0);
    assert.equal(sig.payload.kind, 'offer');

    // 6. Disconnect cleans up room
    ws1.close();
    ws2.close();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(rooms.size, 0);
  } finally {
    wss.close();
    await new Promise((r) => server.close(r));
  }
});
