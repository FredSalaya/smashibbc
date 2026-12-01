import { FIXED_DT_MS } from './engine/constants.js';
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
import { encodeRematchPacket, PACKET_REMATCH } from './netcode/protocol.js';

// ============================================================================
// Top-level App Screens: Loading -> Clean Menu (Play / Multiplayer) -> Mode
// ============================================================================
const appLoading = document.getElementById('app-loading');
const appLoadFill = document.getElementById('app-load-fill');
const appLoadStatus = document.getElementById('app-load-status');
const mainMenu = document.getElementById('main-menu');
const btnMenuPlay = document.getElementById('btn-menu-play');
const btnMenuMultiplayer = document.getElementById('btn-menu-multiplayer');
const adventureShell = document.getElementById('adventure-shell');
const adventureFrame = document.getElementById('adventure-frame');
const multiplayerShell = document.getElementById('multiplayer-shell');
const btnBackHome = document.getElementById('btn-back-home');

// Multiplayer DOM Elements
const canvas = document.getElementById('game-canvas');
const lobbyOverlay = document.getElementById('lobby-overlay');
const btnStartLocal = document.getElementById('btn-start-local');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnDebug = document.getElementById('btn-debug');
const btnRematch = document.getElementById('btn-rematch');
const btnLobby = document.getElementById('btn-lobby');
const inputServerUrl = document.getElementById('input-server-url');
const inputRoomCode = document.getElementById('input-room-code');
const selectInputDelay = document.getElementById('select-input-delay');
const selectLocalP1 = document.getElementById('select-local-p1');
const selectLocalP2 = document.getElementById('select-local-p2');
const selectOnlineChar = document.getElementById('select-online-char');
const roomCodeDisplay = document.getElementById('room-code-display');
const roomCodeValue = document.getElementById('room-code-value');
const lobbyStatus = document.getElementById('lobby-status');

// Populate character selectors dynamically from CHARACTER_ROSTER
function populateCharacterSelect(selectEl, defaultId) {
  selectEl.innerHTML = '';
  for (const char of CHARACTER_ROSTER) {
    const opt = document.createElement('option');
    opt.value = char.id;
    opt.textContent = `${char.name} (${char.specialty})`;
    if (char.id === defaultId) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

populateCharacterSelect(selectLocalP1, 'samy');
populateCharacterSelect(selectLocalP2, 'henry');
populateCharacterSelect(selectOnlineChar, 'samy');

// Smart default signaling URL:
// - Uses VITE_SIGNALING_URL when configured in Dokploy
// - On localhost defaults to ws://localhost:8080
// - On HTTPS domains defaults to wss://<hostname> (no :8080)
const isHttps = window.location.protocol === 'https:';
const isLocalhost =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
const defaultServerUrl =
  import.meta.env.VITE_SIGNALING_URL ||
  (isLocalhost ? 'ws://localhost:8080' : `${isHttps ? 'wss:' : 'ws:'}//${window.location.hostname}`);
inputServerUrl.value = defaultServerUrl;

// Core Multiplayer subsystems
const renderer = new PixelRenderer(canvas, DEFAULT_STAGE);
const keyboard = new KeyboardInput();

// App & Multiplayer state
let activeScreen = 'loading'; // 'loading' | 'menu' | 'adventure' | 'multiplayer'
let mode = 'idle'; // 'idle' | 'local' | 'online'
let debugMode = false;
let localState = createInitialState({ playerCount: 2, seed: 1337 });
let activeCharacterIds = [...DEFAULT_CHARACTER_IDS];
let rafId = null;

// Online session state
let signaling = null;
let transport = null;
let rollback = null;
let localPlayerId = null;
let matchSeed = 1337;

// ============================================================================
// 1. Initial Asset Preloader (caches all 12 sprite sheets cleanly)
// ============================================================================
function preloadInitialAssets() {
  const total = PRELOAD_ASSET_URLS.length;
  let loaded = 0;

  const updateProgress = () => {
    const pct = Math.round((loaded / total) * 100);
    appLoadFill.style.width = `${pct}%`;
    appLoadStatus.textContent = `Cargando recursos (${loaded}/${total}) — ${pct}%`;
  };

  updateProgress();

  const promises = PRELOAD_ASSET_URLS.map(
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

  Promise.all(promises).then(() => {
    appLoadStatus.textContent = '¡Listo!';
    setTimeout(() => {
      showMainMenu();
    }, 180);
  });
}

// ============================================================================
// 2. Screen Navigation
// ============================================================================
function showMainMenu() {
  cleanupOnline();
  stopMultiplayerLoop();
  mode = 'idle';
  activeScreen = 'menu';

  // Unmount adventure iframe to stop audio/timers when returning to menu
  adventureFrame.src = 'about:blank';

  appLoading.classList.add('hidden');
  adventureShell.classList.add('hidden');
  multiplayerShell.classList.add('hidden');
  mainMenu.classList.remove('hidden');
}

function openAdventureMode() {
  cleanupOnline();
  stopMultiplayerLoop();
  activeScreen = 'adventure';

  mainMenu.classList.add('hidden');
  multiplayerShell.classList.add('hidden');
  adventureShell.classList.remove('hidden');

  adventureFrame.src = '/adventure.html';
  adventureFrame.onload = () => {
    try {
      adventureFrame.contentWindow?.focus();
    } catch {
      // ignore
    }
  };
}

function openMultiplayerMode() {
  activeScreen = 'multiplayer';
  adventureFrame.src = 'about:blank';

  mainMenu.classList.add('hidden');
  adventureShell.classList.add('hidden');
  multiplayerShell.classList.remove('hidden');

  showLobby();
  startMultiplayerLoop();
}

btnMenuPlay.addEventListener('click', openAdventureMode);
btnMenuMultiplayer.addEventListener('click', openMultiplayerMode);
btnBackHome.addEventListener('click', showMainMenu);

window.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'smashibbc:exit-adventure') {
    showMainMenu();
  }
});

// ============================================================================
// 3. Multiplayer (Smash Local 1v1 + Online WebRTC Rollback)
// ============================================================================
function setStatus(text, isError = false) {
  lobbyStatus.textContent = text;
  lobbyStatus.classList.toggle('error', isError);
}

function cleanupOnline() {
  if (transport) {
    transport.close();
    transport = null;
  }
  if (signaling) {
    signaling.close();
    signaling = null;
  }
  rollback = null;
  localPlayerId = null;
  roomCodeDisplay.style.display = 'none';
}

function showLobby() {
  cleanupOnline();
  mode = 'idle';
  btnRematch.disabled = true;
  lobbyOverlay.classList.remove('hidden');
  setStatus('Ready to play.');
}

function startLocalMatch() {
  cleanupOnline();
  mode = 'local';
  localPlayerId = null;
  activeCharacterIds = [selectLocalP1.value || 'samy', selectLocalP2.value || 'henry'];
  localState = createInitialState({ playerCount: 2, seed: 1337 });
  lobbyOverlay.classList.add('hidden');
  btnRematch.disabled = false;
}

function startOnlineSession(action) {
  cleanupOnline();

  const url = inputServerUrl.value.trim();
  if (!url) {
    setStatus('Please enter a valid signaling server URL.', true);
    return;
  }

  const roomCodeToJoin = inputRoomCode.value.trim().toUpperCase();
  if (action === 'join' && !roomCodeToJoin) {
    setStatus('Enter a room code to join.', true);
    return;
  }

  setStatus(`Connecting to ${url}...`);
  signaling = new SignalingClient(url);

  signaling.on('error', (msg) => {
    setStatus(msg.message || 'Signaling error', true);
  });

  signaling.on('room_created', (msg) => {
    localPlayerId = msg.playerId;
    matchSeed = msg.seed;
    roomCodeValue.textContent = msg.roomCode;
    roomCodeDisplay.style.display = 'block';
    setStatus(`Room ${msg.roomCode} created! Share the code and wait for P2...`);
  });

  signaling.on('room_joined', (msg) => {
    localPlayerId = msg.playerId;
    matchSeed = msg.seed;
    roomCodeValue.textContent = msg.roomCode;
    roomCodeDisplay.style.display = 'block';
    setStatus(`Joined room ${msg.roomCode} as P${localPlayerId + 1}. Negotiating WebRTC...`);
  });

  signaling.on('room_ready', (msg) => {
    matchSeed = msg.seed;
    if (Array.isArray(msg.characters) && msg.characters.length > 0) {
      activeCharacterIds = msg.characters;
    }
    const remotePlayerId = localPlayerId === 0 ? 1 : 0;
    const isInitiator = localPlayerId === 0;
    const inputDelay = Number(selectInputDelay.value) || 2;

    setStatus('Opponent found! Establishing P2P WebRTC DataChannel...');

    rollback = new RollbackManager({
      playerCount: msg.playerCount || 2,
      localPlayerId,
      inputDelay,
      seed: matchSeed,
      onSendPacket: (buf) => transport?.sendRaw(buf),
    });

    transport = new WebRTCTransport({
      signaling,
      localPlayerId,
      remotePlayerId,
      isInitiator,
      onOpen: () => {
        mode = 'online';
        lobbyOverlay.classList.add('hidden');
        btnRematch.disabled = false;
        setStatus('Connected P2P!');
      },
      onPacket: (packet) => {
        if (packet.type === PACKET_REMATCH) {
          rollback?.reset(packet.seed);
          return;
        }
        rollback?.handlePacket(packet);
      },
      onPingUpdate: (pingMs) => {
        rollback?.setPing(pingMs);
      },
      onClose: () => {
        if (mode === 'online') {
          showLobby();
          setStatus('Opponent disconnected.', true);
        }
      },
    });

    if (isInitiator) {
      transport.start().catch((err) => {
        setStatus(`WebRTC offer failed: ${err.message}`, true);
      });
    }
  });

  signaling.on('peer_left', () => {
    if (mode === 'online') {
      showLobby();
      setStatus('Peer left the room.', true);
    } else {
      setStatus('Waiting for opponent...');
    }
  });

  signaling
    .connect()
    .then(() => {
      const selectedChar = selectOnlineChar.value || 'samy';
      if (action === 'create') {
        signaling.createRoom(2, selectedChar);
      } else {
        signaling.joinRoom(roomCodeToJoin, selectedChar);
      }
    })
    .catch((err) => {
      setStatus(err.message, true);
    });
}

function triggerRematch() {
  if (mode === 'local') {
    localState = createInitialState({ playerCount: 2, seed: (localState.rngState + 1) >>> 0 });
  } else if (mode === 'online' && rollback && transport?.isOpen()) {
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

// UI Event listeners
btnStartLocal.addEventListener('click', startLocalMatch);
btnCreateRoom.addEventListener('click', () => startOnlineSession('create'));
btnJoinRoom.addEventListener('click', () => startOnlineSession('join'));
btnDebug.addEventListener('click', toggleDebug);
btnRematch.addEventListener('click', triggerRematch);
btnLobby.addEventListener('click', showLobby);

selectInputDelay.addEventListener('change', () => {
  if (rollback) {
    rollback.setInputDelay(Number(selectInputDelay.value) || 2);
  }
});

window.addEventListener('keydown', (e) => {
  if (activeScreen !== 'multiplayer') return;
  if (e.code === 'F3') {
    e.preventDefault();
    toggleDebug();
  } else if (
    e.code === 'KeyR' &&
    mode !== 'idle' &&
    (!e.target || (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA'))
  ) {
    triggerRematch();
  }
});

// ============================================================================
// Fixed-Timestep 60 Hz Loop (only runs while in Multiplayer screen)
// ============================================================================
let lastTimeMs = performance.now();
let accumulatorMs = 0;

function startMultiplayerLoop() {
  if (rafId !== null) return;
  lastTimeMs = performance.now();
  accumulatorMs = 0;
  rafId = requestAnimationFrame(gameLoop);
}

function stopMultiplayerLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function gameLoop(nowMs) {
  if (activeScreen !== 'multiplayer') {
    rafId = null;
    return;
  }

  const rawDeltaMs = Math.min(100, Math.max(0, nowMs - lastTimeMs));
  lastTimeMs = nowMs;

  if (mode === 'local') {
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
        mode: 'LOCAL 1v1',
        pingMs: 0,
        inputDelay: 0,
        rollbackCount: 0,
        lastRollbackFrames: 0,
        maxRollbackFrames: 0,
        frameAdvantage: 0,
      },
    });
  } else if (mode === 'online' && rollback) {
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
  } else {
    renderer.render(localState, { debug: debugMode, characterIds: activeCharacterIds });
  }

  rafId = requestAnimationFrame(gameLoop);
}

// Kick off initial asset preloading
preloadInitialAssets();
