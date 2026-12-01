import { INPUT_NONE } from '../engine/inputs.js';

const BUFFER_SIZE = 128;

/**
 * Circular per-player input buffer tracking confirmed inputs vs. predicted inputs used during simulation.
 * Supports arbitrary N players (1v1, 2v2, 4P).
 */
export class InputBuffer {
  constructor(playerCount) {
    this.playerCount = playerCount;
    this.players = [];

    for (let i = 0; i < playerCount; i++) {
      this.players.push({
        frames: new Int32Array(BUFFER_SIZE).fill(-1),
        confirmed: new Uint8Array(BUFFER_SIZE),
        confirmedInput: new Uint8Array(BUFFER_SIZE),
        usedFrame: new Int32Array(BUFFER_SIZE).fill(-1),
        usedInput: new Uint8Array(BUFFER_SIZE),
        lastConfirmedFrame: -1,
        highestReceivedFrame: -1,
        lastConfirmedInput: INPUT_NONE,
      });
    }
  }

  _slot(frame) {
    return ((frame % BUFFER_SIZE) + BUFFER_SIZE) % BUFFER_SIZE;
  }

  /**
   * Stores an authoritative (local or received remote) input for (playerId, frame).
   * Returns true if this frame was previously simulated with a DIFFERENT predicted input.
   */
  setConfirmedInput(playerId, frame, inputMask) {
    const p = this.players[playerId];
    if (!p || frame < 0) return false;

    const slot = this._slot(frame);
    const mask = inputMask & 0xff;
    const alreadyConfirmed = p.frames[slot] === frame && p.confirmed[slot] === 1;

    p.frames[slot] = frame;
    p.confirmed[slot] = 1;
    p.confirmedInput[slot] = mask;

    if (frame > p.highestReceivedFrame) {
      p.highestReceivedFrame = frame;
    }

    // Advance contiguous lastConfirmedFrame
    while (true) {
      const nextF = p.lastConfirmedFrame + 1;
      const nextSlot = this._slot(nextF);
      if (p.frames[nextSlot] === nextF && p.confirmed[nextSlot] === 1) {
        p.lastConfirmedFrame = nextF;
        p.lastConfirmedInput = p.confirmedInput[nextSlot];
      } else {
        break;
      }
    }

    // Check if this frame was already simulated with a mispredicted input
    if (!alreadyConfirmed && p.usedFrame[slot] === frame && p.usedInput[slot] !== mask) {
      return true;
    }
    return false;
  }

  hasConfirmedInput(playerId, frame) {
    const p = this.players[playerId];
    if (!p || frame < 0) return false;
    const slot = this._slot(frame);
    return p.frames[slot] === frame && p.confirmed[slot] === 1;
  }

  getConfirmedInput(playerId, frame) {
    const p = this.players[playerId];
    const slot = this._slot(frame);
    return p.confirmedInput[slot];
  }

  /**
   * Resolves the input to use for (playerId, frame):
   * - Confirmed input if available
   * - Otherwise predicts by repeating the player's last confirmed input
   * Records the input actually used so future remote packets can detect mispredictions.
   */
  resolveInputForSimulation(playerId, frame) {
    const p = this.players[playerId];
    const slot = this._slot(frame);

    let mask;
    if (p.frames[slot] === frame && p.confirmed[slot] === 1) {
      mask = p.confirmedInput[slot];
    } else {
      // Predict by repeating the most recent confirmed input known before this frame
      mask = p.lastConfirmedInput;
    }

    p.usedFrame[slot] = frame;
    p.usedInput[slot] = mask;
    return mask;
  }

  /**
   * Returns a contiguous array of local confirmed inputs ending at `endFrame`
   * for redundant UDP-style transmission.
   */
  getRecentWindow(playerId, endFrame, maxCount = 8) {
    const startFrame = Math.max(0, endFrame - maxCount + 1);
    const inputs = [];
    for (let f = startFrame; f <= endFrame; f++) {
      if (this.hasConfirmedInput(playerId, f)) {
        inputs.push(this.getConfirmedInput(playerId, f));
      } else {
        inputs.push(INPUT_NONE);
      }
    }
    return { startFrame, inputs };
  }

  getMinConfirmedFrame() {
    let minF = Infinity;
    for (let i = 0; i < this.playerCount; i++) {
      minF = Math.min(minF, this.players[i].lastConfirmedFrame);
    }
    return minF === Infinity ? -1 : minF;
  }
}
