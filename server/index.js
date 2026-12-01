import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const HEARTBEAT_INTERVAL_MS = 25000;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Room store: Map<roomCode, { code, seed, maxPlayers, peers: Map<playerId, ws> }>
 */
const rooms = new Map();

function generateRoomCode(length = 4) {
  for (let attempt = 0; attempt < 32; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(length);
    for (let i = 0; i < length; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateMatchSeed() {
  return crypto.randomBytes(4).readUInt32BE(0) || 1337;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function findFreePlayerId(room) {
  for (let id = 0; id < room.maxPlayers; id++) {
    if (!room.peers.has(id)) return id;
  }
  return -1;
}

function leaveCurrentRoom(ws) {
  const { roomCode, playerId } = ws.meta || {};
  if (!roomCode) return;

  const room = rooms.get(roomCode);
  ws.meta = {};
  if (!room) return;

  room.peers.delete(playerId);

  for (const [, peerWs] of room.peers.entries()) {
    sendJson(peerWs, {
      type: 'peer_left',
      roomCode,
      peerId: playerId,
    });
  }

  if (room.peers.size === 0) {
    rooms.delete(roomCode);
  }
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw.toString('utf8'));
  } catch {
    sendJson(ws, { type: 'error', message: 'Invalid JSON payload' });
    return;
  }

  if (!msg || typeof msg.type !== 'string') {
    sendJson(ws, { type: 'error', message: 'Missing message type' });
    return;
  }

  switch (msg.type) {
    case 'create_room': {
      leaveCurrentRoom(ws);
      const maxPlayers = Math.min(4, Math.max(2, Number(msg.maxPlayers) || 2));
      const roomCode = generateRoomCode(4);
      const seed = generateMatchSeed();
      const characterId = typeof msg.characterId === 'string' ? msg.characterId : 'samy';
      const gameMode = msg.gameMode === 'horde' ? 'horde' : 'smash';
      const room = {
        code: roomCode,
        seed,
        maxPlayers,
        gameMode,
        peers: new Map([[0, ws]]),
        characters: new Map([[0, characterId]]),
      };
      rooms.set(roomCode, room);
      ws.meta = { roomCode, playerId: 0 };

      sendJson(ws, {
        type: 'room_created',
        roomCode,
        playerId: 0,
        maxPlayers,
        seed,
        characterId,
        gameMode,
      });
      break;
    }

    case 'join_room': {
      leaveCurrentRoom(ws);
      const roomCode = String(msg.roomCode || '')
        .trim()
        .toUpperCase();
      const room = rooms.get(roomCode);
      if (!room) {
        sendJson(ws, { type: 'error', message: `Room "${roomCode}" not found` });
        return;
      }

      const playerId = findFreePlayerId(room);
      if (playerId === -1) {
        sendJson(ws, { type: 'error', message: `Room "${roomCode}" is full` });
        return;
      }

      const existingPeerIds = Array.from(room.peers.keys());
      const characterId = typeof msg.characterId === 'string' ? msg.characterId : 'henry';
      room.peers.set(playerId, ws);
      room.characters.set(playerId, characterId);
      ws.meta = { roomCode, playerId };

      sendJson(ws, {
        type: 'room_joined',
        roomCode,
        playerId,
        maxPlayers: room.maxPlayers,
        seed: room.seed,
        peers: existingPeerIds,
        characterId,
      });

      for (const [, peerWs] of room.peers.entries()) {
        if (peerWs !== ws) {
          sendJson(peerWs, {
            type: 'peer_joined',
            roomCode,
            peerId: playerId,
            characterId,
          });
        }
      }

      if (room.peers.size === room.maxPlayers) {
        const characters = [];
        for (let i = 0; i < room.maxPlayers; i++) {
          characters.push(room.characters.get(i) || 'samy');
        }
        for (const [, peerWs] of room.peers.entries()) {
          sendJson(peerWs, {
            type: 'room_ready',
            roomCode,
            playerCount: room.peers.size,
            seed: room.seed,
            gameMode: room.gameMode,
            characters,
          });
        }
      }
      break;
    }

    case 'signal':
    case 'relay': {
      const { roomCode, playerId } = ws.meta || {};
      if (!roomCode) {
        sendJson(ws, { type: 'error', message: 'Not inside a room' });
        return;
      }
      const room = rooms.get(roomCode);
      if (!room) return;

      const targetId = Number(msg.to);
      const targetWs = room.peers.get(targetId);
      if (!targetWs) {
        if (msg.type === 'signal') {
          sendJson(ws, { type: 'error', message: `Target peer ${targetId} not found` });
        }
        return;
      }

      sendJson(targetWs, {
        type: msg.type,
        from: playerId,
        to: targetId,
        payload: msg.payload,
      });
      break;
    }

    case 'leave_room': {
      leaveCurrentRoom(ws);
      break;
    }

    default:
      sendJson(ws, { type: 'error', message: `Unknown message type: ${msg.type}` });
  }
}

export function createSignalingServer() {
  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          rooms: rooms.size,
          uptimeSec: Math.round(process.uptime()),
        })
      );
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Smash IBBC WebRTC Signaling Server\n');
  });

  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.meta = {};

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data) => handleMessage(ws, data));
    ws.on('close', () => leaveCurrentRoom(ws));
    ws.on('error', () => leaveCurrentRoom(ws));
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        leaveCurrentRoom(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  return { server, wss, rooms };
}

// Start directly when executed as main entry point
const isMain =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));

if (isMain) {
  const { server } = createSignalingServer();
  server.listen(PORT, HOST, () => {
    console.log(`[signaling] Listening on http://${HOST}:${PORT} (WS & /health)`);
  });

  const shutdown = () => {
    console.log('[signaling] Shutting down...');
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
