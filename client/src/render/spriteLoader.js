import { CHARACTER_ROSTER } from '../characters/roster.js';

/**
 * Preloads and caches character sprite sheets (move, attacks, hurt).
 * Safe to query every frame at 60Hz; returns null if an image is still loading or failed.
 */
export class SpriteCache {
  constructor() {
    this.cache = new Map(); // characterId -> { move, attacks, hurt }
  }

  preloadAll(roster = CHARACTER_ROSTER) {
    for (const char of roster) {
      this.loadCharacter(char);
    }
    // Also preload Chakal NPC sheets & Car sheet for Horde mode
    this.loadCharacter({
      id: 'chakal',
      sheets: {
        move: '/assets/chakal/chakal_sheet.png',
        attacks: '/assets/chakal/chakal_attacks_sheet.png',
        hurt: '/assets/chakal/chakal_attacks_sheet.png',
      },
    });
    this.loadCharacter({
      id: 'car',
      sheets: {
        move: '/assets/vehicles/auto_sheet.png',
        attacks: '/assets/vehicles/auto_sheet.png',
        hurt: '/assets/vehicles/auto_sheet.png',
      },
    });
  }

  loadCharacter(char) {
    if (this.cache.has(char.id)) return this.cache.get(char.id);

    const entry = {
      move: this._loadImage(char.sheets.move),
      attacks: this._loadImage(char.sheets.attacks),
      hurt: this._loadImage(char.sheets.hurt),
    };
    this.cache.set(char.id, entry);
    return entry;
  }

  _loadImage(src) {
    const img = new Image();
    img._loaded = false;
    img._failed = false;
    img.onload = () => {
      img._loaded = true;
    };
    img.onerror = () => {
      img._failed = true;
    };
    img.src = src;
    return img;
  }

  getSheet(characterId, kind) {
    const entry = this.cache.get(characterId);
    if (!entry) return null;
    const img = entry[kind];
    if (!img || !img._loaded || img._failed) return null;
    return img;
  }
}
