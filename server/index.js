import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const HEARTBEAT_INTERVAL_MS = 25000;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(rooms, length = 4) {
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

function publicRoomInfo(room) {
  return {
    roomCode: room.code,
    name: `${room.gameMode === 'horde' ? 'Horda' : 'Smash'} ${room.code}`,
    gameMode: room.gameMode,
    playerCount: room.peers.size,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    hostCharacterId: room.characters.get(room.hostId),
  };
}

function roomDirectory(rooms) {
  return {
    type: 'rooms_list',
    rooms: Array.from(rooms.values())
      .filter(room => room.public && !room.started)
      .map(publicRoomInfo),
  };
}

function updateDirectory({ rooms, subscribers }) {
  const message = roomDirectory(rooms);
  for (const ws of subscribers) sendJson(ws, message);
}

function broadcastRoomState(room) {
  const players = Array.from(room.characters, ([playerId, characterId]) => ({ playerId, characterId }));
  const message = { type: 'room_state', ...publicRoomInfo(room), players };
  for (const peer of room.peers.values()) sendJson(peer, message);
}

function startMatch(room) {
  room.started = true;
  const characters = Array.from({ length: room.maxPlayers }, (_, id) => room.characters.get(id) || 'samy');
  const message = {
    type: 'room_ready',
    roomCode: room.code,
    playerCount: room.peers.size,
    seed: room.seed,
    gameMode: room.gameMode,
    hostId: room.hostId,
    characters,
  };
  for (const peer of room.peers.values()) sendJson(peer, message);
}

function leaveCurrentRoom(ws, lobby, reason = 'left') {
  const { roomCode, playerId } = ws.meta;
  if (!roomCode) return;
  const room = lobby.rooms.get(roomCode);
  ws.meta = {};
  if (!room) return;

  room.peers.delete(playerId);
  room.characters.delete(playerId);
  if (room.public && room.started) {
    for (const peer of room.peers.values()) {
      peer.meta = {};
      sendJson(peer, { type: 'room_closed', roomCode, peerId: playerId, reason });
    }
    lobby.rooms.delete(roomCode);
    return;
  }

  for (const peer of room.peers.values()) {
    sendJson(peer, { type: 'peer_left', roomCode, peerId: playerId });
  }
  if (!room.peers.size) {
    lobby.rooms.delete(roomCode);
  } else if (room.public) {
    if (room.hostId === playerId) room.hostId = room.peers.keys().next().value;
    broadcastRoomState(room);
  }
  if (room.public) updateDirectory(lobby);
}

function handleMessage(ws, raw, lobby) {
  const { rooms } = lobby;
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
    case 'list_rooms': {
      lobby.subscribers.add(ws);
      sendJson(ws, roomDirectory(rooms));
      break;
    }

    case 'start_game': {
      const room = rooms.get(ws.meta.roomCode);
      if (!room?.public || room.started || ws.meta.playerId !== room.hostId || room.peers.size !== 2) {
        sendJson(ws, { type: 'error', message: 'Solo el anfitrión puede comenzar una sala con dos jugadores.' });
        return;
      }
      startMatch(room);
      updateDirectory(lobby);
      break;
    }

    case 'create_room': {
      leaveCurrentRoom(ws, lobby);
      const isPublic = msg.public === true;
      const maxPlayers = isPublic ? 2 : Math.min(4, Math.max(2, Math.trunc(Number(msg.maxPlayers)) || 2));
      const roomCode = generateRoomCode(rooms);
      const seed = generateMatchSeed();
      const characterId = typeof msg.characterId === 'string' ? msg.characterId : 'samy';
      const gameMode = msg.gameMode === 'horde' ? 'horde' : 'smash';
      const room = {
        code: roomCode,
        public: isPublic,
        started: false,
        hostId: 0,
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
        public: isPublic,
      });
      if (isPublic) {
        broadcastRoomState(room);
        updateDirectory(lobby);
      }
      break;
    }

    case 'join_room': {
      const roomCode = String(msg.roomCode || '')
        .trim()
        .toUpperCase();
      const room = rooms.get(roomCode);
      if (!room) {
        sendJson(ws, { type: 'error', message: `Room "${roomCode}" not found` });
        return;
      }

      if (room.public && room.started) {
        sendJson(ws, { type: 'error', message: 'La partida ya comenzó.' });
        return;
      }
      if (roomCode === ws.meta.roomCode) {
        if (room.public) broadcastRoomState(room);
        return;
      }
      const playerId = findFreePlayerId(room);
      if (playerId === -1) {
        sendJson(ws, { type: 'error', message: `Room "${roomCode}" is full` });
        return;
      }

      leaveCurrentRoom(ws, lobby);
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
        gameMode: room.gameMode,
        public: room.public,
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

      if (room.public) {
        broadcastRoomState(room);
        updateDirectory(lobby);
      } else if (room.peers.size === room.maxPlayers) {
        startMatch(room);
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
      leaveCurrentRoom(ws, lobby);
      break;
    }

    default:
      sendJson(ws, { type: 'error', message: `Unknown message type: ${msg.type}` });
  }
}

export function createSignalingServer() {
  const rooms = new Map();
  const lobby = { rooms, subscribers: new Set() };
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

    ws.on('message', data => handleMessage(ws, data, lobby));
    const disconnect = () => {
      lobby.subscribers.delete(ws);
      leaveCurrentRoom(ws, lobby, 'connection_lost');
    };
    ws.on('close', disconnect);
    ws.on('error', disconnect);
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        leaveCurrentRoom(ws, lobby, 'connection_lost');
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
