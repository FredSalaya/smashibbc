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
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const P2P_FALLBACK_TIMEOUT_MS = 3500;

function bufferToBase64(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * WebRTC P2P transport using an unreliable, unordered RTCDataChannel:
 * { ordered: false, maxRetransmits: 0 }
 * Includes an automatic WebSocket relay fallback if direct P2P cannot punch
 * through strict mobile/carrier NAT within 3.5s, so matches always start.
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

    try {
      this.pc = new RTCPeerConnection({ iceServers });
    } catch {
      this.pc = null;
    }
    this.dc = null;
    this.pendingIce = [];
    this.remoteDescSet = false;
    this.pingMs = 0;
    this.pingTimer = null;
    this.fallbackTimer = null;
    this.opened = false;
    this.useRelay = false;
    this.relayAvailable = true;
    this.closed = false;

    this._unsubscribeRelay = this.signaling.on('relay', (msg) => {
      if (msg.from !== this.remotePlayerId || typeof msg.payload !== 'string') return;
      if (!this.useRelay) {
        this._activateRelayFallback();
      }
      this._handleIncomingBuffer(base64ToBuffer(msg.payload));
    });

    if (this.pc) this._setupPeerConnection();
    else queueMicrotask(() => this._activateRelayFallback());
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

    this.pc.oniceconnectionstatechange = () => {
      const state = this.pc.iceConnectionState;
      if (state === 'failed' || state === 'disconnected') {
        this._activateRelayFallback();
      }
    };

    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      if (state === 'disconnected' || state === 'failed' || state === 'closed') {
        this._activateRelayFallback();
      }
    };

    if (this.isInitiator) {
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

    // If direct P2P doesn't open within 3.5s (e.g. mobile 4G/5G symmetric NAT), switch to WS relay
    this.fallbackTimer = setTimeout(() => {
      if (!this.opened && !this.closed) {
        this._activateRelayFallback();
      }
    }, P2P_FALLBACK_TIMEOUT_MS);
  }

  loseRelay() {
    this.relayAvailable = false;
    if (this.useRelay || this.dc?.readyState !== 'open') this.close();
  }

  _activateRelayFallback() {
    if (this.closed || this.useRelay) return;
    if (!this.relayAvailable) {
      this.close();
      return;
    }
    this.useRelay = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (!this.opened) {
      this.opened = true;
      this._startPingLoop();
      this.onOpen?.();
    }
  }

  _attachDataChannel(dc) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';

    dc.onopen = () => {
      if (this.fallbackTimer) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      if (this.closed) return;
      if (!this.opened) {
        this.opened = true;
        this._startPingLoop();
        this.onOpen?.();
      }
    };

    dc.onclose = () => {
      this._activateRelayFallback();
    };

    dc.onmessage = (event) => {
      if (!(event.data instanceof ArrayBuffer)) return;
      this._handleIncomingBuffer(event.data);
    };
  }

  _handleIncomingBuffer(arrayBuffer) {
    const packet = decodePacket(arrayBuffer);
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
  }

  async start() {
    if (!this.isInitiator || !this.pc) return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.signaling.sendSignal(this.remotePlayerId, {
      kind: 'offer',
      sdp: this.pc.localDescription,
    });
  }

  async _handleSignal(payload) {
    if (!payload || this.closed) return;

    try {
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
    } catch {
      this._activateRelayFallback();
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
    if (this.closed) return false;
    if (this.useRelay) return true;
    return Boolean(this.dc && this.dc.readyState === 'open');
  }

  sendRaw(arrayBuffer) {
    if (!this.isOpen()) return;
    if (this.useRelay) {
      this.signaling.sendRelay(this.remotePlayerId, bufferToBase64(arrayBuffer));
    } else {
      try {
        this.dc.send(arrayBuffer);
      } catch {
        this._activateRelayFallback();
        if (this.closed) return;
        this.signaling.sendRelay(this.remotePlayerId, bufferToBase64(arrayBuffer));
      }
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    this._stopPingLoop();
    this._unsubscribeSignal?.();
    this._unsubscribeRelay?.();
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
