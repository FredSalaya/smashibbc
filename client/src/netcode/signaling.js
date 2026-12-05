/**
 * Lightweight WebSocket client for room creation/joining and WebRTC SDP/ICE relay.
 */
export class SignalingClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.listeners = new Map();
  }

  on(type, handler) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(handler);
    return () => this.listeners.get(type)?.delete(handler);
  }

  emit(type, payload) {
    const handlers = this.listeners.get(type);
    if (!handlers) return;
    for (const h of handlers) {
      h(payload);
    }
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.emit('open', {});
        resolve();
      });

      ws.addEventListener('error', (err) => {
        this.emit('error', { message: 'WebSocket connection error', err });
        reject(new Error(`Could not connect to signaling server at ${this.url}`));
      });

      ws.addEventListener('close', () => {
        this.emit('close', {});
      });

      ws.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg && msg.type) {
          this.emit(msg.type, msg);
        }
      });
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  createRoom(maxPlayers = 2, characterId = 'samy', gameMode = 'smash', publicRoom = false) {
    this.send({ type: 'create_room', maxPlayers, characterId, gameMode, public: publicRoom });
  }

  joinRoom(roomCode, characterId = 'henry') {
    this.send({
      type: 'join_room',
      roomCode: String(roomCode).trim().toUpperCase(),
      characterId,
    });
  }

  sendSignal(to, payload) {
    this.send({ type: 'signal', to, payload });
  }

  sendRelay(to, payload) {
    this.send({ type: 'relay', to, payload });
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
