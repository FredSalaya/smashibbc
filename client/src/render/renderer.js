import {
  GAME_MODE,
  MATCH_PHASE,
  MAX_SHIELD_HP,
  PLAYER_STATE,
  STAGE_HEIGHT,
  STAGE_WIDTH,
} from '../engine/constants.js';
import { ATTACKS, getAttackTotalFrames, isAttackActiveFrame } from '../engine/attacks.js';
import { DEFAULT_STAGE } from '../engine/stage.js';
import {
  checksumState,
  getPlayerActiveHitbox,
  getPlayerHurtbox,
} from '../engine/state.js';
import {
  DEFAULT_CHARACTER_IDS,
  getCharacterById,
  STANDARD_SHEET_SPEC,
} from '../characters/roster.js';
import { SpriteCache } from './spriteLoader.js';
import { FIGHTER_PALETTES, getDamageColor } from './palette.js';

// Deterministic static pixel stars for the sky backdrop
const SKY_STARS = [
  { x: 42, y: 28, s: 2, phase: 0 },
  { x: 118, y: 54, s: 1, phase: 12 },
  { x: 184, y: 22, s: 2, phase: 27 },
  { x: 268, y: 46, s: 1, phase: 41 },
  { x: 356, y: 18, s: 2, phase: 18 },
  { x: 432, y: 52, s: 1, phase: 33 },
  { x: 514, y: 26, s: 2, phase: 7 },
  { x: 590, y: 48, s: 2, phase: 51 },
  { x: 86, y: 98, s: 1, phase: 15 },
  { x: 560, y: 94, s: 1, phase: 44 },
];

export class PixelRenderer {
  constructor(canvas, stage = DEFAULT_STAGE) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.stage = stage;
    this.canvas.width = STAGE_WIDTH;
    this.canvas.height = STAGE_HEIGHT;
    this.ctx.imageSmoothingEnabled = false;
    this.sprites = new SpriteCache();
    this.sprites.preloadAll();
  }

  /**
   * Renders a single GameState frame + optional debug overlay & netcode metrics.
   */
  render(
    state,
    { debug = false, metrics = null, localPlayerId = null, characterIds = DEFAULT_CHARACTER_IDS } = {}
  ) {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    if (state.gameMode === GAME_MODE.HORDE) {
      this.drawAdventureStreetBackground(ctx, state.frame);
    } else {
      this.drawBackground(ctx, state.frame);
      this.drawStage(ctx);
    }
    this.drawEffects(ctx, state.effects);

    for (let i = 0; i < state.players.length; i++) {
      const charId = characterIds[i] || DEFAULT_CHARACTER_IDS[i % DEFAULT_CHARACTER_IDS.length];
      this.drawFighter(ctx, state.players[i], state.frame, localPlayerId === i, charId);
    }

    if (state.horde && state.horde.npcs.length > 0) {
      for (const npc of state.horde.npcs) {
        this.drawHordeNpc(ctx, npc, state.frame);
      }
    }

    if (state.horde && state.horde.car) {
      this.drawHordeCar(ctx, state.horde.car, state.frame);
    }

    if (debug) {
      this.drawDebugBoxes(ctx, state);
    }

    this.drawHud(ctx, state, characterIds);

    if (state.horde) {
      this.drawHordeOverlay(ctx, state.horde);
    }

    if (debug) {
      this.drawDebugMetrics(ctx, state, metrics);
    }

    if (state.phase === MATCH_PHASE.FINISHED) {
      this.drawVictoryBanner(ctx, state, characterIds);
    }
  }

  drawBackground(ctx, frame) {
    // Banded pixel twilight sky
    const bands = [
      { y: 0, h: 72, color: '#0f1029' },
      { y: 72, h: 72, color: '#17193b' },
      { y: 144, h: 72, color: '#222454' },
      { y: 216, h: 72, color: '#2e2d68' },
      { y: 288, h: 72, color: '#3b3276' },
    ];
    for (const b of bands) {
      ctx.fillStyle = b.color;
      ctx.fillRect(0, b.y, STAGE_WIDTH, b.h);
    }

    // Pixel moon
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(524, 34, 24, 24);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(528, 38, 16, 16);
    ctx.fillStyle = '#0f1029';
    ctx.fillRect(524, 34, 4, 4);
    ctx.fillRect(544, 34, 4, 4);
    ctx.fillRect(524, 54, 4, 4);
    ctx.fillRect(544, 54, 4, 4);

    // Twinkling pixel stars
    for (const st of SKY_STARS) {
      const blink = ((frame + st.phase) % 90) < 70;
      ctx.fillStyle = blink ? '#e2e8f0' : '#64748b';
      ctx.fillRect(st.x, st.y, st.s, st.s);
    }

    // Distant drifting pixel clouds
    const drift = Math.floor((frame * 0.15) % (STAGE_WIDTH + 120));
    this.drawCloud(ctx, ((80 + drift) % (STAGE_WIDTH + 120)) - 60, 94, '#2d2c62');
    this.drawCloud(ctx, ((340 + drift) % (STAGE_WIDTH + 120)) - 60, 128, '#363370');
  }

  drawCloud(ctx, x, y, color) {
    const px = Math.round(x);
    ctx.fillStyle = color;
    ctx.fillRect(px, y + 6, 54, 10);
    ctx.fillRect(px + 8, y, 36, 8);
    ctx.fillRect(px + 16, y - 4, 18, 6);
  }

  drawStage(ctx) {
    for (const plat of this.stage.platforms) {
      if (plat.type === 'solid') {
        // Floating island stone base
        ctx.fillStyle = '#334155';
        ctx.fillRect(plat.x, plat.y + 6, plat.width, plat.height - 6);
        // Tapered rock under-hull
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(plat.x + 14, plat.y + plat.height, plat.width - 28, 12);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(plat.x + 42, plat.y + plat.height + 12, plat.width - 84, 10);

        // Pixel stone brick pattern
        ctx.fillStyle = '#475569';
        for (let bx = plat.x + 8; bx < plat.x + plat.width - 12; bx += 24) {
          ctx.fillRect(bx, plat.y + 10, 16, 6);
          ctx.fillRect(bx + 8, plat.y + 18, 14, 5);
        }

        // Top grass turf layer
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(plat.x - 2, plat.y, plat.width + 4, 6);
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(plat.x - 2, plat.y, plat.width + 4, 2);

        // Hanging pixel grass tufts
        ctx.fillStyle = '#15803d';
        for (let gx = plat.x + 6; gx < plat.x + plat.width - 6; gx += 18) {
          ctx.fillRect(gx, plat.y + 6, 4, 3);
        }
      } else {
        // Semi-solid floating wooden/gold platform
        ctx.fillStyle = '#78350f';
        ctx.fillRect(plat.x, plat.y + 4, plat.width, plat.height - 4);
        ctx.fillStyle = '#d97706';
        ctx.fillRect(plat.x, plat.y, plat.width, 4);
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(plat.x + 2, plat.y, plat.width - 4, 2);
        // Gold endcaps
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(plat.x, plat.y, 4, plat.height);
        ctx.fillRect(plat.x + plat.width - 4, plat.y, 4, plat.height);
      }
    }
  }

  /**
   * Maps deterministic fighter state to { kind: 'move'|'attacks'|'hurt', row, col }
   * following the standard 3-sheet layout.
   */
  _resolveSpritePose(p, frame) {
    // 1. Hurt / Hitstun / Shield Break -> hurt sheet (4x4)
    if (p.state === PLAYER_STATE.HITSTUN) {
      const speed = Math.hypot(p.vx, p.vy);
      const row = speed > 6.5 ? 2 : p.vy < -1 ? 0 : 1;
      const col = Math.min(3, Math.floor(p.stateFrame / 4) % 4);
      return { kind: 'hurt', row, col };
    }
    if (p.state === PLAYER_STATE.SHIELD_BREAK) {
      return { kind: 'hurt', row: 3, col: Math.floor(frame / 8) % 4 };
    }

    // 2. Attacks -> attacks sheet (4x5: 0=Quick, 1=Forward, 2=Guard, 3=Low/Air, 4=Up)
    if (p.state === PLAYER_STATE.ATTACK && p.attackId) {
      const attack = ATTACKS[p.attackId];
      let row = 0;
      if (p.attackId === 'heavy_forward') row = 1;
      else if (p.attackId === 'light_air' || p.attackId === 'heavy_air') row = 3;
      else if (p.attackId === 'light_up' || p.attackId === 'heavy_up') row = 4;

      let col = 0;
      if (attack) {
        const total = getAttackTotalFrames(attack);
        const progress = p.attackFrame / Math.max(1, total);
        if (p.attackFrame < attack.startup) {
          col = 0; // Startup
        } else if (isAttackActiveFrame(attack, p.attackFrame)) {
          col = p.attackFrame === attack.startup ? 1 : 2; // Smear -> Impact
        } else {
          col = progress > 0.72 ? 3 : 2; // Recovery
        }
      }
      return { kind: 'attacks', row, col };
    }

    // 3. Shield -> attacks sheet Row 2 (defensive pose) or fallback to idle
    if (p.state === PLAYER_STATE.SHIELD) {
      return { kind: 'attacks', row: 2, col: Math.min(2, Math.floor(p.stateFrame / 3)) };
    }

    // 4. Movement -> move sheet (8x6)
    switch (p.state) {
      case PLAYER_STATE.RUN: {
        const fast = Math.abs(p.vx) > 2.8;
        return { kind: 'move', row: fast ? 2 : 1, col: Math.floor(frame / 4) % 8 };
      }
      case PLAYER_STATE.DODGE:
        return { kind: 'move', row: 2, col: Math.floor(p.dodgeFrames / 2) % 8 };
      case PLAYER_STATE.JUMP:
        return { kind: 'move', row: 3, col: Math.min(5, Math.floor(p.stateFrame / 3)) };
      case PLAYER_STATE.FALL:
      case PLAYER_STATE.RESPAWN:
        return { kind: 'move', row: 4, col: Math.min(7, 3 + (Math.floor(p.stateFrame / 4) % 4)) };
      case PLAYER_STATE.CROUCH:
        return { kind: 'move', row: 5, col: Math.min(7, Math.floor(p.stateFrame / 2)) };
      case PLAYER_STATE.IDLE:
      default:
        return { kind: 'move', row: 0, col: Math.floor(frame / 7) % 8 };
    }
  }

  drawFighter(ctx, p, frame, isLocal, characterId) {
    if (p.state === PLAYER_STATE.ELIMINATED) return;

    const palette = FIGHTER_PALETTES[p.id % FIGHTER_PALETTES.length];
    const character = getCharacterById(characterId);
    const cx = Math.round(p.x);
    const feetY = Math.round(p.y);

    // Respawn platform
    if (p.state === PLAYER_STATE.RESPAWN) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(cx - 16, feetY + 2, 32, 4);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(cx - 12, feetY + 6, 24, 2);
    }

    // Ground shadow
    if (p.onGround) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(cx - 12, feetY - 1, 24, 3);
    }

    // Blink during invulnerability
    const isBlinking = p.invulnFrames > 0 && Math.floor(frame / 3) % 2 === 0;
    if (isBlinking) {
      ctx.globalAlpha = 0.45;
    }

    // Try sprite-sheet rendering first; fall back to procedural pixel-art fighter if not yet loaded
    const pose = this._resolveSpritePose(p, frame);
    let sheetImg = this.sprites.getSheet(character.id, pose.kind);
    let effectivePose = pose;
    if (!sheetImg && pose.kind !== 'move') {
      sheetImg = this.sprites.getSheet(character.id, 'move');
      effectivePose = { kind: 'move', row: 0, col: Math.floor(frame / 7) % 8 };
    }

    let tagY = feetY - 46;

    if (sheetImg) {
      const spec = STANDARD_SHEET_SPEC[effectivePose.kind];
      const sx = effectivePose.col * spec.cellW;
      const sy = effectivePose.row * spec.cellH;
      const scale = character.scale || 0.36;
      const drawW = Math.round(spec.cellW * scale);
      const drawH = Math.round(spec.cellH * scale);
      const drawFeetOffset = Math.round(spec.feetY * scale);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(cx, feetY);
      if (p.facing < 0) {
        ctx.scale(-1, 1);
      }
      ctx.drawImage(
        sheetImg,
        sx,
        sy,
        spec.cellW,
        spec.cellH,
        Math.round(-drawW / 2),
        -drawFeetOffset,
        drawW,
        drawH
      );
      ctx.restore();

      tagY = feetY - (character.id === 'gatito' ? 38 : 56);
    } else {
      // Procedural placeholder fallback
      const isCrouch = p.state === PLAYER_STATE.CROUCH;
      const isHitstun = p.state === PLAYER_STATE.HITSTUN || p.state === PLAYER_STATE.SHIELD_BREAK;
      const isRun = p.state === PLAYER_STATE.RUN;
      const isDodge = p.state === PLAYER_STATE.DODGE;

      const bob =
        p.state === PLAYER_STATE.IDLE
          ? Math.floor(frame / 16) % 2
          : isRun
            ? Math.floor(frame / 5) % 2
            : 0;

      const bodyH = isCrouch ? 12 : 16;
      const legH = isCrouch ? 4 : 8;
      const headSize = 10;

      const bodyTop = feetY - legH - bodyH + bob;
      const headTop = bodyTop - headSize;

      const stride = isRun ? (Math.floor(frame / 5) % 2 === 0 ? 3 : -3) : 0;
      ctx.fillStyle = palette.outline;
      ctx.fillRect(cx - 7 + stride, feetY - legH, 6, legH);
      ctx.fillRect(cx + 1 - stride, feetY - legH, 6, legH);
      ctx.fillStyle = palette.secondary;
      ctx.fillRect(cx - 6 + stride, feetY - legH, 4, legH - 2);
      ctx.fillRect(cx + 2 - stride, feetY - legH, 4, legH - 2);

      ctx.fillStyle = palette.outline;
      ctx.fillRect(cx - 9, bodyTop - 1, 18, bodyH + 2);
      ctx.fillStyle = isHitstun && frame % 4 < 2 ? '#ffffff' : isDodge ? '#cbd5e1' : palette.primary;
      ctx.fillRect(cx - 8, bodyTop, 16, bodyH);

      ctx.fillStyle = palette.accent;
      ctx.fillRect(cx - 8, bodyTop + bodyH - 4, 16, 3);

      ctx.fillStyle = palette.outline;
      ctx.fillRect(cx - 7, headTop - 1, 14, headSize + 2);
      ctx.fillStyle = palette.skin;
      ctx.fillRect(cx - 6, headTop, 12, headSize);

      ctx.fillStyle = palette.primary;
      ctx.fillRect(cx - 6, headTop, 12, 4);
      const tailDir = -p.facing;
      ctx.fillRect(cx + tailDir * 7, headTop + 1 + bob, 4 * tailDir, 3);

      ctx.fillStyle = palette.visor;
      const eyeX = p.facing > 0 ? cx + 1 : cx - 5;
      ctx.fillRect(eyeX, headTop + 5, 4, 2);

      if (p.state === PLAYER_STATE.ATTACK && p.attackId) {
        const attack = ATTACKS[p.attackId];
        const active = attack && isAttackActiveFrame(attack, p.attackFrame);
        const hb = getPlayerActiveHitbox(p);
        if (active && hb) {
          ctx.fillStyle = palette.accent;
          ctx.fillRect(Math.round(hb.x), Math.round(hb.y), Math.round(hb.width), Math.round(hb.height));
        }
      }
      tagY = headTop - 6;
    }

    // Shield bubble
    if (p.state === PLAYER_STATE.SHIELD) {
      const ratio = Math.max(0.25, p.shieldHp / MAX_SHIELD_HP);
      const radius = Math.round(22 * ratio);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = palette.accent;
      ctx.fillRect(cx - radius, feetY - 22 - radius, radius * 2, radius * 2);
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - radius + 0.5, feetY - 22 - radius + 0.5, radius * 2 - 1, radius * 2 - 1);
      ctx.restore();
    }

    // Shield-break dizzy star
    if (p.state === PLAYER_STATE.SHIELD_BREAK) {
      const sx = cx + Math.round(Math.cos(frame * 0.25) * 12);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(sx - 2, tagY + 4, 4, 4);
    }

    ctx.globalAlpha = 1;

    // Overhead player tag
    const tagText = `${palette.shortName}${isLocal ? '★' : ''} ${character.name.toUpperCase()}`;
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(tagText, cx + 1, tagY + 1);
    ctx.fillStyle = palette.accent;
    ctx.fillText(tagText, cx, tagY);
  }

  drawHordeNpc(ctx, npc, frame) {
    const cx = Math.round(npc.x);
    const feetY = Math.round(npc.y);

    if (npc.onGround) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(cx - 11, feetY - 1, 22, 3);
    }

    const useAttacksSheet = npc.state === 'attack' || npc.state === 'hitstun';
    const sheetImg = this.sprites.getSheet('chakal', useAttacksSheet ? 'attacks' : 'move');

    if (sheetImg) {
      const spec = useAttacksSheet ? STANDARD_SHEET_SPEC.hurt : STANDARD_SHEET_SPEC.move;
      let row = 0;
      let col = 0;
      if (npc.state === 'hitstun') {
        row = 2;
        col = Math.min(3, Math.floor(npc.stateFrame / 4) % 4);
      } else if (npc.state === 'attack') {
        row = npc.id % 2;
        col = Math.min(3, Math.floor(npc.attackFrame / 6));
      } else if (npc.state === 'run') {
        row = 2;
        col = Math.floor(frame / 4) % 8;
      } else {
        row = 0;
        col = Math.floor(frame / 7) % 8;
      }

      const scale = 0.34;
      const drawW = Math.round(spec.cellW * scale);
      const drawH = Math.round(spec.cellH * scale);
      const drawFeetOffset = Math.round(spec.feetY * scale);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(cx, feetY);
      if (npc.facing < 0) ctx.scale(-1, 1);
      ctx.drawImage(
        sheetImg,
        col * spec.cellW,
        row * spec.cellH,
        spec.cellW,
        spec.cellH,
        Math.round(-drawW / 2),
        -drawFeetOffset,
        drawW,
        drawH
      );
      ctx.restore();
    } else {
      ctx.fillStyle = npc.state === 'hitstun' ? '#ffffff' : '#ef4444';
      ctx.fillRect(cx - 10, feetY - 32, 20, 32);
    }

    // Compact NPC level + HP bar
    const barW = 28;
    const barX = cx - barW / 2;
    const barY = feetY - 54;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(barX - 1, barY - 1, barW + 2, 6);
    ctx.fillStyle = '#ef4444';
    const fillW = Math.max(0, Math.round(barW * (npc.hp / Math.max(1, npc.maxHp))));
    ctx.fillRect(barX, barY, fillW, 4);

    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(`NV.${npc.level} (${npc.hp}HP)`, cx, barY - 3);
  }

  drawAdventureStreetBackground(ctx, frame) {
    // Sunny daytime sky (La Deportiva & Infonavit Deportiva)
    const bands = [
      { y: 0, h: 48, color: '#3b82f6' },
      { y: 48, h: 48, color: '#60a5fa' },
      { y: 96, h: 50, color: '#93c5fd' },
      { y: 146, h: 44, color: '#bfdbfe' },
    ];
    for (const b of bands) {
      ctx.fillStyle = b.color;
      ctx.fillRect(0, b.y, STAGE_WIDTH, b.h);
    }

    // Drifting bright clouds
    const drift = Math.floor((frame * 0.2) % (STAGE_WIDTH + 140));
    this.drawCloud(ctx, ((60 + drift) % (STAGE_WIDTH + 140)) - 70, 34, '#ffffff');
    this.drawCloud(ctx, ((290 + drift) % (STAGE_WIDTH + 140)) - 70, 56, '#f1f5f9');
    this.drawCloud(ctx, ((500 + drift) % (STAGE_WIDTH + 140)) - 70, 28, '#ffffff');

    // Infonavit buildings & La Deportiva skyline
    const buildings = [
      { x: 18, y: 112, w: 96, h: 120, color: '#d97757', trim: '#b4533c' },
      { x: 128, y: 128, w: 88, h: 104, color: '#e2c290', trim: '#c29f6b' },
      { x: 432, y: 116, w: 92, h: 116, color: '#d4a373', trim: '#b07d4f' },
      { x: 536, y: 132, w: 88, h: 100, color: '#cbd5e1', trim: '#94a3b8' },
    ];
    for (const b of buildings) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = b.trim;
      ctx.fillRect(b.x, b.y, b.w, 6);
      // Windows
      ctx.fillStyle = '#334155';
      for (let wy = b.y + 14; wy < b.y + b.h - 24; wy += 20) {
        for (let wx = b.x + 10; wx < b.x + b.w - 14; wx += 22) {
          ctx.fillRect(wx, wy, 12, 12);
          ctx.fillStyle = '#93c5fd';
          ctx.fillRect(wx + 2, wy + 2, 8, 5);
          ctx.fillStyle = '#334155';
        }
      }
    }

    // Center Deportiva park trees & green fence
    ctx.fillStyle = '#15803d';
    ctx.fillRect(224, 154, 198, 78);
    const trees = [248, 294, 344, 392];
    for (const tx of trees) {
      ctx.fillStyle = '#78350f';
      ctx.fillRect(tx - 4, 184, 8, 46);
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(tx - 20, 146, 40, 38);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(tx - 14, 150, 22, 14);
    }

    // Sidewalk (banqueta)
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 224, STAGE_WIDTH, 24);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 244, STAGE_WIDTH, 6);

    // Asphalt road (carretera) where characters & cars run
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 250, STAGE_WIDTH, 110);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 250, STAGE_WIDTH, 4);

    // Yellow dashed road divider line
    ctx.fillStyle = '#facc15';
    for (let rx = 10; rx < STAGE_WIDTH; rx += 56) {
      ctx.fillRect(rx, 286, 30, 4);
    }

    // Two semi-solid street awnings (same coordinates as semi-solid platforms so you can jump on them!)
    for (const plat of this.stage.platforms) {
      if (plat.type !== 'semisolid') continue;
      ctx.fillStyle = '#b91c1c';
      ctx.fillRect(plat.x, plat.y, plat.width, 6);
      ctx.fillStyle = '#f8fafc';
      for (let sx = plat.x + 8; sx < plat.x + plat.width - 8; sx += 16) {
        ctx.fillRect(sx, plat.y, 8, 6);
      }
      ctx.fillStyle = '#475569';
      ctx.fillRect(plat.x, plat.y + 6, plat.width, 3);
    }
  }

  drawHordeCar(ctx, car, frame) {
    // Warning indicator before car enters screen
    if (!car.active && car.warningFrames > 0) {
      const blink = Math.floor(frame / 5) % 2 === 0;
      if (!blink) return;
      const wx = car.dir < 0 ? STAGE_WIDTH - 66 : 8;
      ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
      ctx.fillRect(wx, 226, 58, 22);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx + 1, 227, 56, 20);
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(car.dir < 0 ? '⚠ AUTO ◀' : '▶ AUTO ⚠', wx + 29, 240);
      return;
    }

    if (!car.active) return;

    const carImg = this.sprites.getSheet('car', 'move');
    const cx = Math.round(car.x);
    const feetY = Math.round(car.y);

    if (carImg) {
      // auto_sheet.png: 4 cols x 2 rows (384x224 per cell, wheels at y=212), Row 1 = moving road cycle
      const col = Math.floor(frame / 4) % 4;
      const cellW = 384;
      const cellH = 224;
      const scale = 0.28;
      const drawW = Math.round(cellW * scale);
      const drawH = Math.round(cellH * scale);
      const wheelOffset = Math.round(212 * scale);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(cx, feetY);
      // auto_sheet faces right (+1); flip if moving left (-1)
      if (car.dir < 0) ctx.scale(-1, 1);
      ctx.drawImage(
        carImg,
        col * cellW,
        1 * cellH,
        cellW,
        cellH,
        Math.round(-drawW / 2),
        -wheelOffset,
        drawW,
        drawH
      );
      ctx.restore();
    } else {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(cx - 42, feetY - 26, 84, 24);
      ctx.fillStyle = '#111827';
      ctx.fillRect(cx - 32, feetY - 6, 14, 8);
      ctx.fillRect(cx + 18, feetY - 6, 14, 8);
    }
  }

  drawHordeOverlay(ctx, horde) {
    // Top-center compact wave counter
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fillRect(STAGE_WIDTH / 2 - 102, 8, 204, 22);
    ctx.strokeStyle = '#ffd147';
    ctx.lineWidth = 1;
    ctx.strokeRect(STAGE_WIDTH / 2 - 101.5, 8.5, 203, 21);

    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd147';
    const remaining = horde.enemiesRemainingToSpawn + horde.npcs.length;
    ctx.fillText(
      horde.intermissionFrames > 0
        ? `DESCANSO | SIGUIENTE: NV.${horde.wave + 1} | KO: ${horde.totalKills}`
        : `HORDA NV.${horde.wave} | RESTAN: ${remaining} | KO: ${horde.totalKills}`,
      STAGE_WIDTH / 2,
      22
    );

    // Breather intermission countdown banner!
    if (horde.intermissionFrames > 0) {
      const secs = Math.ceil(horde.intermissionFrames / 60);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
      ctx.fillRect(STAGE_WIDTH / 2 - 160, 78, 320, 56);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      ctx.strokeRect(STAGE_WIDTH / 2 - 159, 79, 318, 54);
      ctx.font = 'bold 13px monospace';
      ctx.fillStyle = '#86efac';
      ctx.fillText(`¡OLEADA ${horde.wave} SUPERADA!  +15 HP  +3 ATK`, STAGE_WIDTH / 2, 100);
      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#ffd147';
      ctx.fillText(`Respira... Horda ${horde.wave + 1} en ${secs}s`, STAGE_WIDTH / 2, 122);
      return;
    }

    // Wave-start banner
    if (horde.bannerFrames > 0) {
      ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
      ctx.fillRect(STAGE_WIDTH / 2 - 140, 84, 280, 44);
      ctx.strokeStyle = '#ffd147';
      ctx.lineWidth = 2;
      ctx.strokeRect(STAGE_WIDTH / 2 - 139, 85, 278, 42);
      ctx.font = 'bold 14px monospace';
      ctx.fillStyle = '#ffd147';
      ctx.fillText(`HORDA NIVEL ${horde.wave}`, STAGE_WIDTH / 2, 105);
      ctx.font = '9px monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(
        horde.wave === 1 ? 'NPCs Nivel 1 (1 HP) — ¡A pelear!' : '¡Enemigos más fuertes! Cuidado con los autos',
        STAGE_WIDTH / 2,
        121
      );
    }
  }

  drawEffects(ctx, effects) {
    for (const e of effects) {
      const progress = 1 - e.ttl / e.maxTtl;
      const x = Math.round(e.x);
      const y = Math.round(e.y);

      if (e.type === 'hit_spark') {
        const spread = Math.round(4 + progress * 14);
        ctx.fillStyle = progress < 0.5 ? '#ffffff' : '#facc15';
        ctx.fillRect(x - spread, y - 1, 4, 2);
        ctx.fillRect(x + spread - 4, y - 1, 4, 2);
        ctx.fillRect(x - 1, y - spread, 2, 4);
        ctx.fillRect(x - 1, y + spread - 4, 2, 4);
      } else if (e.type === 'shield_hit') {
        const r = Math.round(6 + progress * 10);
        ctx.strokeStyle = '#72efdd';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - r, y - r, r * 2, r * 2);
      } else if (e.type === 'ko_blast') {
        const r = Math.round(10 + progress * 34);
        ctx.fillStyle = progress < 0.4 ? '#ffffff' : '#fb7185';
        ctx.fillRect(x - r, y - 3, r * 2, 6);
        ctx.fillRect(x - 3, y - r, 6, r * 2);
      }
    }
  }

  drawDebugBoxes(ctx, state) {
    ctx.lineWidth = 1;

    // Hurtboxes (GREEN, or cyan when invulnerable)
    for (const p of state.players) {
      const hurtbox = getPlayerHurtbox(p);
      if (hurtbox) {
        const x = Math.round(hurtbox.x) + 0.5;
        const y = Math.round(hurtbox.y) + 0.5;
        const w = Math.round(hurtbox.width);
        const h = Math.round(hurtbox.height);

        ctx.fillStyle = hurtbox.invulnerable
          ? 'rgba(56, 189, 248, 0.25)'
          : 'rgba(46, 224, 96, 0.25)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = hurtbox.invulnerable ? '#38bdf8' : '#2ee060';
        ctx.strokeRect(x, y, w, h);
      }

      // Active Hitboxes (RED)
      const hitbox = getPlayerActiveHitbox(p);
      if (hitbox) {
        const x = Math.round(hitbox.x) + 0.5;
        const y = Math.round(hitbox.y) + 0.5;
        const w = Math.round(hitbox.width);
        const h = Math.round(hitbox.height);

        ctx.fillStyle = 'rgba(255, 48, 64, 0.42)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#ff3040';
        ctx.strokeRect(x, y, w, h);
      }
    }
  }

  drawHud(ctx, state, characterIds = DEFAULT_CHARACTER_IDS) {
    const count = state.players.length;
    const cardW = 128;
    const cardH = 44;
    const gap = 24;
    const totalW = count * cardW + (count - 1) * gap;
    const startX = Math.round((STAGE_WIDTH - totalW) / 2);
    const y = STAGE_HEIGHT - cardH - 10;

    for (let i = 0; i < count; i++) {
      const p = state.players[i];
      const pal = FIGHTER_PALETTES[p.id % FIGHTER_PALETTES.length];
      const char = getCharacterById(characterIds[i]);
      const x = startX + i * (cardW + gap);

      // Card background
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(x, y, cardW, cardH);
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cardW - 2, cardH - 2);

      // Left color stripe
      ctx.fillStyle = pal.primary;
      ctx.fillRect(x + 2, y + 2, 6, cardH - 4);

      // Name (P1 SAMY, P2 HENRY, etc.)
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`${pal.shortName} ${char.name.toUpperCase()}`, x + 14, y + 14);

      if (state.gameMode === GAME_MODE.HORDE) {
        // Horde HUD: HP bar + Level + ATK bonus
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x + 14, y + 20, cardW - 22, 8);
        ctx.fillStyle = p.hp > p.maxHp * 0.35 ? '#22c55e' : '#ef4444';
        const hpFill = Math.max(0, Math.round((cardW - 22) * (p.hp / Math.max(1, p.maxHp))));
        ctx.fillRect(x + 14, y + 20, hpFill, 8);

        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(`HP ${p.hp}/${p.maxHp}`, x + 14, y + 38);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#ffd147';
        ctx.fillText(`NV.${p.level} +${p.attackBonus}ATK`, x + cardW - 8, y + 38);
      } else {
        // Smash HUD: Stocks + Shield bar + Damage %
        for (let s = 0; s < p.stocks; s++) {
          ctx.fillStyle = pal.accent;
          ctx.fillRect(x + 14 + s * 10, y + 22, 7, 7);
          ctx.fillStyle = pal.primary;
          ctx.fillRect(x + 15 + s * 10, y + 23, 5, 5);
        }

        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x + 14, y + 34, 48, 4);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(x + 14, y + 34, Math.round(48 * (p.shieldHp / MAX_SHIELD_HP)), 4);

        const shakeX = p.state === PLAYER_STATE.HITSTUN ? (state.frame % 2 === 0 ? 1 : -1) : 0;
        ctx.font = 'bold 18px monospace';
        ctx.textAlign = 'right';
        ctx.fillStyle = getDamageColor(p.damage);
        ctx.fillText(`${Math.round(p.damage)}%`, x + cardW - 8 + shakeX, y + 31);
      }
    }
  }

  drawDebugMetrics(ctx, state, metrics) {
    const padX = 8;
    const padY = 8;
    const lines = [
      `DEBUG [F3] | FRAME: ${state.frame} | CHK: 0x${checksumState(state).toString(16).padStart(8, '0')}`,
    ];

    if (metrics) {
      lines.push(
        `MODE: ${metrics.mode} | PING: ${metrics.pingMs ?? 0}ms | DELAY: ${metrics.inputDelay ?? 0}f`
      );
      lines.push(
        `ROLLBACKS: ${metrics.rollbackCount ?? 0} | LAST: ${metrics.lastRollbackFrames ?? 0}f | MAX: ${metrics.maxRollbackFrames ?? 0}f | ADV: ${(metrics.frameAdvantage ?? 0).toFixed(1)}f`
      );
      if (metrics.desyncDetected) {
        lines.push(`WARNING: DESYNC DETECTED AT FRAME ${metrics.desyncFrame}`);
      }
    } else {
      lines.push('HITBOX: RED | HURTBOX: GREEN | INVULN: CYAN');
    }

    const boxW = 356;
    const boxH = lines.length * 12 + 10;

    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.fillRect(padX, padY, boxW, boxH);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX + 0.5, padY + 0.5, boxW - 1, boxH - 1);

    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    for (let i = 0; i < lines.length; i++) {
      ctx.fillStyle = lines[i].startsWith('WARNING') ? '#f87171' : '#a7f3d0';
      ctx.fillText(lines[i], padX + 6, padY + 13 + i * 12);
    }
  }

  drawVictoryBanner(ctx, state, characterIds = DEFAULT_CHARACTER_IDS) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(140, 118, 360, 82);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.strokeRect(141, 119, 358, 80);

    const winnerPal =
      state.winnerId !== null
        ? FIGHTER_PALETTES[state.winnerId % FIGHTER_PALETTES.length]
        : null;
    const winnerChar =
      state.winnerId !== null ? getCharacterById(characterIds[state.winnerId]) : null;

    ctx.textAlign = 'center';
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = winnerPal ? winnerPal.accent : '#ffd147';
    if (state.gameMode === GAME_MODE.HORDE && state.horde) {
      ctx.fillText(`FIN DE HORDA — NIVEL ${state.horde.wave}`, STAGE_WIDTH / 2, 150);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(
        `Enemigos derrotados: ${state.horde.totalKills}  ·  Pulsa R para reiniciar`,
        STAGE_WIDTH / 2,
        178
      );
      return;
    }
    ctx.fillText(
      winnerPal && winnerChar
        ? `${winnerPal.shortName} ${winnerChar.name.toUpperCase()} WINS!`
        : 'DRAW GAME!',
      STAGE_WIDTH / 2,
      152
    );

    ctx.font = '10px monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('Press R to rematch or return to lobby', STAGE_WIDTH / 2, 178);
  }
}
