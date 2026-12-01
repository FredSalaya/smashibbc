// Up to 4 fighter color palettes (ready for 1v1, 2v2, and 4P FFA)
export const FIGHTER_PALETTES = Object.freeze([
  Object.freeze({
    name: 'P1 CRIMSON',
    shortName: 'P1',
    primary: '#e63946',
    secondary: '#9b2226',
    accent: '#ffd166',
    skin: '#f4c69d',
    outline: '#1d1128',
    visor: '#ffea00',
  }),
  Object.freeze({
    name: 'P2 COBALT',
    shortName: 'P2',
    primary: '#3a86ff',
    secondary: '#1d4ed8',
    accent: '#72efdd',
    skin: '#f1c29b',
    outline: '#111827',
    visor: '#00f5d4',
  }),
  Object.freeze({
    name: 'P3 EMERALD',
    shortName: 'P3',
    primary: '#2ec4b6',
    secondary: '#117a65',
    accent: '#cbf3f0',
    skin: '#e0ac69',
    outline: '#0b2520',
    visor: '#b5ff4d',
  }),
  Object.freeze({
    name: 'P4 AMBER',
    shortName: 'P4',
    primary: '#ff9f1c',
    secondary: '#c85a00',
    accent: '#fff3b0',
    skin: '#d99b66',
    outline: '#2b1505',
    visor: '#ff4d6d',
  }),
]);

export function getDamageColor(damage) {
  if (damage >= 120) return '#ff3b4e';
  if (damage >= 80) return '#ff7b29';
  if (damage >= 40) return '#ffd166';
  return '#f8fafc';
}
