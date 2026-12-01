// Compact binary packet types for unreliable/unordered RTCDataChannel
export const PACKET_INPUT = 1;
export const PACKET_PING = 2;
export const PACKET_PONG = 3;
export const PACKET_CHECKSUM = 4;
export const PACKET_REMATCH = 5;
export const PACKET_ADV_JSON = 6;

/**
 * Encodes a redundant window of local inputs for UDP-like resilience:
 * [0]      uint8  PACKET_INPUT
 * [1]      uint8  senderId
 * [2..5]   int32  ackFrame (latest contiguous remote frame received)
 * [6..7]   int16  remoteFrameAdvantage * 10 (fixed-point tenths of a frame)
 * [8..11]  int32  startFrame (oldest frame included in this packet)
 * [12]     uint8  count (number of sequential input bytes)
 * [13..]   uint8[count] input bitmasks for startFrame .. startFrame + count - 1
 */
export function encodeInputPacket({ senderId, ackFrame, frameAdvantage = 0, startFrame, inputs }) {
  const count = Math.min(255, inputs.length);
  const buffer = new ArrayBuffer(13 + count);
  const view = new DataView(buffer);

  view.setUint8(0, PACKET_INPUT);
  view.setUint8(1, senderId & 0xff);
  view.setInt32(2, ackFrame, true);
  view.setInt16(6, Math.max(-32000, Math.min(32000, Math.round(frameAdvantage * 10))), true);
  view.setInt32(8, startFrame, true);
  view.setUint8(12, count);

  for (let i = 0; i < count; i++) {
    view.setUint8(13 + i, inputs[i] & 0xff);
  }

  return buffer;
}

export function encodePingPacket(timestampMs) {
  const buffer = new ArrayBuffer(9);
  const view = new DataView(buffer);
  view.setUint8(0, PACKET_PING);
  view.setFloat64(1, timestampMs, true);
  return buffer;
}

export function encodePongPacket(timestampMs) {
  const buffer = new ArrayBuffer(9);
  const view = new DataView(buffer);
  view.setUint8(0, PACKET_PONG);
  view.setFloat64(1, timestampMs, true);
  return buffer;
}

export function encodeChecksumPacket(frame, checksum) {
  const buffer = new ArrayBuffer(9);
  const view = new DataView(buffer);
  view.setUint8(0, PACKET_CHECKSUM);
  view.setInt32(1, frame, true);
  view.setUint32(5, checksum >>> 0, true);
  return buffer;
}

export function encodeRematchPacket(seed) {
  const buffer = new ArrayBuffer(5);
  const view = new DataView(buffer);
  view.setUint8(0, PACKET_REMATCH);
  view.setUint32(1, seed >>> 0, true);
  return buffer;
}

export function encodeAdvJsonPacket(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const buffer = new ArrayBuffer(1 + bytes.length);
  const out = new Uint8Array(buffer);
  out[0] = PACKET_ADV_JSON;
  out.set(bytes, 1);
  return buffer;
}

export function decodePacket(arrayBuffer) {
  if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 1) {
    return null;
  }
  const view = new DataView(arrayBuffer);
  const type = view.getUint8(0);

  switch (type) {
    case PACKET_INPUT: {
      if (arrayBuffer.byteLength < 13) return null;
      const senderId = view.getUint8(1);
      const ackFrame = view.getInt32(2, true);
      const frameAdvantage = view.getInt16(6, true) / 10;
      const startFrame = view.getInt32(8, true);
      const count = view.getUint8(12);
      if (arrayBuffer.byteLength < 13 + count) return null;

      const inputs = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        inputs[i] = view.getUint8(13 + i);
      }
      return { type, senderId, ackFrame, frameAdvantage, startFrame, inputs };
    }

    case PACKET_PING:
    case PACKET_PONG: {
      if (arrayBuffer.byteLength < 9) return null;
      return { type, timestampMs: view.getFloat64(1, true) };
    }

    case PACKET_CHECKSUM: {
      if (arrayBuffer.byteLength < 9) return null;
      return {
        type,
        frame: view.getInt32(1, true),
        checksum: view.getUint32(5, true),
      };
    }

    case PACKET_REMATCH: {
      if (arrayBuffer.byteLength < 5) return null;
      return {
        type,
        seed: view.getUint32(1, true),
      };
    }

    case PACKET_ADV_JSON: {
      try {
        const text = new TextDecoder().decode(new Uint8Array(arrayBuffer, 1));
        return { type, payload: JSON.parse(text) };
      } catch {
        return null;
      }
    }

    default:
      return null;
  }
}
