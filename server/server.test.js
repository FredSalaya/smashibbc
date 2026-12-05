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

test('public waiting rooms transfer their host and start once on the host’s command', async t => {
  const { server, wss, rooms } = createSignalingServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    for (const peer of wss.clients) peer.terminate();
    wss.close();
    await new Promise(resolve => server.close(resolve));
  });

  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
    return ws;
  };
  const [browser, host, guest, third, privateHost] = await Promise.all(Array.from({ length: 5 }, connect));
  function receive(ws, type) {
    return waitForMessage(ws, msg => msg.type === type);
  }
  function send(ws, type, fields = {}) {
    ws.send(JSON.stringify({ type, ...fields }));
  }

  const privateRoom = receive(privateHost, 'room_created');
  send(privateHost, 'create_room');
  await privateRoom;
  const initialList = receive(browser, 'rooms_list');
  send(browser, 'list_rooms');
  assert.deepEqual((await initialList).rooms, []);

  const listed = receive(browser, 'rooms_list');
  send(host, 'create_room', { public: true, gameMode: 'horde', characterId: 'samy', maxPlayers: 4 });
  const [room] = (await listed).rooms;
  const roomCode = room.roomCode;
  assert.equal(room.maxPlayers, 2);
  assert.equal(room.playerCount, 1);
  assert.equal(room.gameMode, 'horde');
  const premature = receive(host, 'error');
  send(host, 'start_game');
  await premature;

  const waiting = receive(guest, 'room_state');
  const occupied = receive(browser, 'rooms_list');
  send(guest, 'join_room', { roomCode, characterId: 'henry' });
  assert.deepEqual((await waiting).players.map(p => p.playerId), [0, 1]);
  assert.equal((await occupied).rooms[0].playerCount, 2);
  assert.equal(rooms.get(roomCode).started, false);
  const forbidden = receive(guest, 'error');
  send(guest, 'start_game');
  await forbidden;
  const full = receive(third, 'error');
  send(third, 'join_room', { roomCode });
  await full;

  const migrated = receive(guest, 'room_state');
  const reopened = receive(browser, 'rooms_list');
  host.close();
  assert.equal((await migrated).hostId, 1);
  assert.equal((await reopened).rooms[0].hostCharacterId, 'henry');
  const replacement = receive(third, 'room_state');
  const filledAgain = receive(browser, 'rooms_list');
  send(third, 'join_room', { roomCode, characterId: 'gatito' });
  assert.equal((await replacement).hostId, 1);
  await filledAgain;

  const ready = Promise.all([receive(guest, 'room_ready'), receive(third, 'room_ready')]);
  const unlisted = receive(browser, 'rooms_list');
  send(guest, 'start_game');
  for (const start of await ready) {
    assert.equal(start.hostId, 1);
    assert.deepEqual(start.characters, ['gatito', 'henry']);
  }
  assert.deepEqual((await unlisted).rooms, []);
  const denied = receive(browser, 'error');
  send(browser, 'join_room', { roomCode });
  await denied;

  const closed = receive(third, 'room_closed');
  send(guest, 'leave_room');
  assert.equal((await closed).roomCode, roomCode);
  assert.equal(rooms.has(roomCode), false);
});
