/**
 * Standard 3-sheet layout shared by all playable characters (and future AI-generated characters):
 * - move:    1536x1152 (8 cols x 6 rows, 192x192 cell, feet at y=180)
 *            Row 0: Idle, Row 1: Walk, Row 2: Run/Dodge, Row 3: Jump, Row 4: Air/BackJump, Row 5: Crouch
 * - attacks: 1024x1280 (4 cols x 5 rows, 256x256 cell, feet at y=236)
 *            Row 0: Quick Jab, Row 1: Heavy Forward, Row 2: Guard/Back, Row 3: Low/Air, Row 4: Up Attack
 * - hurt:    1024x1024 (4 cols x 4 rows, 256x256 cell, feet at y=236)
 *            Row 0: Upper hitstun, Row 1: Lower hitstun, Row 2: Launched, Row 3: Recover/Dizzy
 */
export const STANDARD_SHEET_SPEC = Object.freeze({
  move: Object.freeze({ cols: 8, rows: 6, cellW: 192, cellH: 192, feetY: 180 }),
  attacks: Object.freeze({ cols: 4, rows: 5, cellW: 256, cellH: 256, feetY: 236 }),
  hurt: Object.freeze({ cols: 4, rows: 4, cellW: 256, cellH: 256, feetY: 236 }),
});

export const CHARACTER_ROSTER = Object.freeze([
  Object.freeze({
    id: 'samy',
    name: 'Samy',
    specialty: 'Ukulele & Guitarra',
    accent: '#ffd166',
    scale: 0.36,
    sheets: Object.freeze({
      move: '/assets/characters/samy/samy_sheet.png',
      attacks: '/assets/characters/samy/samy_attacks_sheet.png',
      hurt: '/assets/characters/samy/samy_hurt_sheet.png',
    }),
  }),
  Object.freeze({
    id: 'henry',
    name: 'Henry',
    specialty: 'Trompeta & Cocina',
    accent: '#72efdd',
    scale: 0.36,
    sheets: Object.freeze({
      move: '/assets/characters/henry/henry_sheet.png',
      attacks: '/assets/characters/henry/henry_attacks_sheet.png',
      hurt: '/assets/characters/henry/henry_hurt_sheet.png',
    }),
  }),
  Object.freeze({
    id: 'gatito',
    name: 'Gatito',
    specialty: 'Agilidad Felina',
    accent: '#f472b6',
    scale: 0.38,
    sheets: Object.freeze({
      move: '/assets/characters/gatito/gatito_sheet.png',
      attacks: '/assets/characters/gatito/gatito_attacks_sheet.png',
      hurt: '/assets/characters/gatito/gatito_hurt_sheet.png',
    }),
  }),
]);

export const DEFAULT_CHARACTER_IDS = Object.freeze(['samy', 'henry', 'gatito', 'samy']);

export function getCharacterById(id) {
  return CHARACTER_ROSTER.find((c) => c.id === id) || CHARACTER_ROSTER[0];
}
