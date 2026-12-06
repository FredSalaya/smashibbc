import { FIXED_DT_MS, GAME_MODE } from './engine/constants.js';
import {
  INPUT_DOWN,
  INPUT_HEAVY,
  INPUT_JUMP,
  INPUT_LEFT,
  INPUT_LIGHT,
  INPUT_RIGHT,
  INPUT_SHIELD,
  INPUT_UP,
} from './engine/inputs.js';
import { DEFAULT_STAGE } from './engine/stage.js';
import { createInitialState } from './engine/state.js';
import { stepInPlace } from './engine/simulation.js';
import {
  CHARACTER_ROSTER,
  DEFAULT_CHARACTER_IDS,
  PRELOAD_ASSET_URLS,
} from './characters/roster.js';
import { KeyboardInput } from './input/keyboard.js';
import { PixelRenderer } from './render/renderer.js';
import { SignalingClient } from './netcode/signaling.js';
import { WebRTCTransport } from './netcode/webrtc.js';
import { RollbackManager } from './netcode/rollbackManager.js';
import {
  encodeAdvJsonPacket,
  encodeRematchPacket,
  PACKET_ADV_JSON,
  PACKET_REMATCH,
} from './netcode/protocol.js';

// ============================================================================
// Screen Elements
// ============================================================================
const screens = {
  loading: document.getElementById('app-loading'),
  menu: document.getElementById('main-menu'),
  mpRoot: document.getElementById('mp-root'),
  mpOnline: document.getElementById('mp-online'),
  mpLobby: document.getElementById('mp-lobby'),
  mpCreate: document.getElementById('mp-create'),
  mpJoin: document.getElementById('mp-join'),
  mpOffline: document.getElementById('mp-offline'),
  adventure: document.getElementById('adventure-shell'),
  arena: document.getElementById('multiplayer-arena'),
};

const appLoadFill = document.getElementById('app-load-fill');
const appLoadStatus = document.getElementById('app-load-status');
const adventureFrame = document.getElementById('adventure-frame');

// Buttons & Inputs
const btnMenuPlay = document.getElementById('btn-menu-play');
const btnMenuMultiplayer = document.getElementById('btn-menu-multiplayer');
const btnMpOnline = document.getElementById('btn-mp-online');
const btnMpOffline = document.getElementById('btn-mp-offline');
const btnMpRootBack = document.getElementById('btn-mp-root-back');
const btnOnlineCreateView = document.getElementById('btn-online-create-view');
const btnOnlineJoinView = document.getElementById('btn-online-join-view');
const btnMpOnlineBack = document.getElementById('btn-mp-online-back');
const btnCreateModeSmash = document.getElementById('btn-create-mode-smash');
const btnCreateModeHorde = document.getElementById('btn-create-mode-horde');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnMpCreateBack = document.getElementById('btn-mp-create-back');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnMpJoinBack = document.getElementById('btn-mp-join-back');
const btnOfflineModeSmash = document.getElementById('btn-offline-mode-smash');
const btnOfflineModeHorde = document.getElementById('btn-offline-mode-horde');
const btnStartLocal = document.getElementById('btn-start-local');
const btnMpOfflineBack = document.getElementById('btn-mp-offline-back');

const btnArenaExit = document.getElementById('btn-arena-exit');
const btnArenaFullscreen = document.getElementById('btn-arena-fullscreen');
const btnDebug = document.getElementById('btn-debug');
const btnRematch = document.getElementById('btn-rematch');

const canvas = document.getElementById('game-canvas');
const inputServerUrl = document.getElementById('input-server-url');
const inputRoomCode = document.getElementById('input-room-code');
const selectInputDelay = document.getElementById('select-input-delay');
const selectLocalP1 = document.getElementById('select-local-p1');
const selectLocalP2 = document.getElementById('select-local-p2');
const selectOnlineChar = document.getElementById('select-online-char');
const createStatus = document.getElementById('create-status');
const joinStatus = document.getElementById('join-status');

const publicRooms = document.getElementById('public-rooms');
const directoryStatus = document.getElementById('directory-status');
const lobbyTitle = document.getElementById('lobby-title');
const lobbyMembers = document.getElementById('lobby-members');
const lobbyStatus = document.getElementById('lobby-status');
const lobbyStart = document.getElementById('btn-lobby-start');
let currentRoom = null;
let disconnectReason = null;

// Populate character selects
function populateCharacterSelect(selectEl, defaultId) {
  selectEl.innerHTML = '';
  for (const char of CHARACTER_ROSTER) {
    const opt = document.createElement('option');
    opt.value = char.id;
    opt.textContent = char.name;
    if (char.id === defaultId) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

populateCharacterSelect(selectLocalP1, 'samy');
populateCharacterSelect(selectLocalP2, 'henry');
populateCharacterSelect(selectOnlineChar, 'samy');

// Default Signaling URL:
// - Uses VITE_SIGNALING_URL when provided at build time
// - On localhost defaults to ws://localhost:8080
// - On production HTTPS domain (e.g. smash.salterio.com.mx) defaults to wss://ws-<hostname>
const isHttps = window.location.protocol === 'https:';
const isLocalhost =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
inputServerUrl.value =
  import.meta.env.VITE_SIGNALING_URL ||
  (isLocalhost
    ? 'ws://localhost:8080'
    : `${isHttps ? 'wss:' : 'ws:'}//ws-${window.location.hostname}`);

// Subsystems
const renderer = new PixelRenderer(canvas, DEFAULT_STAGE);
const keyboard = new KeyboardInput();

// Touch controls wiring for mobile play
const TOUCH_FLAG_MAP = {
  left: INPUT_LEFT,
  right: INPUT_RIGHT,
  up: INPUT_UP,
  down: INPUT_DOWN,
  jump: INPUT_JUMP,
  light: INPUT_LIGHT,
  heavy: INPUT_HEAVY,
  shield: INPUT_SHIELD,
};

document.querySelectorAll('#mp-touch-controls .tbtn').forEach((btn) => {
  const flag = TOUCH_FLAG_MAP[btn.dataset.flag];
  if (!flag) return;
  const setPressed = (isDown) => {
    btn.classList.toggle('pressed', isDown);
    keyboard.setVirtualFlag(flag, isDown);
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setPressed(true);
  });
  btn.addEventListener('pointerup', (e) => {
    e.preventDefault();
    setPressed(false);
  });
  btn.addEventListener('pointercancel', () => setPressed(false));
  btn.addEventListener('lostpointercapture', () => setPressed(false));
});

btnArenaFullscreen.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await screens.arena.requestFullscreen?.();
      await screen.orientation?.lock?.('landscape');
    } else {
      await document.exitFullscreen?.();
    }
  } catch {
    // Fullscreen/orientation lock not supported on all browsers (e.g. iOS Safari)
  }
});

// Runtime State
let activeScreen = 'loading';
let selectedOnlineMode = GAME_MODE.SMASH;
let selectedOfflineMode = GAME_MODE.SMASH;
let activeGameMode = GAME_MODE.SMASH;
let playType = 'idle'; // 'idle' | 'local' | 'online'
let debugMode = false;
let localState = createInitialState({ playerCount: 2, seed: 1337 });
let activeCharacterIds = [...DEFAULT_CHARACTER_IDS];
let rafId = null;

// Online state
let signaling = null;
let transport = null;
let rollback = null;
let localPlayerId = null;
let matchSeed = 1337;

function showScreen(name) {
  activeScreen = name;
  for (const [key, el] of Object.entries(screens)) {
    el.classList.toggle('hidden', key !== name);
  }
  if (name !== 'arena') {
    stopLoop();
    keyboard.clearVirtual();
  }
  if (name !== 'adventure') {
    adventureFrame.src = 'about:blank';
  }
}

function setStatus(el, text, isError = false) {
  el.textContent = text;
  el.classList.toggle('error', isError);
}

function cleanupOnline() {
  const oldTransport = transport;
  const oldSignaling = signaling;
  signaling = null;
  transport = null;
  currentRoom = null;
  disconnectReason = null;
  oldSignaling?.send({ type: 'leave_room' });
  oldTransport?.close();
  oldSignaling?.close();
  rollback = null;
  localPlayerId = null;
  setStatus(createStatus, '');
  setStatus(joinStatus, '');
}

// ============================================================================
// 1. Initial Asset Preloader
// ============================================================================
function preloadInitialAssets() {
  const total = PRELOAD_ASSET_URLS.length;
  let loaded = 0;

  const updateProgress = () => {
    const pct = Math.round((loaded / total) * 100);
    appLoadFill.style.width = `${pct}%`;
    appLoadStatus.textContent = `${pct}%`;
  };

  updateProgress();

  const tasks = PRELOAD_ASSET_URLS.map(
    (url) =>
      new Promise((resolve) => {
        const img = new Image();
        const done = () => {
          loaded += 1;
          updateProgress();
          resolve();
        };
        img.onload = done;
        img.onerror = done;
        img.src = url;
      })
  );

  Promise.all(tasks).then(() => {
    setTimeout(() => showScreen('menu'), 150);
  });
}

// ============================================================================
// 2. Navigation Handlers
// ============================================================================
btnMenuPlay.addEventListener('click', () => {
  cleanupOnline();
  showScreen('adventure');
  adventureFrame.src = '/adventure.html';
  adventureFrame.onload = () => {
    try {
      adventureFrame.contentWindow?.focus();
    } catch {
      // ignore
    }
  };
});

btnMenuMultiplayer.addEventListener('click', () => {
  cleanupOnline();
  showScreen('mpRoot');
});

btnMpRootBack.addEventListener('click', () => showScreen('menu'));
btnMpOnline.addEventListener('click', openDirectory);
btnMpOffline.addEventListener('click', () => {
  cleanupOnline();
  showScreen('mpOffline');
});

btnMpOnlineBack.addEventListener('click', () => { cleanupOnline(); showScreen('mpRoot'); });
btnOnlineCreateView.addEventListener('click', () => {
  cleanupOnline();
  showScreen('mpCreate');
});
btnOnlineJoinView.addEventListener('click', () => {
  cleanupOnline();
  inputRoomCode.value = '';
  showScreen('mpJoin');
  inputRoomCode.focus();
});

btnMpCreateBack.addEventListener('click', openDirectory);
btnMpJoinBack.addEventListener('click', openDirectory);
btnMpOfflineBack.addEventListener('click', () => showScreen('mpRoot'));

// Mode toggles
function setOnlineMode(modeVal) {
  selectedOnlineMode = modeVal;
  btnCreateModeSmash.classList.toggle('selected', modeVal === GAME_MODE.SMASH);
  btnCreateModeHorde.classList.toggle('selected', modeVal === GAME_MODE.HORDE);
}

function setOfflineMode(modeVal) {
  selectedOfflineMode = modeVal;
  btnOfflineModeSmash.classList.toggle('selected', modeVal === GAME_MODE.SMASH);
  btnOfflineModeHorde.classList.toggle('selected', modeVal === GAME_MODE.HORDE);
}

btnCreateModeSmash.addEventListener('click', () => setOnlineMode(GAME_MODE.SMASH));
btnCreateModeHorde.addEventListener('click', () => setOnlineMode(GAME_MODE.HORDE));
btnOfflineModeSmash.addEventListener('click', () => setOfflineMode(GAME_MODE.SMASH));
btnOfflineModeHorde.addEventListener('click', () => setOfflineMode(GAME_MODE.HORDE));

window.addEventListener('message', (event) => {
  if (event.source !== adventureFrame.contentWindow || event.origin !== location.origin || !event.data) return;
  if (event.data.type === 'smashibbc:exit-adventure') {
    const wasOnline = playType === 'online';
    playType = 'idle';
    if (wasOnline) openDirectory();
    else { cleanupOnline(); showScreen('menu'); }
  } else if (event.data.type === 'adv:net' && transport?.isOpen()) {
    transport.sendRaw(encodeAdvJsonPacket(event.data.payload));
  }
});

function launchAdventureEngine({ mode, charId, partnerId, online = false, role = 'host' }) {
  const qs = new URLSearchParams({
    mode,
    char: charId || 'samy',
    partner: partnerId || 'henry',
    online: online ? '1' : '0',
    role,
  });
  showScreen('adventure');
  adventureFrame.src = `/adventure.html?${qs.toString()}`;
  adventureFrame.onload = () => {
    if (online && disconnectReason) notifyPeerLeft();
    try {
      adventureFrame.contentWindow?.focus();
    } catch {
      // ignore
    }
  };
}

// ============================================================================
// 3. Offline Match (PC) — Uses exact HD adventure.html engine
// ============================================================================
btnStartLocal.addEventListener('click', () => {
  cleanupOnline();
  playType = 'local';
  activeGameMode = selectedOfflineMode;
  if (activeGameMode === GAME_MODE.SMASH) {
    activeCharacterIds = [selectLocalP1.value, selectLocalP2.value];
    localState = createInitialState({ gameMode: activeGameMode });
    openSmashArena();
    return;
  }
  launchAdventureEngine({
    mode: activeGameMode,
    charId: selectLocalP1.value || 'samy',
    partnerId: selectLocalP2.value || 'henry',
    online: false,
    role: 'host',
  });
});

// ============================================================================
// 4. Online Match (WebRTC + Rollback)
// ============================================================================
function renderDirectory(rooms) {
  const available = rooms.filter(room => room.playerCount < room.maxPlayers);
  publicRooms.replaceChildren();
  for (const room of available) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'public-room';
    button.dataset.roomCode = room.roomCode;
    const mode = room.gameMode === GAME_MODE.HORDE ? 'Horda' : 'Smash';
    button.textContent = `${mode} · ${room.roomCode} · ${room.playerCount}/${room.maxPlayers} jugadores · Unirse`;
    publicRooms.append(button);
  }
  setStatus(directoryStatus, available.length ? '' : 'Aún no hay salas abiertas. Puedes crear la primera.');
}

function openDirectory() {
  showScreen('mpOnline');
  publicRooms.replaceChildren();
  startOnlineSession('browse');
}

function renderLobby(room) {
  currentRoom = room;
  showScreen('mpLobby');
  const isHost = room.hostId === localPlayerId;
  lobbyTitle.textContent = `${room.gameMode === GAME_MODE.HORDE ? 'Horda' : 'Smash'} · Sala ${room.roomCode}`;
  lobbyMembers.replaceChildren();
  for (const member of room.players) {
    const item = document.createElement('li');
    const character = CHARACTER_ROSTER.find(ch => ch.id === member.characterId);
    const labels = [character?.name ?? 'Jugador'];
    if (member.playerId === localPlayerId) labels.push('tú');
    if (member.playerId === room.hostId) labels.push('anfitrión');
    item.textContent = labels.join(' · ');
    lobbyMembers.append(item);
  }
  lobbyStart.hidden = !isHost;
  lobbyStart.disabled = room.players.length < 2;
  setStatus(lobbyStatus, room.players.length < 2 ? 'Esperando al segundo jugador…' :
    isHost ? 'Ambos jugadores están listos.' : 'Esperando a que el anfitrión inicie la partida…');
}

function notifyPeerLeft() {
  adventureFrame.contentWindow?.postMessage({ type: 'adv:peer-left', reason: disconnectReason }, location.origin);
}

function startOnlineSession(action, roomCode = '') {
  cleanupOnline();
  const statusEl = action === 'create' ? createStatus : activeScreen === 'mpJoin' ? joinStatus : directoryStatus;
  const url = inputServerUrl.value.trim();
  if (!url || (action === 'join' && !roomCode)) {
    setStatus(statusEl, !url ? 'Configura la URL del servidor.' : 'Escribe el código de la sala.', true);
    return;
  }

  setStatus(statusEl, 'Conectando…');
  const session = new SignalingClient(url);
  signaling = session;
  const on = (type, handler) => session.on(type, msg => {
    if (signaling === session) handler(msg);
  });
  const status = () => activeScreen === 'mpLobby' ? lobbyStatus : statusEl;
  on('error', msg => {
    if (activeScreen === 'mpLobby' && currentRoom?.players) renderLobby(currentRoom);
    setStatus(status(), msg.message || 'Error de conexión.', true);
  });
  on('rooms_list', msg => renderDirectory(msg.rooms));
  const joined = msg => {
    localPlayerId = msg.playerId;
    matchSeed = msg.seed;
    activeGameMode = msg.gameMode || selectedOnlineMode;
    currentRoom = { roomCode: msg.roomCode };
    if (!msg.public) setStatus(status(), 'Esperando al otro jugador…');
  };
  on('room_created', joined);
  on('room_joined', joined);
  on('room_state', renderLobby);
  function connectionEnded(reason = 'connection_lost') {
    if (activeScreen === 'arena' && playType === 'online') {
      stopLoop();
      cleanupOnline();
      document.getElementById('arena-notice').textContent = reason === 'left' ? 'Tu rival salió del duelo.' : 'Se perdió la conexión entre jugadores.';
      btnRematch.disabled = true;
      return;
    }
    if (activeScreen === 'adventure' && playType === 'online') {
      cleanupOnline();
      disconnectReason = reason;
      notifyPeerLeft();
      return;
    }
    if (activeScreen === 'mpLobby' || currentRoom) {
      openDirectory();
      return;
    }
    cleanupOnline();
    publicRooms.replaceChildren();
    setStatus(statusEl, 'Sin conexión con el servidor. Vuelve a intentar.', true);
  }
  function signalingLost() {
    if (transport) transport.loseRelay();
    else connectionEnded();
  }
  on('close', signalingLost);
  on('room_closed', msg => {
    if (msg.reason === 'connection_lost') signalingLost();
    else connectionEnded('left');
  });
  on('peer_left', () => {
    if (transport) connectionEnded('left');
  });

  on('room_ready', (msg) => {
    matchSeed = msg.seed;
    activeGameMode = msg.gameMode || GAME_MODE.SMASH;
    if (Array.isArray(msg.characters) && msg.characters.length > 0) {
      activeCharacterIds = msg.characters;
    }

    const remotePlayerId = localPlayerId === 0 ? 1 : 0;
    const isInitiator = localPlayerId === (msg.hostId ?? 0);
    const inputDelay = Number(selectInputDelay.value) || 2;

    lobbyStart.disabled = true;
    setStatus(status(), 'Conectando a los jugadores…');

    rollback = new RollbackManager({
      playerCount: msg.playerCount || 2,
      localPlayerId,
      inputDelay,
      seed: matchSeed,
      gameMode: activeGameMode,
      onSendPacket: (buf) => transport?.sendRaw(buf),
    });

    transport = new WebRTCTransport({
      signaling,
      localPlayerId,
      remotePlayerId,
      isInitiator,
      onOpen: () => {
        if (session !== signaling) return;
        playType = 'online';
        if (activeGameMode === GAME_MODE.SMASH) {
          openSmashArena();
          return;
        }
        const myChar = activeCharacterIds[localPlayerId] || selectOnlineChar.value || 'samy';
        const peerChar = activeCharacterIds[remotePlayerId] || 'henry';
        launchAdventureEngine({
          mode: activeGameMode,
          charId: myChar,
          partnerId: peerChar,
          online: true,
          role: isInitiator ? 'host' : 'guest',
        });
      },
      onPacket: (packet) => {
        if (packet.type === PACKET_ADV_JSON && packet.payload) {
          try {
            adventureFrame.contentWindow?.postMessage(
              { type: 'adv:remote', payload: packet.payload },
              '*'
            );
          } catch {
            // ignore
          }
          return;
        }
        if (packet.type === PACKET_REMATCH) {
          rollback?.reset(packet.seed);
          return;
        }
        rollback?.handlePacket(packet);
      },
      onPingUpdate: (pingMs) => {
        rollback?.setPing(pingMs);
      },
      onClose: () => { if (session === signaling) connectionEnded(); },
    });

    if (isInitiator) {
      transport.start().catch((err) => {
        setStatus(statusEl, `Error WebRTC: ${err.message}`, true);
      });
    }
  });

  session.connect().then(() => {
    if (signaling !== session) return;
    const character = selectOnlineChar.value || 'samy';
    if (action === 'create') session.createRoom(2, character, selectedOnlineMode, true);
    else if (action === 'join') session.joinRoom(roomCode, character);
    else session.send({ type: 'list_rooms' });
  }).catch(() => {
    if (signaling === session) setStatus(status(), 'No se pudo conectar al servidor.', true);
  });
}

publicRooms.addEventListener('click', e => {
  const room = e.target.closest('[data-room-code]');
  if (!room) return;
  publicRooms.replaceChildren();
  startOnlineSession('join', room.dataset.roomCode);
});
document.getElementById('btn-refresh-rooms').addEventListener('click', openDirectory);
document.getElementById('btn-lobby-leave').addEventListener('click', openDirectory);
lobbyStart.addEventListener('click', () => {
  if (currentRoom?.hostId !== localPlayerId || currentRoom.players.length < 2) return;
  lobbyStart.disabled = true;
  signaling?.send({ type: 'start_game' });
});
btnCreateRoom.addEventListener('click', () => startOnlineSession('create'));
btnJoinRoom.addEventListener('click', () => startOnlineSession('join', inputRoomCode.value.trim()));
inputServerUrl.addEventListener('change', () => { if (activeScreen === 'mpOnline') openDirectory(); });

function openSmashArena() {
  document.getElementById('arena-notice').textContent = '';
  btnRematch.disabled = false;
  showScreen('arena');
  startLoop();
}

// Arena controls
btnArenaExit.addEventListener('click', () => {
  if (playType === 'online') {
    playType = 'idle';
    openDirectory();
    return;
  }
  cleanupOnline();
  playType = 'idle';
  showScreen('mpRoot');
});

function triggerRematch() {
  if (playType === 'local') {
    localState = createInitialState({
      playerCount: 2,
      seed: (localState.rngState + 1) >>> 0,
      gameMode: activeGameMode,
    });
  } else if (playType === 'online' && rollback && transport?.isOpen()) {
    const nextSeed = ((matchSeed + 101) >>> 0) || 1337;
    matchSeed = nextSeed;
    transport.sendRaw(encodeRematchPacket(nextSeed));
    rollback.reset(nextSeed);
  }
}

function toggleDebug() {
  debugMode = !debugMode;
  btnDebug.classList.toggle('active-toggle', debugMode);
}

btnDebug.addEventListener('click', toggleDebug);
btnRematch.addEventListener('click', triggerRematch);

window.addEventListener('keydown', (e) => {
  if (activeScreen !== 'arena') return;
  if (e.code === 'F3') {
    e.preventDefault();
    toggleDebug();
  } else if (
    e.code === 'KeyR' &&
    (!e.target || (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA'))
  ) {
    triggerRematch();
  }
});

// ============================================================================
// Fixed-Timestep 60 Hz Loop
// ============================================================================
let lastTimeMs = performance.now();
let accumulatorMs = 0;

function startLoop() {
  if (rafId !== null) return;
  lastTimeMs = performance.now();
  accumulatorMs = 0;
  rafId = requestAnimationFrame(gameLoop);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function gameLoop(nowMs) {
  if (activeScreen !== 'arena') {
    rafId = null;
    return;
  }

  const rawDeltaMs = Math.min(100, Math.max(0, nowMs - lastTimeMs));
  lastTimeMs = nowMs;

  if (playType === 'local') {
    accumulatorMs += rawDeltaMs;
    while (accumulatorMs >= FIXED_DT_MS) {
      const inputs = keyboard.sampleLocalTwoPlayer();
      stepInPlace(localState, inputs, DEFAULT_STAGE);
      accumulatorMs -= FIXED_DT_MS;
    }

    renderer.render(localState, {
      debug: debugMode,
      characterIds: activeCharacterIds,
      metrics: {
        mode: activeGameMode === GAME_MODE.HORDE ? 'OFFLINE HORDA' : 'OFFLINE SMASH',
        pingMs: 0,
        inputDelay: 0,
        rollbackCount: 0,
        lastRollbackFrames: 0,
        maxRollbackFrames: 0,
        frameAdvantage: 0,
      },
    });
  } else if (playType === 'online' && rollback) {
    const targetStepMs = Math.max(12, FIXED_DT_MS + rollback.getFrameTimeAdjustmentMs());
    accumulatorMs += rawDeltaMs;

    let steps = 0;
    while (accumulatorMs >= targetStepMs && steps < 4) {
      const localMask = keyboard.sampleOnlineSinglePlayer();
      rollback.advanceFrame(localMask);
      accumulatorMs -= targetStepMs;
      steps += 1;
    }

    renderer.render(rollback.state, {
      debug: debugMode,
      metrics: rollback.metrics,
      localPlayerId,
      characterIds: activeCharacterIds,
    });
  }

  rafId = requestAnimationFrame(gameLoop);
}

// Start preloader
preloadInitialAssets();
