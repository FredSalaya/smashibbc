import { INPUT_NONE } from '../engine/inputs.js';
import { DEFAULT_STAGE } from '../engine/stage.js';
import { checksumState, cloneState, createInitialState } from '../engine/state.js';
import { stepInPlace } from '../engine/simulation.js';
import { InputBuffer } from './inputBuffer.js';
import {
  encodeChecksumPacket,
  encodeInputPacket,
  PACKET_CHECKSUM,
  PACKET_INPUT,
} from './protocol.js';

export const SNAPSHOT_BUFFER_SIZE = 32;
export const MAX_ROLLBACK_FRAMES = 24;
export const REDUNDANT_INPUT_WINDOW = 8;

/**
 * GGPO-style Rollback Netcode manager:
 * - Configurable local input delay (1-3 frames)
 * - Circular GameState snapshot buffer (32 frames)
 * - Prediction by repeating last confirmed remote input
 * - Reconciliation (restore snapshot + re-simulate silently up to currentFrame)
 * - Clock synchronization via smoothed frame advantage
 * - Periodic state checksum verification for desync detection
 */
export class RollbackManager {
  constructor({
    playerCount = 2,
    localPlayerId = 0,
    inputDelay = 2,
    seed = 1337,
    stocks = 3,
    gameMode = 'smash',
    stage = DEFAULT_STAGE,
    onSendPacket = null,
  } = {}) {
    this.playerCount = playerCount;
    this.localPlayerId = localPlayerId;
    this.inputDelay = Math.max(0, Math.min(6, inputDelay));
    this.seed = seed >>> 0;
    this.stocks = stocks;
    this.gameMode = gameMode;
    this.stage = stage;
    this.onSendPacket = onSendPacket;

    this.reset(this.seed);
  }

  reset(seed = this.seed) {
    this.seed = seed >>> 0;
    this.state = createInitialState({
      playerCount: this.playerCount,
      stocks: this.stocks,
      seed: this.seed,
      stage: this.stage,
      gameMode: this.gameMode,
    });

    this.currentFrame = 0;
    this.inputBuffer = new InputBuffer(this.playerCount);

    // Pre-confirm neutral inputs for frames 0 .. inputDelay - 1 for local player
    for (let f = 0; f < this.inputDelay; f++) {
      this.inputBuffer.setConfirmedInput(this.localPlayerId, f, INPUT_NONE);
    }

    // Circular snapshot ring buffer: snapshot at index (frame % size) holds state BEFORE applying `frame`
    this.snapshots = new Array(SNAPSHOT_BUFFER_SIZE).fill(null);
    this.snapshotFrames = new Int32Array(SNAPSHOT_BUFFER_SIZE).fill(-1);

    // Saved checksums for confirmed frames (desync detection)
    this.checksumHistory = new Map();
    this.lastChecksumSentFrame = -1;

    // Pending rollback tracking
    this.earliestMispredictedFrame = null;

    // Clock synchronization (frame advantage)
    this.remoteReportedAdvantage = 0;
    this.smoothedAdvantage = 0;

    // Telemetry metrics for Debug HUD
    this.metrics = {
      mode: 'ONLINE (ROLLBACK)',
      pingMs: 0,
      inputDelay: this.inputDelay,
      rollbackCount: 0,
      lastRollbackFrames: 0,
      maxRollbackFrames: 0,
      frameAdvantage: 0,
      confirmedFrame: -1,
      desyncDetected: false,
      desyncFrame: null,
    };
  }

  setInputDelay(delayFrames) {
    this.inputDelay = Math.max(0, Math.min(6, Math.round(delayFrames)));
    this.metrics.inputDelay = this.inputDelay;
  }

  setPing(pingMs) {
    this.metrics.pingMs = pingMs;
  }

  _saveSnapshot(frame, state) {
    const slot = frame % SNAPSHOT_BUFFER_SIZE;
    this.snapshots[slot] = cloneState(state);
    this.snapshotFrames[slot] = frame;
  }

  _getSnapshot(frame) {
    if (frame < 0) return null;
    const slot = frame % SNAPSHOT_BUFFER_SIZE;
    if (this.snapshotFrames[slot] === frame && this.snapshots[slot]) {
      return this.snapshots[slot];
    }
    return null;
  }

  /**
   * Returns true if local simulation is too far ahead of remote confirmed frames
   * and should briefly pause advancing to stay within the snapshot rollback window.
   */
  shouldWaitForRemote() {
    let minRemoteHighest = Infinity;
    for (let i = 0; i < this.playerCount; i++) {
      if (i === this.localPlayerId) continue;
      minRemoteHighest = Math.min(minRemoteHighest, this.inputBuffer.players[i].highestReceivedFrame);
    }
    if (minRemoteHighest === Infinity) return false;
    // Allow initial startup frames before first packet arrives
    if (this.currentFrame <= this.inputDelay + 4) return false;
    return this.currentFrame - minRemoteHighest >= MAX_ROLLBACK_FRAMES - 2;
  }

  /**
   * Returns a small ms adjustment for the fixed 60Hz accumulator to keep peers in sync.
   * Positive value slightly slows down the client that is ahead in frames.
   */
  getFrameTimeAdjustmentMs() {
    const adv = this.smoothedAdvantage;
    this.metrics.frameAdvantage = adv;
    if (adv > 3.5) return 3.0;
    if (adv > 1.2) return 1.5;
    if (adv < -3.5) return -1.5;
    return 0;
  }

  /**
   * Handles incoming decoded binary packets from WebRTCTransport.
   */
  handlePacket(packet) {
    if (!packet) return;

    if (packet.type === PACKET_INPUT) {
      this._handleInputPacket(packet);
    } else if (packet.type === PACKET_CHECKSUM) {
      this._handleChecksumPacket(packet);
    }
  }

  _handleInputPacket(packet) {
    const { senderId, startFrame, inputs, frameAdvantage } = packet;
    if (senderId === this.localPlayerId || senderId >= this.playerCount) return;

    this.remoteReportedAdvantage = frameAdvantage;

    for (let i = 0; i < inputs.length; i++) {
      const f = startFrame + i;
      const mispredicted = this.inputBuffer.setConfirmedInput(senderId, f, inputs[i]);
      if (mispredicted && f < this.currentFrame) {
        if (this.earliestMispredictedFrame === null || f < this.earliestMispredictedFrame) {
          this.earliestMispredictedFrame = f;
        }
      }
    }

    // Update frame advantage estimate: positive means local is ahead of remote
    const remoteLatest = startFrame + inputs.length - 1;
    const localAdv = this.currentFrame - remoteLatest;
    const netAdv = (localAdv - this.remoteReportedAdvantage) * 0.5;
    this.smoothedAdvantage = this.smoothedAdvantage * 0.8 + netAdv * 0.2;
    this.metrics.frameAdvantage = this.smoothedAdvantage;
    this.metrics.confirmedFrame = this.inputBuffer.getMinConfirmedFrame();
  }

  _handleChecksumPacket({ frame, checksum }) {
    const localChecksum = this.checksumHistory.get(frame);
    if (localChecksum !== undefined && localChecksum !== checksum) {
      this.metrics.desyncDetected = true;
      this.metrics.desyncFrame = frame;
    }
  }

  /**
   * If any past frame was mispredicted, restores its snapshot and re-simulates
   * silently up to `this.currentFrame`.
   */
  reconcile() {
    if (this.earliestMispredictedFrame === null) return 0;

    const targetStart = this.earliestMispredictedFrame;
    this.earliestMispredictedFrame = null;

    if (targetStart >= this.currentFrame) return 0;

    const snapshot = this._getSnapshot(targetStart);
    if (!snapshot) {
      // Misprediction fell outside snapshot window
      return 0;
    }

    const rollbackFrames = this.currentFrame - targetStart;
    this.state = cloneState(snapshot);

    const frameInputs = new Array(this.playerCount);
    for (let f = targetStart; f < this.currentFrame; f++) {
      this._saveSnapshot(f, this.state);
      for (let p = 0; p < this.playerCount; p++) {
        frameInputs[p] = this.inputBuffer.resolveInputForSimulation(p, f);
      }
      stepInPlace(this.state, frameInputs, this.stage);
    }

    this.metrics.rollbackCount += 1;
    this.metrics.lastRollbackFrames = rollbackFrames;
    this.metrics.maxRollbackFrames = Math.max(this.metrics.maxRollbackFrames, rollbackFrames);
    return rollbackFrames;
  }

  /**
   * Advances the simulation by 1 logical frame (60Hz):
   * 1. Schedules local input at (currentFrame + inputDelay) and sends redundant packet
   * 2. Reconciles any mispredicted past frames
   * 3. Saves snapshot of currentFrame
   * 4. Steps simulation forward 1 frame
   * 5. Periodically checks & transmits confirmed state checksum
   */
  advanceFrame(localButtonMask) {
    const inputTargetFrame = this.currentFrame + this.inputDelay;
    this.inputBuffer.setConfirmedInput(this.localPlayerId, inputTargetFrame, localButtonMask);

    // Transmit redundant window of local inputs
    if (this.onSendPacket) {
      const { startFrame, inputs } = this.inputBuffer.getRecentWindow(
        this.localPlayerId,
        inputTargetFrame,
        REDUNDANT_INPUT_WINDOW
      );
      const ackFrame = this.inputBuffer.getMinConfirmedFrame();
      const pkt = encodeInputPacket({
        senderId: this.localPlayerId,
        ackFrame,
        frameAdvantage: this.smoothedAdvantage,
        startFrame,
        inputs,
      });
      this.onSendPacket(pkt);
    }

    // Reconcile before stepping currentFrame
    this.reconcile();

    // Wait if we are far ahead of remote to avoid overflowing snapshot buffer
    if (this.shouldWaitForRemote()) {
      return this.state;
    }

    // Save snapshot BEFORE applying currentFrame's inputs
    this._saveSnapshot(this.currentFrame, this.state);

    const frameInputs = new Array(this.playerCount);
    for (let p = 0; p < this.playerCount; p++) {
      frameInputs[p] = this.inputBuffer.resolveInputForSimulation(p, this.currentFrame);
    }

    stepInPlace(this.state, frameInputs, this.stage);
    this.currentFrame += 1;

    // Record & send checksum on confirmed frames every 30 frames (0.5s)
    const minConfirmed = this.inputBuffer.getMinConfirmedFrame();
    this.metrics.confirmedFrame = minConfirmed;
    if (minConfirmed >= 0 && minConfirmed - this.lastChecksumSentFrame >= 30) {
      const snap = this._getSnapshot(minConfirmed);
      if (snap) {
        const chk = checksumState(snap);
        this.checksumHistory.set(minConfirmed, chk);
        // Prune old checksums
        if (this.checksumHistory.size > 32) {
          const oldestKey = this.checksumHistory.keys().next().value;
          this.checksumHistory.delete(oldestKey);
        }
        this.lastChecksumSentFrame = minConfirmed;
        if (this.onSendPacket) {
          this.onSendPacket(encodeChecksumPacket(minConfirmed, chk));
        }
      }
    }

    return this.state;
  }
}
