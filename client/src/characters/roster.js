/**
 * Standard 3-sheet layout shared by all playable characters (see README.md & NIVELES_DE_PODER.md):
 * - move:    1536x1152 (8 cols x 6 rows, 192x192 cell, feet at y=180)
 * - attacks: 1024x1280 (4 cols x 5 rows, 256x256 cell, feet at y=236)
 * - hurt:    1024x1024 (4 cols x 4 rows, 256x256 cell, feet at y=236)
 */
export const STANDARD_SHEET_SPEC = Object.freeze({
  move: Object.freeze({ cols: 8, rows: 6, cellW: 192, cellH: 192, feetY: 180 }),
  attacks: Object.freeze({ cols: 4, rows: 5, cellW: 256, cellH: 256, feetY: 236 }),
  hurt: Object.freeze({ cols: 4, rows: 4, cellW: 256, cellH: 256, feetY: 236 }),
});

/**
 * Playable roster balanced according to NIVELES_DE_PODER.md.
 */
export const CHARACTER_ROSTER = Object.freeze([
  Object.freeze({
    id: 'samy',
    name: 'Samy',
    archetype: 'Bruiser',
    specialty: 'Ukulele & Guitarra',
    hp: 100,
    walkSpeed: 1.95,
    runSpeed: 3.55,
    accent: '#ffd166',
    scale: 0.36,
    sheets: Object.freeze({
      move: '/assets/samy/samy_sheet.png',
      attacks: '/assets/samy/samy_attacks_sheet.png',
      hurt: '/assets/samy/samy_hurt_sheet.png',
    }),
  }),
  Object.freeze({
    id: 'henry',
    name: 'Henry',
    archetype: 'Zoner / Defensa',
    specialty: 'Trompeta & Cocina',
    hp: 100,
    walkSpeed: 1.95,
    runSpeed: 3.55,
    accent: '#72efdd',
    scale: 0.36,
    sheets: Object.freeze({
      move: '/assets/Henry/henry_sheet.png',
      attacks: '/assets/Henry/henry_attacks_sheet.png',
      hurt: '/assets/Henry/henry_hurt_sheet.png',
    }),
  }),
  Object.freeze({
    id: 'gatito',
    name: 'Cherry',
    archetype: 'Rushdown',
    specialty: 'Agilidad Felina',
    hp: 85,
    walkSpeed: 2.24,
    runSpeed: 4.08,
    accent: '#f472b6',
    scale: 0.38,
    sheets: Object.freeze({
      move: '/assets/gatito/gatito_sheet.png',
      attacks: '/assets/gatito/gatito_attacks_sheet.png',
      hurt: '/assets/gatito/gatito_hurt_sheet.png',
    }),
  }),
]);

/**
 * All shared sprite sheet assets preloaded on startup so both Play (Adventure)
 * and Multiplayer (Smash) open instantaneously from browser cache.
 */
export const PRELOAD_ASSET_URLS = Object.freeze([
  '/assets/samy/samy_sheet.png',
  '/assets/samy/samy_attacks_sheet.png',
  '/assets/samy/samy_hurt_sheet.png',
  '/assets/Henry/henry_sheet.png',
  '/assets/Henry/henry_attacks_sheet.png',
  '/assets/Henry/henry_hurt_sheet.png',
  '/assets/gatito/gatito_sheet.png',
  '/assets/gatito/gatito_attacks_sheet.png',
  '/assets/gatito/gatito_hurt_sheet.png',
  '/assets/chakal/chakal_sheet.png',
  '/assets/chakal/chakal_attacks_sheet.png',
  '/assets/vehicles/auto_sheet.png',
]);

export const DEFAULT_CHARACTER_IDS = Object.freeze(['samy', 'henry', 'gatito', 'samy']);

export function getCharacterById(id) {
  return CHARACTER_ROSTER.find((c) => c.id === id) || CHARACTER_ROSTER[0];
}
