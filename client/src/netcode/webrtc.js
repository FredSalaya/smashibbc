import {
  decodePacket,
  encodePingPacket,
  encodePongPacket,
  PACKET_PING,
  PACKET_PONG,
} from './protocol.js';

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

/**
 * WebRTC P2P transport using an unreliable, unordered RTCDataChannel:
 * { ordered: false, maxRetransmits: 0 }
 * Designed for low-latency GGPO-style rollback netcode.
 */
export class WebRTCTransport {
  constructor({
    signaling,
    localPlayerId,
    remotePlayerId,
    isInitiator,
    iceServers = DEFAULT_ICE_SERVERS,
    onOpen,
    onClose,
    onPacket,
    onPingUpdate,
  }) {
    this.signaling = signaling;
    this.localPlayerId = localPlayerId;
    this.remotePlayerId = remotePlayerId;
    this.isInitiator = isInitiator;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onPacket = onPacket;
    this.onPingUpdate = onPingUpdate;

    this.pc = new RTCPeerConnection({ iceServers });
    this.dc = null;
    this.pendingIce = [];
    this.remoteDescSet = false;
    this.pingMs = 0;
    this.pingTimer = null;
    this.closed = false;

    this._setupPeerConnection();
  }

  _setupPeerConnection() {
    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.signaling.sendSignal(this.remotePlayerId, {
          kind: 'ice-candidate',
          candidate: event.candidate,
        });
      }
    };

    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      if (state === 'disconnected' || state === 'failed' || state === 'closed') {
        this.close();
      }
    };

    if (this.isInitiator) {
      // Unreliable, unordered channel (UDP-like) for zero head-of-line blocking
      const dc = this.pc.createDataChannel('game-inputs', {
        ordered: false,
        maxRetransmits: 0,
      });
      this._attachDataChannel(dc);
    } else {
      this.pc.ondatachannel = (event) => {
        this._attachDataChannel(event.channel);
      };
    }

    this._unsubscribeSignal = this.signaling.on('signal', (msg) => {
      if (msg.from !== this.remotePlayerId) return;
      this._handleSignal(msg.payload);
    });
  }

  _attachDataChannel(dc) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      this._startPingLoop();
      this.onOpen?.();
    };

    dc.onclose = () => {
      this.close();
    };

    dc.onmessage = (event) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      const packet = decodePacket(event.data);
      if (!packet) return;

      if (packet.type === PACKET_PING) {
        this.sendRaw(encodePongPacket(packet.timestampMs));
        return;
      }

      if (packet.type === PACKET_PONG) {
        const rtt = Math.max(0, Math.round(performance.now() - packet.timestampMs));
        this.pingMs = this.pingMs === 0 ? rtt : Math.round(this.pingMs * 0.7 + rtt * 0.3);
        this.onPingUpdate?.(this.pingMs);
        return;
      }

      this.onPacket?.(packet);
    };
  }

  async start() {
    if (!this.isInitiator) return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signaling.sendSignal(this.remotePlayerId, {
      kind: 'offer',
      sdp: this.pc.localDescription,
    });
  }

  async _handleSignal(payload) {
    if (!payload || this.closed) return;

    if (payload.kind === 'offer') {
      await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      this.remoteDescSet = true;
      await this._flushPendingIce();

      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      this.signaling.sendSignal(this.remotePlayerId, {
        kind: 'answer',
        sdp: this.pc.localDescription,
      });
    } else if (payload.kind === 'answer') {
      await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      this.remoteDescSet = true;
      await this._flushPendingIce();
    } else if (payload.kind === 'ice-candidate' && payload.candidate) {
      if (this.remoteDescSet) {
        await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } else {
        this.pendingIce.push(payload.candidate);
      }
    }
  }

  async _flushPendingIce() {
    while (this.pendingIce.length > 0) {
      const cand = this.pendingIce.shift();
      await this.pc.addIceCandidate(new RTCIceCandidate(cand));
    }
  }

  _startPingLoop() {
    this._stopPingLoop();
    this.sendRaw(encodePingPacket(performance.now()));
    this.pingTimer = setInterval(() => {
      if (this.isOpen()) {
        this.sendRaw(encodePingPacket(performance.now()));
      }
    }, 500);
  }

  _stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  isOpen() {
    return Boolean(this.dc && this.dc.readyState === 'open');
  }

  sendRaw(arrayBuffer) {
    if (this.isOpen()) {
      this.dc.send(arrayBuffer);
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this._stopPingLoop();
    this._unsubscribeSignal?.();
    try {
      this.dc?.close();
    } catch {
      // ignore
    }
    try {
      this.pc?.close();
    } catch {
      // ignore
    }
    this.onClose?.();
  }
}
