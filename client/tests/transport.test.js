import test from 'node:test';
import assert from 'node:assert/strict';
import { WebRTCTransport } from '../src/netcode/webrtc.js';
import { encodeAdvJsonPacket, decodePacket } from '../src/netcode/protocol.js';

function mockOpenChannel(t) {
  const channel = { readyState: 'open', send() {}, close() {} };
  class Peer {
    createDataChannel() { return channel; }
    close() {}
  }
  const previous = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = Peer;
  t.after(() => {
    if (previous) globalThis.RTCPeerConnection = previous;
    else delete globalThis.RTCPeerConnection;
  });

  return channel;
}

test('a dropped data channel continues the same match over the signaling relay', t => {
  const channel = mockOpenChannel(t);
  const sent = [];
  const signaling = {
    on: () => () => {},
    sendRelay: (peer, payload) => sent.push({ peer, payload }),
  };
  let starts = 0;
  let closes = 0;
  const transport = new WebRTCTransport({
    signaling, localPlayerId: 0, remotePlayerId: 1, isInitiator: true,
    onOpen: () => starts++, onClose: () => closes++,
  });
  t.after(() => transport.close());
  channel.onopen();
  channel.readyState = 'closed';
  channel.onclose();
  transport.sendRaw(encodeAdvJsonPacket({ kind: 'horde', wave: 4 }));
  assert.equal(starts, 1);
  assert.equal(closes, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].peer, 1);
  const bytes = Uint8Array.from(Buffer.from(sent[0].payload, 'base64'));
  assert.deepEqual(decodePacket(bytes.buffer).payload, { kind: 'horde', wave: 4 });
  transport.close();
  assert.equal(transport.isOpen(), false);
  assert.equal(closes, 1);
});

test('losing signaling preserves a working direct channel until the peer disconnects', t => {
  const channel = mockOpenChannel(t);
  let closed = 0;
  const transport = new WebRTCTransport({
    signaling: { on: () => () => {} }, localPlayerId: 0, remotePlayerId: 1, isInitiator: true,
    onClose: () => closed++,
  });
  t.after(() => transport.close());
  channel.onopen();
  transport.loseRelay();
  assert.ok(transport.isOpen());
  assert.equal(closed, 0);
  channel.readyState = 'closed';
  channel.onclose();
  assert.equal(transport.isOpen(), false);
  assert.equal(closed, 1);
});
