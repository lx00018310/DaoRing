// ============================================================
// 斗法模式 · Canvas 渲染与粒子特效层
// ============================================================
import type { DaoRhyme } from '../types';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, formatQi, shortName } from './daoVisual';
import { FOE_ART_FILES, type FoeArt } from './foes';
import { sfx } from './sfx';
import { resolveNonReleaseScale, resolveReleaseTier } from './combo';
import { currentRule, getBattleState, getSlotPaths, isStackedBattle, slotKey, type BeatContext, type BufferedAttack, type Pt, type RunHighlights } from './state';
import type { ClashResult, FoeStrikeResult, OpponentTurnSim, PlayerStrikeResult } from './opponent';
import type { Beat } from './timeline';
import { SLOTS_PER_RING } from './twelveStages';
import { artPath, SUITS } from './daoDeck';
import { describeStackedDao, stackedRuneLabel } from './stackedRings';
import { MUTATED_LABELS } from './daoNetwork';
import type { SlotRef } from './timeline';
import type { NetworkEdge } from './daoNetwork';

import {
  BASE_R, FONT_SCALE, FOE_POS, FOE_SCALE, HERO_ANCHOR, HERO_DRAW, HERO_HIT, LAYOUT_MODE, LAYOUT_VERSION,
  PLAY_RING_SCALE, PREP_ASPECT, PREP_CENTER_X, PREP_CENTER_Y, RING_CX, RING_CY, RING_GAP, RING_RATIO, RING_SCALE, SCENE_TOP, SKY_Y,
  STAGE_H, STAGE_W, WORLD_SCALE, ZOOM_PIVOT,
} from './layout';
export { BASE_R, FOE_POS, HERO_ANCHOR, RING_CX, RING_CY, RING_GAP, RING_RATIO, STAGE_H, STAGE_W };

/** 画布字号：竖屏下按 FONT_SCALE 放大，保证手机上可读 */
function fpx(n: number): number {
  return Math.round(n * FONT_SCALE * 10) / 10;
}

const RUNES = '乾坤震巽坎离艮兑太虚周天剑气分光升维破妄归宗无极青竹雷劫'.split('');
const STACK_RADIUS = 236;
let stackOverlap = 0;
let stackRingCount = 1;

type CalloutStyle = 'num' | 'split' | 'jump' | 'reverse' | 'crit' | 'sword' | 'burst';

interface FloatCallout {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  style: CalloutStyle;
  life: number;
  max: number;
  distinct?: boolean;
  slotKey?: string;
  fadingOut?: boolean;
}

interface SwordVolley {
  x0: number;
  y0: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x1: number;
  y1: number;
  t: number;
  dur: number;
  kind: 'sword' | 'burst';
  rgb: string;
  trail: Pt[];
}

interface PulseRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  max: number;
  rgb: string;
}

interface Lightning {
  pts: Pt[];
  life: number;
  max: number;
  rgb: string;
}

interface AscendBeam {
  x: number;
  y: number;
  life: number;
  max: number;
  rgb: string;
}

let ctx: CanvasRenderingContext2D | null = null;
const heroImg = new Image();
heroImg.src = 'assets/battle/hero_ots.webp';

function loadImg(src: string): HTMLImageElement {
  const i = new Image();
  i.src = src;
  return i;
}

const realmBackgrounds = [
  'bg_realm_qi_courtyard.webp',
  'bg_realm_foundation_moonwater.webp',
  'bg_realm_core_forge.webp',
  'bg_realm_soul_stele.webp',
  'bg_realm_divine_trial.webp',
].map((file) => loadImg(`assets/battle/${file}`));
const retreatBackground = loadImg('assets/battle/bg_misty_peaks.jpg');

const foeImgs: Record<FoeArt, HTMLImageElement> = {
  elder: loadImg(`assets/battle/${FOE_ART_FILES.elder}`),
  corpse: loadImg(`assets/battle/${FOE_ART_FILES.corpse}`),
  lord: loadImg(`assets/battle/${FOE_ART_FILES.lord}`),
  bone: loadImg(`assets/battle/${FOE_ART_FILES.bone}`),
  god: loadImg(`assets/battle/${FOE_ART_FILES.god}`),
};

const nodeFlash = new Map<string, number>();
const emptyConduitSpark = new Map<string, number>();
let corePulse = 0;
let time = 0;
let foeHit = 0;
let shake = 0;
let heroCastGlow = 0;
let heroCastTier: 0 | 1 | 2 | 3 = 0;
let screenFlash = 0;
let orbitHeat = 0;
let lastOrbitChime = -1;
let slowmoTimer = 0;
let slowmoFactor = 1.0;
let riseTimer = 0;
const RISE_DURATION = 0.38;

/** 仅在点击「周天」运转瞬间触发一次：法阵从主角身前锚点升起展开 */
export function triggerFormationRise(): void {
  riseTimer = RISE_DURATION;
}

export function getEffectiveDt(dt: number): number {
  return slowmoTimer > 0 ? dt * slowmoFactor : dt;
}

const callouts: FloatCallout[] = [];

/** 飘字管理：数字同位新出时旧数字上飘渐隐；文字特效绝不互相替换，遇近位自动错行叠放 */
function pushCallout(item: FloatCallout): void {
  if (item.style === 'num') {
    let fadingCount = 0;
    for (let i = callouts.length - 1; i >= 0; i--) {
      const prev = callouts[i];
      if (prev.style !== 'num') continue;
      const sameSlot = item.slotKey && prev.slotKey === item.slotKey;
      const nearSpot = Math.abs(prev.x - item.x) < 42 && Math.abs(prev.y - item.y) < 48;
      if (sameSlot || nearSpot) {
        if (prev.fadingOut) {
          fadingCount += 1;
          if (fadingCount >= 2) {
            callouts.splice(i, 1);
          }
        } else {
          prev.fadingOut = true;
          prev.vy = Math.max(prev.vy, 118);
          prev.y -= 10;
          prev.life = Math.min(prev.life, 0.28);
          fadingCount += 1;
        }
      }
    }
  } else {
    // 非数字文字特效保留更沉稳、稍慢一点的浮现节奏，与数字完全解耦且不互相替换
    item = { ...item, vy: Math.round(item.vy * 0.62), life: item.life * 1.28, max: item.max * 1.28 };
    for (let i = callouts.length - 1; i >= 0; i--) {
      const prev = callouts[i];
      if (prev.style === 'num') continue;
      // 仅过滤同一帧/极短间隔内同位置完全相同的重复文本，其余全部保留并错开高度
      if (
        prev.text === item.text &&
        Math.abs(prev.x - item.x) < 16 &&
        Math.abs(prev.y - item.y) < 16 &&
        prev.max - prev.life < 0.06
      ) {
        return;
      }
      if (Math.abs(prev.x - item.x) < 72 && Math.abs(prev.y - item.y) < 28) {
        item.y = prev.y > 76 ? prev.y - 30 : prev.y + 30;
      }
    }
  }
  callouts.push(item);
  if (callouts.length > 36) {
    const fadingIdx = callouts.findIndex(c => c.style === 'num' && c.fadingOut);
    if (fadingIdx !== -1) {
      callouts.splice(fadingIdx, 1);
    } else {
      const numIdx = callouts.findIndex(c => c.style === 'num');
      callouts.splice(numIdx !== -1 ? numIdx : 0, 1);
    }
  }
}
const volleys: SwordVolley[] = [];
const ripples: PulseRipple[] = [];
const bolts: Lightning[] = [];
const colliderRays: { x0: number; y0: number; x1: number; y1: number; life: number; max: number; color: string; width: number }[] = [];
const taijiBursts: { x: number; y: number; life: number; max: number; maxR: number }[] = [];
const beams: AscendBeam[] = [];
const orbitSparks: { x: number; y: number; vx: number; vy: number; life: number; color: string }[] = [];

function spawnOrbitBurst(p: Pt, color: string, streak: number): void {
  const intensity = Math.min(1, streak / 18);
  const count = 7 + Math.floor(intensity * 7);
  for (let i = 0; i < count; i++) {
    const a = (i + Math.random() * 0.5) * Math.PI * 2 / count;
    const speed = 70 + Math.random() * (120 + intensity * 90);
    orbitSparks.push({ ...p, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed * 0.68 - 32, life: 0.18 + Math.random() * 0.26, color });
  }
  if (orbitSparks.length > 170) orbitSparks.splice(0, orbitSparks.length - 170);
}
const motes = Array.from({ length: 48 }, (_, i) => ({
  x: Math.random() * STAGE_W,
  y: Math.random() * STAGE_H,
  vx: (Math.random() - 0.5) * 16,
  vy: -12 - Math.random() * 18,
  r: 1.4 + Math.random() * 2.4,
  p: i * 0.6,
  rgb: i % 3 === 0 ? '255,222,126' : '118,255,232',
}));

let motesLayoutVersion = LAYOUT_VERSION;
function reseedMotesIfLayoutChanged(): void {
  if (motesLayoutVersion === LAYOUT_VERSION) return;
  motesLayoutVersion = LAYOUT_VERSION;
  for (const m of motes) {
    m.x = Math.random() * STAGE_W;
    m.y = Math.random() * STAGE_H;
  }
}

export function initRenderer(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Canvas 2D unavailable');
  ctx = c;
}

export function clearVisualEffects(): void {
  colliderRays.length = 0;
  taijiBursts.length = 0;
  nodeFlash.clear();
  emptyConduitSpark.clear();
  orbitSparks.length = 0;
  lastOrbitChime = -1;
}

export function sparkEmptyConduit(ring: number, slot: number): void {
  emptyConduitSpark.set(slotKey(ring, slot), 1.0);
}

export function spawnPlaceRipple(ring: number, slot: number, rgb: string): void {
  const sp = slotPos(ring, slot);
  ripples.push({ x: sp.x, y: sp.y, r: 12, maxR: 78, life: 0.42, max: 0.42, rgb });
}

export function triggerFoeCounterFx(rgb: string, counter: number): void {
  bolts.push(makeBolt(FOE_POS.x, FOE_POS.y, HERO_HIT.x - 20, HERO_HIT.y, rgb));
  bolts.push(makeBolt(FOE_POS.x + 28, FOE_POS.y - 16, HERO_HIT.x + 30, HERO_HIT.y + 40, rgb));
  ripples.push({ x: HERO_HIT.x, y: HERO_HIT.y + 10, r: 16, maxR: 160, life: 0.45, max: 0.45, rgb });
  pushCallout({ x: HERO_HIT.x + 20, y: HERO_HIT.y - 60, vy: 52, text: `-${counter}`, color: '#ff6e5a', size: 38, style: 'burst', life: 1.15, max: 1.15 });
  shake = 16;
}

export function visibleRingRadius(localIdx: number): number {
  return BASE_R + RING_GAP * localIdx;
}

export function slotAngle(slot: number): number {
  return Math.PI + (slot * Math.PI * 2) / SLOTS_PER_RING;
}

export function ringPointAtAngle(ring: number, angle: number): Pt {
  if (isStackedBattle()) {
    const radius = stackedRadius(ring);
    return {
      x: stackedCenterX() + Math.cos(angle) * radius,
      y: stackedCenterY() + Math.sin(angle) * radius * stackedAspect(),
    };
  }
  const rule = currentRule();
  if (ring < rule.lockedRings) {
    return { x: RING_CX, y: RING_CY - 8 };
  }
  const localIdx = ring - rule.lockedRings;
  const r = visibleRingRadius(localIdx);
  const hoverLift = Math.sin(time * 1.4 + localIdx * 0.7) * 3.2 - localIdx * 5;
  return {
    x: RING_CX + Math.cos(angle) * r,
    y: RING_CY + Math.sin(angle) * r * RING_RATIO + hoverLift,
  };
}

function stackedCenterX(): number {
  return PREP_CENTER_X + (RING_CX - PREP_CENTER_X) * stackOverlap;
}

function stackedCenterY(): number {
  return PREP_CENTER_Y + (RING_CY + 12 - PREP_CENTER_Y) * stackOverlap;
}

function stackedRadius(ring: number): number {
  const otherRings = Math.max(0, stackRingCount - 1);
  const radius = 115 - otherRings * 4.3 + ring * (28 - otherRings * 0.96);
  const scale = RING_SCALE + (PLAY_RING_SCALE - RING_SCALE) * stackOverlap;
  return (radius + (STACK_RADIUS - radius) * stackOverlap) * scale;
}

function stackedAspect(): number {
  return PREP_ASPECT + (RING_RATIO - PREP_ASPECT) * stackOverlap;
}

function blendOrbitColor(from: readonly number[], to: readonly number[], amount: number): string {
  return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount)).join(',');
}

function orbitColor(heat: number): string {
  const amber = [255, 185, 90];
  return heat < 0.52 ? blendOrbitColor([116, 255, 232], amber, heat / 0.52)
    : blendOrbitColor(amber, [255, 54, 25], (heat - 0.52) / 0.48);
}

export function slotPos(ring: number, slot: number): Pt {
  return ringPointAtAngle(ring, slotAngle(slot));
}

/** 与星轨阵中法器意象 1:1 完全一致的底部道韵 SVG 图标 */
export function artifactSvg(configId: string): string {
  switch (configId) {
    case 'dao_sword':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g fill="#7effe6" filter="drop-shadow(0 0 4px #56ffe0)">
        <polygon points="24,5 27,28 24,34 21,28" fill="#dcfff8"/>
        <polygon points="14,10 16.5,29 14,34 11.5,29"/>
        <polygon points="34,10 36.5,29 34,34 31.5,29"/>
        <polygon points="7,16 9,31 7,35 5,31" opacity="0.82"/>
        <polygon points="41,16 43,31 41,35 39,31" opacity="0.82"/>
      </g></svg>`;
    case 'dao_gather':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g fill="rgba(232,250,255,0.92)" filter="drop-shadow(0 0 5px #8ef8ff)">
        <circle cx="15" cy="28" r="9"/><circle cx="24" cy="21" r="11"/><circle cx="34" cy="28" r="8.5"/><ellipse cx="24" cy="31" rx="14" ry="7"/>
      </g></svg>`;
    case 'dao_burst':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g transform="rotate(8 24 24)" filter="drop-shadow(0 0 5px #ff7438)">
        <rect x="14" y="7" width="20" height="34" rx="2" fill="rgba(255,92,44,0.9)" stroke="#ffe284" stroke-width="2.2"/>
        <polyline points="25,12 20,24 26,24 22,36" fill="none" stroke="#fff5c0" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      </g></svg>`;
    case 'dao_chain':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g filter="drop-shadow(0 0 5px #6eeaff)">
        <polygon points="24,5 37,24 24,43 11,24" fill="rgba(122,248,255,0.86)" stroke="#fff3c4" stroke-width="2"/>
        <polygon points="24,12 31,24 24,36 17,24" fill="rgba(255,255,255,0.45)"/>
      </g></svg>`;
    case 'dao_jump':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g filter="drop-shadow(0 0 5px #ffd972)">
        <line x1="15" y1="42" x2="15" y2="7" stroke="#ffe48a" stroke-width="2.8" stroke-linecap="round"/>
        <polygon points="16,8 38,16 16,27" fill="rgba(255,218,110,0.92)" stroke="#fff4cc" stroke-width="1.4"/>
        <polyline points="22,19 26,13 30,19" fill="none" stroke="#182226" stroke-width="2" stroke-linecap="round"/>
      </g></svg>`;
    case 'dao_reverse':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g fill="none" stroke="#d4a6ff" stroke-width="2.2" filter="drop-shadow(0 0 5px #c488ff)">
        <ellipse cx="24" cy="24" rx="16" ry="8" transform="rotate(32 24 24)"/>
        <ellipse cx="24" cy="24" rx="16" ry="8" transform="rotate(-32 24 24)" stroke="#ffe299"/>
        <circle cx="24" cy="24" r="4" fill="#f4e4ff" stroke="none"/>
      </g></svg>`;
    case 'dao_crit':
      return `<svg viewBox="0 0 48 48" class="art-svg"><g filter="drop-shadow(0 0 5px #ffd464)">
        <polygon points="24,4 28,20 44,24 28,28 24,44 20,28 4,24 20,20" fill="#ffe07a" stroke="#fff7d6" stroke-width="1.2"/>
        <circle cx="24" cy="24" r="4.5" fill="#ffffff"/>
      </g></svg>`;
    default:
      return `<svg viewBox="0 0 48 48" class="art-svg"><g fill="none" stroke="#84ffe8" stroke-width="2" filter="drop-shadow(0 0 5px #76ffe4)">
        <circle cx="24" cy="24" r="15" stroke-dasharray="6 4"/>
        <circle cx="24" cy="24" r="8" stroke="#ffe28a"/>
        <circle cx="24" cy="24" r="3" fill="#ffffff" stroke="none"/>
      </g></svg>`;
  }
}

export function makeBolt(x0: number, y0: number, x1: number, y1: number, rgb: string): Lightning {
  const pts: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    const j = i === 0 || i === 8 ? 0 : (Math.random() - 0.5) * 48;
    pts.push({ x: x0 + (x1 - x0) * k + j, y: y0 + (y1 - y0) * k + j * 0.35 });
  }
  return { pts, life: 0.28, max: 0.28, rgb };
}

function extractNumericOnly(raw: string): string | null {
  const m = raw.match(/([+×x]\s*\d+(?:\.\d+)?[万亿%]?)/i);
  if (m) return m[1].replace(/\s+/g, '').replace(/^x/i, '×');
  return null;
}

export function handleBeatVisual(beat: Beat, bctx?: BeatContext, onHeroCutIn?: (configId: string) => void): void {
  const rule = currentRule();
  const key = slotKey(beat.at.ring, beat.at.slot);
  const isLocked = beat.at.ring < rule.lockedRings;
  const p = slotPos(beat.at.ring, beat.at.slot);

  if (isLocked || /^(金丹|元婴|神念)·/.test(beat.effectName ?? '')) corePulse = 1.0;
  if (!isLocked) nodeFlash.set(key, 1.0);

  if (beat.kind === 'expire') return;

  const rgbMap: Record<Beat['kind'], string> = {
    amplify: '116,255,228',
    crit: '255,214,96',
    split: '98,242,255',
    synergy: '255,232,140',
    jump: '255,224,104',
    reverse: '208,156,255',
    lucky: '255,222,120',
    release: '255,140,88',
    'ring-settle': '255,232,154',
    expire: '140,164,168',
  };

  ripples.push({ x: p.x, y: p.y, r: 12, maxR: beat.kind === 'release' ? 115 : 68, life: 0.36, max: 0.36, rgb: rgbMap[beat.kind] });

  if (beat.kind === 'split') {
    const eff = beat.effectName ?? '分光!';
    if (eff.includes('金丹')) {
      sfx.win();
      corePulse = 1.0;
      shake = Math.max(shake, 8);
      const r0p = slotPos(0, (beat.at.slot + Math.floor(SLOTS_PER_RING / 2)) % SLOTS_PER_RING);
      colliderRays.push({ x0: p.x, y0: p.y, x1: r0p.x, y1: r0p.y, life: 0.65, max: 0.65, color: '#ffd447', width: 4.5 });
      bolts.push(makeBolt(p.x, p.y, r0p.x, r0p.y, '255,214,72'));
      ripples.push({ x: p.x, y: p.y, r: 16, maxR: 135, life: 0.55, max: 0.55, rgb: '255,214,72' });
      ripples.push({ x: r0p.x, y: r0p.y, r: 12, maxR: 110, life: 0.55, max: 0.55, rgb: '255,214,72' });
      pushCallout({ x: RING_CX, y: p.y - 54, vy: 42, text: '✦ 金丹弹射 · 双波齐奔', color: '#ffe066', size: 34, style: 'crit', life: 1.25, max: 1.25 });
    } else if (eff.includes('阴阳')) {
      sfx.chime(5);
      shake = Math.max(shake, 7);
      ripples.push({ x: p.x, y: p.y, r: 14, maxR: 145, life: 0.58, max: 0.58, rgb: '224,112,255' });
      beams.push({ x: p.x, y: p.y, life: 0.6, max: 0.6, rgb: '224,112,255' });
      pushCallout({ x: p.x, y: p.y - 52, vy: 46, text: '✦ 元婴逆行 · 阴阳启轨', color: '#eb9eff', size: 32, style: 'reverse', life: 1.2, max: 1.2 });
    } else {
      sfx.chime(3);
      pushCallout({ x: p.x, y: p.y - 44, vy: 56, text: eff, color: '#78f2ff', size: 30, style: 'split', life: 0.95, max: 0.95 });
    }
  } else if (beat.kind === 'jump') {
    sfx.chime(5);
    beams.push({ x: p.x, y: p.y, life: 0.42, max: 0.42, rgb: '255,224,108' });
    pushCallout({ x: p.x, y: p.y - 46, vy: 64, text: '升维!', color: '#ffe47c', size: 32, style: 'jump', life: 0.95, max: 0.95 });
    const num = extractNumericOnly(beat.text);
    if (num) pushCallout({ x: p.x + 24, y: p.y - 24, vy: 46, text: num, color: '#98ffe8', size: 16, style: 'num', life: 0.85, max: 0.85, slotKey: key });
  } else if (beat.kind === 'reverse') {
    sfx.chime(4);
    pushCallout({ x: p.x, y: p.y - 44, vy: 52, text: '逆流!', color: '#d4a6ff', size: 30, style: 'reverse', life: 0.95, max: 0.95 });
  } else if (beat.kind === 'crit') {
    sfx.chime(4);
    shake = Math.max(shake, 5);
    const num = extractNumericOnly(beat.text) ?? '×2';
    pushCallout({ x: p.x, y: p.y - 48, vy: 60, text: `暴击 ${num}`, color: '#ffd86b', size: 32, style: 'crit', life: 1.0, max: 1.0 });
  } else if (beat.kind === 'ring-settle') {
    const eff = beat.effectName ?? '';
    if (eff.includes('阴阳和合') || eff.includes('周天坍缩')) {
      sfx.win();
      shake = Math.max(shake, eff.includes('周天坍缩') ? 18 : 12);
      screenFlash = Math.max(screenFlash, eff.includes('周天坍缩') ? 0.55 : 0.28);
      taijiBursts.push({ x: p.x, y: p.y, life: 1.05, max: 1.05, maxR: eff.includes('周天坍缩') ? 190 : 145 });
      ripples.push({ x: p.x, y: p.y, r: 16, maxR: 210, life: 0.72, max: 0.72, rgb: '232,140,255' });
      ripples.push({ x: p.x, y: p.y, r: 10, maxR: 150, life: 0.62, max: 0.62, rgb: '255,216,104' });
      pushCallout({ x: p.x, y: p.y - 62, vy: 34, text: `✦ ${eff}`, color: '#ffe89a', size: 35, style: 'crit', life: 1.45, max: 1.45 });

      const collapse = getBattleState().playback?.duel?.collider?.shenNianCollapse;
      if (eff.includes('周天坍缩') && collapse) {
        const suitColor = SUITS[collapse.suit].color;
        for (const ref of collapse.resonatedSlots) {
          const rp = slotPos(ref.ring, ref.slot);
          nodeFlash.set(slotKey(ref.ring, ref.slot), 1.3);
          colliderRays.push({ x0: p.x, y0: p.y, x1: rp.x, y1: rp.y, life: 0.85, max: 0.85, color: suitColor, width: 3.2 });
          ripples.push({ x: rp.x, y: rp.y, r: 6, maxR: 54, life: 0.52, max: 0.52, rgb: '255,232,140' });
        }
        pushCallout({
          x: stackedCenterX(),
          y: stackedCenterY() - 10,
          vy: 28,
          text: `✦ 神念·周天坍缩 · ${SUITS[collapse.suit].name}纹 ${collapse.resonatedSlots.length} 眼齐鸣 (+${formatQi(collapse.bonusCharge)})`,
          color: suitColor,
          size: 32,
          style: 'burst',
          life: 1.5,
          max: 1.5,
        });
      }
    } else {
      pushCallout({ x: p.x, y: p.y - 35, vy: 46, text: beat.text, color: '#ffe89a', size: 17, style: 'num', life: 0.85, max: 0.85, slotKey: key });
    }
  } else if (beat.kind === 'release') {
    // 主动攻击技能触发时先「蓄势暂存」在阵中，待周天运转收官时一次性多发齐射
    const isSword = beat.configId === 'dao_sword' || (beat.releaseName ?? '').includes('剑');
    const streak = bctx?.releaseStreak ?? 1;
    const rt = resolveReleaseTier(streak);
    heroCastGlow = Math.max(heroCastGlow, 0.55);
    heroCastTier = rt.tier;

    const stacked = isStackedBattle();
    if (!stacked || time - lastOrbitChime >= 0.066) {
      lastOrbitChime = time;
      sfx.chime((isSword ? 3 : 4) + (stacked ? Math.min(5, Math.floor(streak / 4)) : 0));
    }
    if (stacked) {
      spawnOrbitBurst(p, orbitHeat > 0.5 ? `rgb(${orbitColor(orbitHeat)})` : isSword ? '#b4ffdf' : '#ffc175', streak);
      if (streak % 5 === 0) {
        screenFlash = Math.max(screenFlash, 0.15);
        shake = Math.max(shake, Math.min(8, 3 + streak / 6));
      }
    }
    beams.push({ x: p.x, y: p.y, life: 0.48, max: 0.48, rgb: isSword ? '118,255,232' : '255,154,84' });
    ripples.push({ x: p.x, y: p.y, r: 10, maxR: 92, life: 0.42, max: 0.42, rgb: isSword ? '118,255,232' : '255,154,84' });

    const qiText = beat.qi ? `+${formatQi(beat.qi)}` : extractNumericOnly(beat.text) ?? '';
    pushCallout({
      x: p.x,
      y: p.y - 52,
      vy: 56,
      text: beat.effectName && !beat.effectName.includes('纹·') ? beat.effectName : isSword ? `蓄剑 #${streak}` : `蓄雷 #${streak}`,
      color: isSword ? '#84ffe8' : '#ffb074',
      size: 28,
      style: isSword ? 'sword' : 'burst',
      life: 0.92,
      max: 0.92,
    });
    if (qiText) {
      pushCallout({
        x: p.x + (stacked ? (streak % 3 - 1) * 17 : 0), y: p.y - 21 - (stacked ? streak % 4 * 9 : 0),
        vy: 52, text: qiText, color: '#ffe89a', size: stacked ? 18 + Math.min(9, streak) : 18,
        style: 'num', life: 0.74, max: 0.74, distinct: stacked, slotKey: key,
      });
    }
    void onHeroCutIn;
  } else {
    sfx.chime(1);
    const scale = resolveNonReleaseScale(bctx?.triggerCount ?? 1);
    const num = extractNumericOnly(beat.text);
    if (num) {
      pushCallout({
        x: p.x + (Math.random() - 0.5) * 20,
        y: p.y - 40,
        vy: 54,
        text: num,
        color: scale >= 1.3 ? '#ffe878' : num.startsWith('×') ? '#ffe284' : '#84ffe8',
        size: Math.round(17 * scale),
        style: 'num',
        life: 0.85,
        max: 0.85,
        slotKey: key,
      });
    }
  }
}


/** 漫画高潮结束后，将本回合暂存的所有主动技能一次性多发齐射向魔修 */
export function fireBufferedSalvo(attacks: readonly BufferedAttack[], totalQi: number, clash?: ClashResult): void {
  const foeWon = clash?.winner === 'foe';
  // 魔修同步向中央/主角发射魔气对波雷柱
  if (clash && clash.foePower > 0) {
    const clashX = foeWon ? HERO_HIT.x + 10 : (RING_CX + FOE_POS.x) * 0.5;
    const clashY = foeWon ? HERO_HIT.y : (RING_CY + FOE_POS.y) * 0.5 - 40;
    const foeBolts = foeWon ? 4 : 2;
    for (let i = 0; i < foeBolts; i++) {
      bolts.push(makeBolt(FOE_POS.x + (i - 1) * 24, FOE_POS.y, clashX + (Math.random() - 0.5) * 40, clashY + (Math.random() - 0.5) * 30, '255,74,88'));
    }
    ripples.push({ x: clashX, y: clashY, r: 16, maxR: 155, life: 0.48, max: 0.48, rgb: '255,78,88' });
  }
  if (attacks.length === 0) {
    if (clash && foeWon && clash.playerLoss > 0) {
      sfx.thunder();
      shake = 18;
      pushCallout({ x: HERO_HIT.x + 30, y: HERO_HIT.y - 70, vy: 52, text: `对波受创 -${formatQi(clash.playerLoss)} 修为`, color: '#ff7060', size: 34, style: 'burst', life: 1.25, max: 1.25 });
    }
    return;
  }
  const rt = resolveReleaseTier(attacks.length);
  heroCastGlow = 1.0;
  heroCastTier = rt.tier;
  screenFlash = Math.min(0.85, 0.42 + attacks.length * 0.12);
  foeHit = 1.0;
  shake = Math.min(28, 10 + attacks.length * 4.5);

  let hasSword = false;
  let hasBurst = false;
  const maxTotalSwords = 36;
  const swordsPerAttack = Math.max(4, Math.min(10, Math.floor(maxTotalSwords / Math.max(1, attacks.filter((a) => a.kind === 'sword').length))));

  attacks.forEach((att, idx) => {
    const p = slotPos(att.at.ring, att.at.slot);
    const delayBase = idx * 0.045;
    ripples.push({
      x: p.x,
      y: p.y,
      r: 14,
      maxR: 120,
      life: 0.45,
      max: 0.45,
      rgb: att.kind === 'sword' ? '118,255,232' : '255,146,84',
    });

    if (att.kind === 'sword') {
      hasSword = true;
      for (let i = 0; i < swordsPerAttack; i++) {
        const side = (i + idx) % 2 === 0 ? -1 : 1;
        const arcSpread = (130 + ((i + idx * 2) % 6) * 38) * side;
        volleys.push({
          x0: p.x + (Math.random() - 0.5) * 40,
          y0: p.y - 24,
          cx1: p.x + arcSpread * 0.78,
          cy1: p.y - 140 - Math.random() * 110,
          cx2: FOE_POS.x + arcSpread * 0.85,
          cy2: FOE_POS.y - 80 + (Math.random() - 0.5) * 100,
          x1: FOE_POS.x + (Math.random() - 0.5) * 52,
          y1: FOE_POS.y + (Math.random() - 0.5) * 52,
          t: -(delayBase + i * 0.02),
          dur: 0.34,
          kind: 'sword',
          rgb: attacks.length >= 3 && i % 2 === 0 ? '255,226,132' : '116,255,232',
          trail: [],
        });
      }
    } else {
      hasBurst = true;
      const count = attacks.length >= 3 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        volleys.push({
          x0: p.x + (i - 1) * 20,
          y0: p.y - 26,
          cx1: (p.x + FOE_POS.x) * 0.5 - 90 + i * 60 + (idx % 3 - 1) * 30,
          cy1: p.y - 210 - Math.random() * 50,
          cx2: FOE_POS.x + 65 - i * 45,
          cy2: FOE_POS.y - 130,
          x1: FOE_POS.x + (Math.random() - 0.5) * 40,
          y1: FOE_POS.y + (Math.random() - 0.5) * 40,
          t: -(delayBase + i * 0.035),
          dur: 0.30,
          kind: 'burst',
          rgb: i % 2 === 0 ? '255,154,84' : '255,224,118',
          trail: [],
        });
        bolts.push(makeBolt(FOE_POS.x + (Math.random() - 0.5) * 90, SKY_Y, FOE_POS.x + (Math.random() - 0.5) * 30, FOE_POS.y + 32, '255,214,108'));
      }
    }
  });

  if (hasSword) sfx.sword();
  if (hasBurst) sfx.thunder();
  if (attacks.length >= 2) sfx.win();

  ripples.push({ x: FOE_POS.x, y: FOE_POS.y, r: 18, maxR: 210, life: 0.52, max: 0.52, rgb: foeWon ? '255,88,76' : '255,226,126' });
  if (clash) {
    if (clash.winner === 'player') {
      pushCallout({ x: FOE_POS.x, y: FOE_POS.y - 90, vy: 58, text: `破魔吸修 -${formatQi(clash.foeLoss)}`, color: '#ffe694', size: 40, style: 'burst', life: 1.3, max: 1.3 });
      if (clash.playerGain > 0) {
        pushCallout({ x: HERO_HIT.x, y: HERO_HIT.y - 65, vy: 52, text: `+${formatQi(clash.playerGain)} 修为`, color: '#84ffe8', size: 34, style: 'sword', life: 1.3, max: 1.3 });
      }
    } else {
      pushCallout({ x: FOE_POS.x, y: FOE_POS.y - 86, vy: 48, text: `魔威压制 (${formatQi(clash.foePower)})`, color: '#ff8a78', size: 34, style: 'burst', life: 1.25, max: 1.25 });
      pushCallout({ x: HERO_HIT.x + 10, y: HERO_HIT.y - 65, vy: 52, text: `-${formatQi(clash.playerLoss)} 修为`, color: '#ff6454', size: 38, style: 'burst', life: 1.3, max: 1.3 });
    }
  } else {
    const label = attacks.length >= 2 ? `万法齐发 ×${attacks.length}` : attacks[0].kind === 'sword' ? '万剑归宗!' : '极境灵爆!';
    pushCallout({ x: FOE_POS.x, y: FOE_POS.y - 86, vy: 58, text: label, color: '#ffe694', size: 42, style: 'burst', life: 1.25, max: 1.25 });
    pushCallout({ x: FOE_POS.x, y: FOE_POS.y - 36, vy: 46, text: `+${formatQi(totalQi)}`, color: '#ffffff', size: 36, style: 'num', life: 1.25, max: 1.25 });
  }
}


/** 顺序第 1 段：玩家先攻魔修（飞剑/劫雷密度与颜色随实际触发的暴击/分光/升维/本命仙宝动态升级） */
export function firePlayerSalvo(
  attacks: readonly BufferedAttack[],
  highlights: Readonly<RunHighlights>,
  strike: PlayerStrikeResult,
): void {
  const tierBoost = highlights.powerTier === 'mythic' ? 3 : highlights.powerTier === 'mega' ? 2 : highlights.powerTier === 'strong' ? 1 : 0;
  heroCastGlow = 1.0;
  heroCastTier = tierBoost >= 2 ? 3 : tierBoost === 1 ? 2 : 1;
  screenFlash = Math.min(0.88, 0.35 + tierBoost * 0.16);
  foeHit = 1.0;
  shake = Math.min(30, 8 + attacks.length * 3.5 + tierBoost * 5);

  let hasSword = false;
  let hasBurst = false;
  const maxSwords = 26 + tierBoost * 6;
  const swordEntries = Math.max(1, attacks.filter((a) => a.kind === 'sword').length);
  const swordsEach = Math.max(4, Math.min(10, Math.floor(maxSwords / swordEntries)));

  attacks.forEach((att, idx) => {
    const p = slotPos(att.at.ring, att.at.slot);
    const delayBase = idx * 0.04;
    if (att.kind === 'sword') {
      hasSword = true;
      for (let i = 0; i < swordsEach; i++) {
        const side = (i + idx) % 2 === 0 ? -1 : 1;
        const arcSpread = (120 + ((i + idx) % 5) * 40) * side;
        const rgb = highlights.powerTier === 'mythic'
          ? (i % 2 === 0 ? '255,226,120' : '124,255,232')
          : highlights.critCount > 0 && i % 3 === 0
            ? '255,216,104'
            : '116,255,232';
        volleys.push({
          x0: p.x + (Math.random() - 0.5) * 32,
          y0: p.y - 20,
          cx1: p.x + arcSpread * 0.78,
          cy1: p.y - 130 - Math.random() * 100,
          cx2: FOE_POS.x + arcSpread * 0.85,
          cy2: FOE_POS.y - 80 + (Math.random() - 0.5) * 90,
          x1: FOE_POS.x + (Math.random() - 0.5) * 48,
          y1: FOE_POS.y + (Math.random() - 0.5) * 48,
          t: -(delayBase + i * 0.018),
          dur: 0.32,
          kind: 'sword',
          rgb,
          trail: [],
        });
      }
    } else {
      hasBurst = true;
      const count = 2 + Math.min(2, tierBoost);
      for (let i = 0; i < count; i++) {
        volleys.push({
          x0: p.x + (i - 1) * 18,
          y0: p.y - 22,
          cx1: (p.x + FOE_POS.x) * 0.5 - 80 + i * 55,
          cy1: p.y - 200,
          cx2: FOE_POS.x + 55 - i * 40,
          cy2: FOE_POS.y - 130,
          x1: FOE_POS.x + (Math.random() - 0.5) * 36,
          y1: FOE_POS.y + (Math.random() - 0.5) * 36,
          t: -(delayBase + i * 0.03),
          dur: 0.28,
          kind: 'burst',
          rgb: highlights.powerTier === 'mythic' ? '255,226,112' : '255,148,78',
          trail: [],
        });
        bolts.push(makeBolt(FOE_POS.x + (Math.random() - 0.5) * 84, SKY_Y - 2, FOE_POS.x + (Math.random() - 0.5) * 28, FOE_POS.y + 30, '255,214,108'));
      }
    }
  });

  if (highlights.jumpCount > 0) {
    beams.push({ x: FOE_POS.x, y: FOE_POS.y + 30, life: 0.55, max: 0.55, rgb: '255,224,112' });
  }
  if (hasSword) sfx.sword();
  if (hasBurst) sfx.thunder();
  if (tierBoost >= 2) sfx.win();

  ripples.push({ x: FOE_POS.x, y: FOE_POS.y, r: 18, maxR: 185 + tierBoost * 24, life: 0.5, max: 0.5, rgb: tierBoost >= 2 ? '255,226,120' : '118,255,232' });
  pushCallout({ x: FOE_POS.x, y: FOE_POS.y - 88, vy: 56, text: `-${formatQi(strike.foeLoss)} 修为`, color: '#ffe694', size: 38 + tierBoost * 4, style: 'burst', life: 1.2, max: 1.2 });
  if (strike.playerGain > 0) {
    pushCallout({ x: HERO_HIT.x, y: HERO_HIT.y - 70, vy: 50, text: `吸纳 +${formatQi(strike.playerGain)} 修为`, color: '#84ffe8', size: 32, style: 'sword', life: 1.2, max: 1.2 });
  }
}

/** 顺序第 2 段：若魔修存活，魔修反攻玩家 */
export function fireFoeSalvo(foeSim: OpponentTurnSim, strike: FoeStrikeResult): void {
  const boltCount = Math.min(6, 2 + foeSim.attackCount + (foeSim.critCount > 0 ? 1 : 0));
  for (let i = 0; i < boltCount; i++) {
    bolts.push(makeBolt(FOE_POS.x + (i - 1) * 24, FOE_POS.y, HERO_HIT.x + (Math.random() - 0.5) * 70, HERO_HIT.y + (Math.random() - 0.5) * 40, '255,74,88'));
  }
  ripples.push({ x: HERO_HIT.x, y: HERO_HIT.y, r: 16, maxR: 175, life: 0.48, max: 0.48, rgb: '255,78,88' });
  sfx.thunder();
  shake = Math.min(24, 12 + foeSim.attackCount * 3);
  pushCallout({ x: HERO_HIT.x + 10, y: HERO_HIT.y - 75, vy: 50, text: `魔修出招 -${formatQi(strike.playerLoss)} 修为`, color: '#ff6e5e', size: 36, style: 'burst', life: 1.25, max: 1.25 });
}

export function updateVisuals(dt: number): void {
  const st = getBattleState();
  if (st.stacked) stackRingCount = st.board.length;
  const target = st.stacked && st.playback ? 1 : 0;
  stackOverlap += (target - stackOverlap) * Math.min(1, dt * 13);
  const pb = st.playback;
  const heating = st.stacked && pb && (pb.phase === 'ORBIT' || pb.phase === 'ORBIT_SETTLE' || pb.phase === 'PLAYER_CLIMAX');
  const mainEnd = pb?.timeline.pulses[0]?.end?.t ?? pb?.timeline.maxT ?? 1;
  orbitHeat = heating ? Math.min(1, Math.max(0, (pb.clock / Math.max(1, mainEnd) - 0.14) / 0.8))
    : st.playback ? Math.max(0, orbitHeat - dt * 3.7) : 0;
  time += dt;
  if (foeHit > 0) foeHit = Math.max(0, foeHit - dt * 3.8);
  if (shake > 0) shake = Math.max(0, shake - dt * 36);
  if (corePulse > 0) corePulse = Math.max(0, corePulse - dt * 2.8);
  if (heroCastGlow > 0) heroCastGlow = Math.max(0, heroCastGlow - dt * 2.6);
  if (screenFlash > 0) screenFlash = Math.max(0, screenFlash - dt * 3.0);
  if (slowmoTimer > 0) slowmoTimer = Math.max(0, slowmoTimer - dt);
  if (riseTimer > 0) riseTimer = Math.max(0, riseTimer - dt);

  for (const [key, v] of nodeFlash) {
    const nv = v - dt * 3.0;
    if (nv <= 0) nodeFlash.delete(key);
    else nodeFlash.set(key, nv);
  }
  for (const [key, v] of emptyConduitSpark) {
    const nv = v - dt * 4.2;
    if (nv <= 0) emptyConduitSpark.delete(key);
    else emptyConduitSpark.set(key, nv);
  }
  for (const m of motes) {
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    if (m.y < -10) {
      m.y = STAGE_H + 10;
      m.x = Math.random() * STAGE_W;
    }
  }
  for (let i = callouts.length - 1; i >= 0; i--) {
    callouts[i].life -= dt;
    callouts[i].y -= callouts[i].vy * dt;
    if (callouts[i].life <= 0) callouts.splice(i, 1);
  }
  for (let i = orbitSparks.length - 1; i >= 0; i--) {
    const spark = orbitSparks[i];
    spark.life -= dt;
    if (spark.life <= 0) { orbitSparks.splice(i, 1); continue; }
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.vy += dt * 110;
  }
  for (let i = ripples.length - 1; i >= 0; i--) {
    const w = ripples[i];
    w.life -= dt;
    w.r = w.maxR * (1 - Math.max(0, w.life / w.max));
    if (w.life <= 0) ripples.splice(i, 1);
  }
  for (let i = beams.length - 1; i >= 0; i--) {
    beams[i].life -= dt;
    if (beams[i].life <= 0) beams.splice(i, 1);
  }
  for (let i = volleys.length - 1; i >= 0; i--) {
    const v = volleys[i];
    v.t += dt / v.dur;
    if (v.t >= 0 && v.t <= 1) {
      const u = 1 - v.t;
      const x = u * u * u * v.x0 + 3 * u * u * v.t * v.cx1 + 3 * u * v.t * v.t * v.cx2 + v.t * v.t * v.t * v.x1;
      const y = u * u * u * v.y0 + 3 * u * u * v.t * v.cy1 + 3 * u * v.t * v.t * v.cy2 + v.t * v.t * v.t * v.y1;
      v.trail.push({ x, y });
      if (v.trail.length > 14) v.trail.shift();
    }
    if (v.t >= 1.1) volleys.splice(i, 1);
  }
  for (let i = bolts.length - 1; i >= 0; i--) {
    bolts[i].life -= dt;
    if (bolts[i].life <= 0) bolts.splice(i, 1);
  }
  for (let i = colliderRays.length - 1; i >= 0; i--) {
    colliderRays[i].life -= dt;
    if (colliderRays[i].life <= 0) colliderRays.splice(i, 1);
  }
  for (let i = taijiBursts.length - 1; i >= 0; i--) {
    taijiBursts[i].life -= dt;
    if (taijiBursts[i].life <= 0) taijiBursts.splice(i, 1);
  }
}

function drawCondensedCore(c: CanvasRenderingContext2D): void {
  const rule = currentRule();
  if (!rule.coreName) return;

  const cx = isStackedBattle() ? stackedCenterX() : RING_CX;
  const cy = (isStackedBattle() ? stackedCenterY() : RING_CY - 8) + Math.sin(time * 2.0) * 3;
  const pulseBoost = 1 + corePulse * 0.36;
  const r = 34 * pulseBoost;

  const palette = rule.coreName === '金丹'
    ? { inner: '#fffef0', mid: '#ffd872', outer: '#d88b26', rgb: '255,214,108' }
    : rule.coreName === '元婴'
      ? { inner: '#f8f0ff', mid: '#c89eff', outer: '#6e3cc4', rgb: '202,154,255' }
      : { inner: '#f4ffff', mid: '#86ffe8', outer: '#22a699', rgb: '124,255,232' };

  c.save();
  const g = c.createRadialGradient(cx, cy, 4, cx, cy, r * 2.6);
  g.addColorStop(0, `rgba(${palette.rgb}, ${0.88 + corePulse * 0.12})`);
  g.addColorStop(0.45, `rgba(${palette.rgb}, ${0.38 + corePulse * 0.25})`);
  g.addColorStop(1, `rgba(${palette.rgb}, 0)`);
  c.fillStyle = g;
  c.beginPath();
  c.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
  c.fill();

  for (let i = 0; i < 3; i++) {
    c.save();
    c.translate(cx, cy);
    c.rotate(time * (i % 2 === 0 ? 1.1 : -0.9) + i);
    c.strokeStyle = `rgba(${palette.rgb}, ${0.85 - i * 0.2})`;
    c.lineWidth = 1.6;
    c.setLineDash([8, 6]);
    c.beginPath();
    c.ellipse(0, 0, r + 10 + i * 7, (r + 10 + i * 7) * 0.48, i * 0.4, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  const coreG = c.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, r * 0.75);
  coreG.addColorStop(0, palette.inner);
  coreG.addColorStop(0.5, palette.mid);
  coreG.addColorStop(1, palette.outer);
  c.fillStyle = coreG;
  c.beginPath();
  c.arc(cx, cy, r * 0.75, 0, Math.PI * 2);
  c.fill();

  c.shadowColor = 'rgba(0,0,0,0.95)';
  c.shadowBlur = 8;
  c.font = `700 ${fpx(20)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
  c.fillStyle = '#181004';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(rule.coreName, cx, cy + 1);

  c.textBaseline = 'alphabetic';
  c.font = `700 ${fpx(11)}px "Noto Serif SC", serif`;
  c.fillStyle = '#ffe8a8';
  c.fillText(`已凝 ${rule.lockedRings} 环 · 不可更改`, cx, cy + r + 14);
  c.restore();
}

function drawFloatingStarRings(c: CanvasRenderingContext2D): void {
  const rule = currentRule();
  const st = getBattleState();
  if (st.stacked) {
    const active = st.playback ? st.playback.activeAnimRing : st.stacked.layer;
    for (let ring = 0; ring < st.board.length; ring++) {
      if (ring === active) continue;
      if (stackOverlap < 0.98) drawStackedRing(c, ring, 0.48 * (1 - stackOverlap), false);
    }
    drawStackedRing(c, active, 1, true);
    return;
  }
  const visibleCount = rule.activeRingCount;
  const maxR = visibleRingRadius(visibleCount - 1) + 34;

  c.save();
  const shadowG = c.createRadialGradient(RING_CX, RING_CY + 28, 30, RING_CX, RING_CY + 28, maxR);
  shadowG.addColorStop(0, 'rgba(92, 255, 228, 0.18)');
  shadowG.addColorStop(0.65, 'rgba(72, 224, 206, 0.08)');
  shadowG.addColorStop(1, 'rgba(72, 224, 206, 0)');
  c.save();
  c.translate(RING_CX, RING_CY + 28);
  c.scale(1, RING_RATIO);
  c.fillStyle = shadowG;
  c.beginPath();
  c.arc(0, 0, maxR, 0, Math.PI * 2);
  c.fill();
  c.restore();

  for (let localIdx = 0; localIdx < visibleCount; localIdx++) {
    const ring = rule.lockedRings + localIdx;
    const rad = visibleRingRadius(localIdx);
    const hoverLift = Math.sin(time * 1.4 + localIdx * 0.7) * 3.2 - localIdx * 5;
    const cy = RING_CY + hoverLift;
    const rgb = rule.realmIndex >= 2 ? '255,218,128' : '116,255,232';

    c.save();
    c.strokeStyle = `rgba(${rgb}, 0.22)`;
    c.lineWidth = 10;
    c.beginPath();
    c.ellipse(RING_CX, cy, rad, rad * RING_RATIO, 0, 0, Math.PI * 2);
    c.stroke();

    c.strokeStyle = `rgba(${rgb}, 0.86)`;
    c.lineWidth = 2.4;
    c.shadowColor = `rgba(${rgb}, 0.92)`;
    c.shadowBlur = 0;
    c.beginPath();
    c.ellipse(RING_CX, cy, rad, rad * RING_RATIO, 0, 0, Math.PI * 2);
    c.stroke();

    c.shadowBlur = 0;
    c.strokeStyle = `rgba(${rgb}, 0.34)`;
    c.lineWidth = 1.1;
    c.beginPath();
    c.ellipse(RING_CX, cy, rad - 13, (rad - 13) * RING_RATIO, 0, 0, Math.PI * 2);
    c.stroke();

    const runeCount = 18 + localIdx * 6;
    const dir = localIdx % 2 === 0 ? 1 : -1;
    c.font = `700 ${fpx(12)}px "Noto Serif SC", serif`;
    c.fillStyle = `rgba(${rgb}, 0.56)`;
    c.textAlign = 'center';
    for (let k = 0; k < runeCount; k++) {
      const a = (k / runeCount) * Math.PI * 2 + time * 0.14 * dir;
      const rx = RING_CX + Math.cos(a) * (rad - 6.5);
      const ry = cy + Math.sin(a) * (rad - 6.5) * RING_RATIO + 4;
      c.fillText(RUNES[(k + ring * 5) % RUNES.length], rx, ry);
    }


    c.restore();
  }
  c.restore();
}

function drawStackedRing(c: CanvasRenderingContext2D, ring: number, opacity: number, focused: boolean): void {
  c.save();
  c.globalAlpha = opacity;
  const mainRadius = stackedRadius(ring);
  const ornament = focused && stackOverlap > 0.97;
  const heat = ornament ? orbitHeat : 0;
  const hot = orbitColor(heat);
  if (heat > 0) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = `rgba(${hot}, ${0.08 + 0.19 * heat})`;
    c.shadowColor = `rgb(${hot})`;
    c.shadowBlur = 10 + heat * 19;
    c.lineWidth = 4 + heat * 13;
    c.beginPath();
    c.ellipse(stackedCenterX(), stackedCenterY(), mainRadius, mainRadius * stackedAspect(), 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  const offsets = ornament ? [
    [0, heat ? `rgb(${hot})` : '#b6e4d5', 1.9 + 1.4 * heat],
    [10, heat ? `rgba(${hot}, 0.47)` : '#507e78', 1.0],
    [-11, heat ? `rgba(${hot}, 0.31)` : '#426569', 1.0],
  ] as const : [[0, focused ? '#c5e9db' : '#6f9caa', focused ? 2 : 1.2]] as const;
  for (const [offset, stroke, width] of offsets) {
    const radius = mainRadius + offset;
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.beginPath();
    c.ellipse(stackedCenterX(), stackedCenterY(), radius, radius * stackedAspect(), 0, 0, Math.PI * 2);
    c.stroke();
  }
  if (ornament) {
    c.fillStyle = heat ? `rgba(${hot}, 0.8)` : '#afc1a9';
    for (let i = 0; i < 54; i++) {
      const a = (i / 54) * Math.PI * 2;
      c.fillRect(stackedCenterX() + Math.cos(a) * (mainRadius + 16), stackedCenterY() + Math.sin(a) * (mainRadius + 17) * stackedAspect(), 1.4, 1.4);
    }
  }
  c.restore();
}

function drawNetworkEdges(c: CanvasRenderingContext2D, edges: readonly NetworkEdge[], alphaScale = 1): void {
  c.save();
  c.lineCap = 'round';
  for (const edge of edges) {
    const a = slotPos(edge.from.ring, edge.from.slot);
    const b = slotPos(edge.to.ring, edge.to.slot);
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5 - (edge.kind === 'echo' ? -18 : 14);
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.quadraticCurveTo(mx, my, b.x, b.y);
    if (edge.kind === 'branch') {
      c.setLineDash([5, 4]);
      c.strokeStyle = `rgba(155, 255, 184, ${(0.75 * alphaScale).toFixed(2)})`;
      c.lineWidth = 2.0;
    } else if (edge.kind === 'resonance') {
      c.setLineDash([2, 3]);
      c.strokeStyle = `rgba(255, 211, 122, ${(0.62 * alphaScale).toFixed(2)})`;
      c.lineWidth = 1.7;
    } else {
      c.setLineDash([4, 3]);
      c.strokeStyle = `rgba(216, 166, 255, ${(0.72 * alphaScale).toFixed(2)})`;
      c.lineWidth = 1.9;
    }
    c.stroke();
  }
  c.restore();
}

function drawDaoArtPath(c: CanvasRenderingContext2D, route: readonly SlotRef[], color: string): void {
  if (route.length < 2) return;
  c.save();
  c.strokeStyle = color;
  c.lineWidth = 3;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (const [index, ref] of route.entries()) {
    const point = slotPos(ref.ring, ref.slot);
    if (index === 0) c.moveTo(point.x, point.y);
    else c.lineTo(point.x, point.y);
  }
  c.stroke();
  c.restore();
}

function drawPreviewPaths(c: CanvasRenderingContext2D): void {
  const st = getBattleState();
  const focus = st.hoveredSlot ?? st.inspectedSlot;
  if (!focus || st.playback) return;
  const previewCard = st.selectedCardUid ? st.hand.find((card) => card.uid === st.selectedCardUid) ?? null : null;
  const links = getSlotPaths(focus, previewCard);

  c.save();
  for (const lk of links) {
    const p0 = slotPos(lk.from.ring, lk.from.slot);
    if (lk.kind === 'release') {
      const mx = (p0.x + FOE_POS.x) * 0.5 - 40;
      const my = Math.min(p0.y, FOE_POS.y) - 90;
      c.strokeStyle = 'rgba(255,146,96,0.9)';
      c.lineWidth = 3.2;
      c.setLineDash([10, 6]);
      c.beginPath();
      c.moveTo(p0.x, p0.y - 22);
      c.quadraticCurveTo(mx, my, FOE_POS.x, FOE_POS.y);
      c.stroke();
      c.setLineDash([]);

      continue;
    }
    const p1 = slotPos(lk.to.ring, lk.to.slot);
    const styles: Record<string, { color: string; dash: number[]; width: number }> = {
      upstream: { color: 'rgba(182,246,255,0.72)', dash: [6, 6], width: 2.4 },
      step: { color: 'rgba(116,255,232,0.95)', dash: [], width: 3.2 },
      split: { color: 'rgba(98,238,255,0.96)', dash: [], width: 3.4 },
      jump: { color: 'rgba(255,222,110,0.98)', dash: [], width: 3.8 },
      reverse: { color: 'rgba(206,158,255,0.94)', dash: [8, 5], width: 3.0 },
    };
    const style = styles[lk.kind];
    const mx = (p0.x + p1.x) * 0.5;
    const my = (p0.y + p1.y) * 0.5 - (lk.kind === 'jump' ? 56 : 34);

    c.strokeStyle = style.color;
    c.lineWidth = style.width;
    c.shadowColor = style.color;
    c.shadowBlur = 12;
    c.setLineDash(style.dash);
    c.beginPath();
    c.moveTo(p0.x, p0.y - 14);
    c.quadraticCurveTo(mx, my, p1.x, p1.y - 14);
    c.stroke();
    c.setLineDash([]);

    const u = (time * 1.3) % 1;
    const inv = 1 - u;
    const bx = inv * inv * p0.x + 2 * inv * u * mx + u * u * p1.x;
    const by = inv * inv * (p0.y - 14) + 2 * inv * u * my + u * u * (p1.y - 14);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(bx, by, 4.2, 0, Math.PI * 2);
    c.fill();


  }
  c.restore();
}

/**
 * 纯几何道韵符号绘制（无云朵/闪电PNG）：
 * - 普通聚灵：不同属性颜色的实心圆点 ●
 * - 锋芒：锐利菱形 ◆
 * - 分光：四角尖星 ✦
 * - 共鸣：正六边形 ⬡
 * - 回溯：双环折返符号 ↺
 * 滚轮聚焦当前环时放大并显示底值/百分比。
 */
function drawStackedEyeSymbol(
  c: CanvasRenderingContext2D,
  ring: number,
  slot: number,
  rune: DaoRhyme | null,
  focused: boolean,
  isHover: boolean,
  isMutated: boolean,
): void {
  const p = slotPos(ring, slot);
  const key = slotKey(ring, slot);
  const flash = nodeFlash.get(key) ?? 0;
  const suit = rune?.suit ? SUITS[rune.suit] : null;
  const color = suit?.color ?? '#6c888e';
  const kind = rune?.ringEffect?.kind ?? 'gather';

  const scale = (isHover ? 1.24 : 1) + Math.sin(flash * Math.PI) * 0.35;
  const isGather = kind === 'gather';
  const baseR = focused
    ? (isGather ? 9.5 : 13.8)
    : (isGather ? 4.3 : 6.8);
  const r = baseR * scale;

  c.save();
  c.translate(p.x, p.y);

  // 永久逆变眼（阴阳和合）：金紫太极脉冲外环
  if (isMutated) {
    c.save();
    c.strokeStyle = '#e0aaff';
    c.lineWidth = focused ? 2.6 : 1.9;
    c.beginPath();
    c.arc(0, 0, r + (focused ? 6.5 : 3.8) + Math.sin(time * 4 + ring + slot) * 1.4, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  // 悬停或触发高光环
  if (isHover || flash > 0.08) {
    c.save();
    c.strokeStyle = isHover ? '#ffffff' : color;
    c.globalAlpha = isHover ? 0.92 : Math.min(1, flash * 1.2);
    c.lineWidth = isHover ? 2.4 : 2.0;
    c.beginPath();
    c.arc(0, 0, r + (focused ? 5 : 3.5), 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  if (focused || !isGather) {
    c.shadowColor = color;
    c.shadowBlur = focused ? 10 : 5;
  }

  if (kind === 'gather') {
    // 普通聚灵：高对比属性实心圆点
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    if (focused) {
      c.strokeStyle = '#09151c';
      c.lineWidth = 1.6;
      c.stroke();
      c.shadowBlur = 0;
      c.fillStyle = '#09151c';
      c.font = `700 ${fpx(8)}px "PingFang SC", "Microsoft YaHei", "SimHei", sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(rune?.ringEffect?.kind === 'gather' ? rune.ringEffect.amount : ''), 0, 0.5);
    }
  } else if (kind === 'focus') {
    // 锋芒：锐利菱形 ◆
    c.fillStyle = '#0c1a22';
    c.strokeStyle = color;
    c.lineWidth = focused ? 2.6 : 1.9;
    c.beginPath();
    c.moveTo(0, -r * 1.15);
    c.lineTo(r * 0.92, 0);
    c.lineTo(0, r * 1.15);
    c.lineTo(-r * 0.92, 0);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, -r * 0.45);
    c.lineTo(r * 0.36, 0);
    c.lineTo(0, r * 0.45);
    c.lineTo(-r * 0.36, 0);
    c.closePath();
    c.fill();
  } else if (kind === 'split') {
    // 分光：四角尖星 ✦
    c.fillStyle = color;
    c.strokeStyle = '#09151c';
    c.lineWidth = focused ? 1.5 : 1.0;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? r * 1.18 : r * 0.38;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.stroke();
  } else if (kind === 'resonance') {
    // 共鸣：正六边形 ⬡
    c.fillStyle = '#0c1a22';
    c.strokeStyle = color;
    c.lineWidth = focused ? 2.6 : 1.9;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    c.fill();
  } else {
    // 回溯：双环折返符号 ↺
    c.fillStyle = '#0c1a22';
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = focused ? 2.6 : 1.9;
    c.beginPath();
    c.arc(0, 0, r * 0.88, -Math.PI * 0.65, Math.PI * 1.12);
    c.stroke();
    // 折返箭头
    const ax = Math.cos(-Math.PI * 0.65) * r * 0.88;
    const ay = Math.sin(-Math.PI * 0.65) * r * 0.88;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(ax - r * 0.32, ay - r * 0.12);
    c.lineTo(ax + r * 0.28, ay - r * 0.34);
    c.lineTo(ax + r * 0.12, ay + r * 0.28);
    c.closePath();
    c.fill();
  }

  // 聚焦环时在非聚灵特殊眼下方标注简洁标签
  if (focused && !isGather && rune?.ringEffect) {
    c.shadowBlur = 0;
    c.fillStyle = '#eefaf6';
    c.font = `700 ${fpx(11)}px "Noto Serif SC", sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'top';
    c.fillText(stackedRuneLabel(rune.ringEffect), 0, r + 5);
  }
  c.restore();
}

/** 鼠标悬停任意阵眼时，在节点旁绘制清晰的悬浮详情卡片 */
function drawHoveredEyeTooltip(c: CanvasRenderingContext2D): void {
  const st = getBattleState();
  if (!st.stacked || st.playback) return;
  const focus = st.hoveredSlot ?? st.inspectedSlot;
  if (!focus) return;
  const rune = st.board[focus.ring]?.slots[focus.slot];
  if (!rune || !rune.suit || !rune.ringEffect) return;

  const p = slotPos(focus.ring, focus.slot);
  const suit = SUITS[rune.suit];
  const idx = focus.ring * SLOTS_PER_RING + focus.slot;
  const mut = st.stacked.mutatedNodes.get(idx);

  const line1 = `第 ${focus.ring + 1} 环 · ${focus.slot + 1} 眼  ${suit.mark} ${suit.name}纹`;
  const line2 = describeStackedDao(rune.ringEffect);
  const line3 = mut ? `✦ 阴阳逆变「${MUTATED_LABELS[mut].name}」：${MUTATED_LABELS[mut].desc}` : '';

  c.save();
  c.font = `700 ${fpx(13)}px "Noto Serif SC", sans-serif`;
  const w1 = c.measureText(line1).width;
  c.font = `600 ${fpx(12)}px sans-serif`;
  const w2 = c.measureText(line2).width;
  const w3 = line3 ? c.measureText(line3).width : 0;
  const boxW = Math.max(w1, w2, w3) + 26 * FONT_SCALE;
  const boxH = (line3 ? 72 : 52) * FONT_SCALE;

  let bx = p.x + 22;
  let by = p.y - boxH - 12;
  if (bx + boxW > STAGE_W - 24) bx = p.x - boxW - 22;
  if (bx < 8) bx = Math.max(8, Math.min(STAGE_W - boxW - 8, p.x - boxW / 2));
  if (by < SCENE_TOP) by = p.y + 22;

  c.fillStyle = 'rgba(8, 19, 26, 0.94)';
  c.strokeStyle = mut ? '#e0aaff' : suit.color;
  c.lineWidth = 1.8;
  c.shadowColor = 'rgba(0,0,0,0.65)';
  c.shadowBlur = 16;
  c.beginPath();
  c.roundRect(bx, by, boxW, boxH, 10);
  c.fill();
  c.stroke();
  c.shadowBlur = 0;

  c.textAlign = 'left';
  c.textBaseline = 'top';
  c.font = `700 ${fpx(13)}px "Noto Serif SC", sans-serif`;
  c.fillStyle = suit.color;
  c.fillText(line1, bx + 13, by + 10 * FONT_SCALE);

  c.font = `600 ${fpx(12)}px sans-serif`;
  c.fillStyle = '#e5f6f1';
  c.fillText(line2, bx + 13, by + 30 * FONT_SCALE);

  if (line3) {
    c.fillStyle = '#f0c8ff';
    c.fillText(line3, bx + 13, by + 49 * FONT_SCALE);
  }
  c.restore();
}

function drawStarNode(c: CanvasRenderingContext2D, ring: number, slot: number, node: DaoRhyme | null): void {
  const st = getBattleState();
  const p = slotPos(ring, slot);
  const key = slotKey(ring, slot);
  const isHover = st.hoveredSlot?.ring === ring && st.hoveredSlot?.slot === slot;
  const isInspect = st.inspectedSlot?.ring === ring && st.inspectedSlot?.slot === slot;

  c.save();
  c.translate(p.x, p.y);
  if (st.stacked) {
    c.save();
    c.fillStyle = '#c9e1d6';
    c.font = `700 ${fpx(12)}px "Noto Serif SC", serif`;
    c.textAlign = 'center';
    c.fillText(String(slot + 1), 0, 29);
    c.restore();
  }

  if (!node) {
    const spark = emptyConduitSpark.get(key) ?? 0;
    const r = isHover ? 16 : 11.5 + spark * 5;
    c.strokeStyle = spark > 0.05 ? `rgba(148,255,238,${(0.65 + spark * 0.35).toFixed(2)})` : isHover ? '#ffe48e' : 'rgba(130,248,228,0.52)';
    c.fillStyle = spark > 0.05 ? `rgba(148,255,238,${(0.28 + spark * 0.45).toFixed(2)})` : isHover ? 'rgba(255,228,142,0.28)' : 'rgba(116,255,232,0.12)';
    c.lineWidth = spark > 0.05 ? 2.4 : isHover ? 2.2 : 1.3;
    c.beginPath();
    c.ellipse(0, 0, r, r * 0.52, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();

    c.fillStyle = spark > 0.05 ? '#ffffff' : 'rgba(164,252,238,0.72)';
    c.beginPath();
    c.arc(0, 0, 2.6 + spark * 2.5, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }

  const rgb = CATEGORY_RGB[node.category];
  const hex = CATEGORY_HEX[node.category];
  const flash = nodeFlash.get(key) ?? 0;
  const inRun = st.playback !== null;
  const wasTriggered = st.playback?.triggeredNodes.has(key) ?? false;
  const dimmed = inRun && !wasTriggered && flash <= 0;
  const popScale = 1 + Math.sin(flash * Math.PI) * 0.36;
  const bob = Math.sin(time * 2.4 + ring * 1.3 + slot * 0.9) * (dimmed ? 1.5 : 4.2);
  const cy = -24 + bob;
  const rad = (isHover || isInspect ? 22.5 : 19.5) * popScale;

  if (dimmed) c.globalAlpha = 0.42;

  c.strokeStyle = flash > 0.1 ? '#ffffff' : isHover || isInspect ? '#ffe89c' : `rgba(${rgb}, ${dimmed ? 0.35 : 0.78})`;
  c.fillStyle = `rgba(${rgb}, ${dimmed ? 0.08 : 0.22 + flash * 0.4})`;
  c.lineWidth = flash > 0.1 ? 2.8 : isHover || isInspect ? 2.2 : 1.3;
  c.beginPath();
  c.ellipse(0, 0, 21 * popScale, 9 * popScale, 0, 0, Math.PI * 2);
  c.fill();
  c.stroke();

  if (!dimmed) {
    const auraR = rad * (2.0 + flash * 1.2);
    const aura = c.createRadialGradient(0, cy, 4, 0, cy, auraR);
    aura.addColorStop(0, flash > 0.1 ? `rgba(255,255,255,${(0.65 + flash * 0.35).toFixed(2)})` : `rgba(${rgb}, ${wasTriggered ? 0.65 : 0.48})`);
    aura.addColorStop(0.55, `rgba(${rgb}, ${0.14 + flash * 0.32})`);
    aura.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = aura;
    c.beginPath();
    c.arc(0, cy, auraR, 0, Math.PI * 2);
    c.fill();
  }

  c.save();
  c.translate(0, cy);
  c.scale(popScale, popScale);
  // 禁用高开销的 Canvas 2D ctx.filter / 每节点 shadowBlur，改用纯 alpha 与高亮描边，保证 60fps 零卡顿
  if (dimmed) c.globalAlpha = 0.34;
  else if (flash > 0.12) {
    c.strokeStyle = `rgba(255,255,255,${Math.min(0.95, flash).toFixed(2)})`;
  }

  if (node.configId === 'dao_sword') {
    for (let k = -2; k <= 2; k++) {
      const sx = k * 7.5;
      const sy = -4 + Math.abs(k) * 3.8 + Math.sin(time * 3 + k) * (dimmed ? 0.5 : 2);
      c.fillStyle = k === 0 ? '#dcfff8' : '#7effe6';
      c.beginPath();
      c.moveTo(sx, sy - 17);
      c.lineTo(sx + 2.8, sy + 9);
      c.lineTo(sx, sy + 14);
      c.lineTo(sx - 2.8, sy + 9);
      c.closePath();
      c.fill();
    }
  } else if (node.configId === 'dao_gather') {
    c.fillStyle = 'rgba(232,250,255,0.9)';
    for (const [ox, oy, rr] of [[-11, 4, 11], [0, -3, 14], [12, 4, 10], [1, 8, 10]]) {
      c.beginPath();
      c.arc(ox, oy, rr, 0, Math.PI * 2);
      c.fill();
    }
  } else if (node.configId === 'dao_burst') {
    c.save();
    c.rotate(0.14);
    c.fillStyle = 'rgba(255,92,44,0.9)';
    c.strokeStyle = '#ffe284';
    c.lineWidth = 2;
    c.fillRect(-10, -17, 20, 33);
    c.strokeRect(-10, -17, 20, 33);
    c.strokeStyle = '#fff5c0';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(1, -11);
    c.lineTo(-4, 0);
    c.lineTo(2, 0);
    c.lineTo(-2, 11);
    c.stroke();
    c.restore();
  } else if (node.configId === 'dao_chain') {
    c.fillStyle = 'rgba(122,248,255,0.88)';
    c.strokeStyle = '#fff3c4';
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(0, -20);
    c.lineTo(13, 0);
    c.lineTo(0, 20);
    c.lineTo(-13, 0);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath();
    c.moveTo(0, -12);
    c.lineTo(7, 0);
    c.lineTo(0, 12);
    c.lineTo(-7, 0);
    c.closePath();
    c.fill();
  } else if (node.configId === 'dao_jump') {
    c.strokeStyle = '#ffe48a';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(-8, 18);
    c.lineTo(-8, -18);
    c.stroke();
    c.fillStyle = 'rgba(255,218,110,0.92)';
    c.strokeStyle = '#fff4cc';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-7, -17);
    c.lineTo(15, -9);
    c.lineTo(-7, 2);
    c.closePath();
    c.fill();
    c.stroke();
  } else if (node.configId === 'dao_reverse') {
    c.save();
    c.rotate(time * (dimmed ? 0.2 : 1.1));
    c.lineWidth = 2;
    c.strokeStyle = '#d4a6ff';
    c.beginPath();
    c.ellipse(0, 0, 17, 8, 0.55, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = '#ffe299';
    c.beginPath();
    c.ellipse(0, 0, 17, 8, -0.55, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#f4e4ff';
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.fill();
    c.restore();
  } else if (node.configId === 'dao_crit') {
    c.fillStyle = '#ffe07a';
    c.strokeStyle = '#fff7d6';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, -20);
    c.lineTo(4.5, -4.5);
    c.lineTo(20, 0);
    c.lineTo(4.5, 4.5);
    c.lineTo(0, 20);
    c.lineTo(-4.5, 4.5);
    c.lineTo(-20, 0);
    c.lineTo(-4.5, -4.5);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, 4.5, 0, Math.PI * 2);
    c.fill();
  } else {
    c.save();
    c.rotate(time * (dimmed ? 0.2 : 0.9));
    c.strokeStyle = '#84ffe8';
    c.lineWidth = 2;
    c.setLineDash([6, 4]);
    c.beginPath();
    c.arc(0, 0, 16, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.strokeStyle = '#ffe28a';
    c.beginPath();
    c.arc(0, 0, 8.5, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(0, 0, 3.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.restore();

  c.save();
  c.textAlign = 'center';
  c.font = `700 ${fpx(11)}px "Noto Serif SC", serif`;
  c.fillStyle = dimmed ? '#7e9698' : hex;
  c.fillText(node.ringEffect ? stackedRuneLabel(node.ringEffect) : `${shortName(node)}${ROMAN[node.level] ?? ''}`, 0, 14);
  if (node.suit) {
    const suit = SUITS[node.suit];
    c.beginPath();
    c.arc(20, -40, 11, 0, Math.PI * 2);
    c.fillStyle = '#15232a';
    c.fill();
    c.strokeStyle = suit.color;
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = suit.color;
    c.font = `700 ${fpx(15)}px "Segoe UI Symbol", serif`;
    c.textBaseline = 'middle';
    c.fillText(suit.mark, 20, -39);
    c.textBaseline = 'alphabetic';
  }
  if (st.playback) {
    const sc = st.playback.slotCombo.get(key);
    if (sc && sc.count >= 2 && st.playback.clock - sc.lastClock < 3.25) {
      c.fillStyle = '#ff6b44';
      c.beginPath();
      c.arc(20, cy - 16, 11, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#ffe8a3';
      c.lineWidth = 1.5;
      c.stroke();
      c.font = `900 ${fpx(11)}px "Noto Serif SC", serif`;
      c.fillStyle = '#ffffff';
      c.textBaseline = 'middle';
      c.fillText(`×${sc.count}`, 20, cy - 15.5);
    }
  }
  c.restore();
  c.restore();
}

function drawBufferedSeals(c: CanvasRenderingContext2D): void {
  const pb = getBattleState().playback;
  if (!pb || (pb.phase !== 'ORBIT' && pb.phase !== 'ORBIT_SETTLE' && pb.phase !== 'PLAYER_CLIMAX') || pb.bufferedAttacks.length === 0) return;

  const list = pb.bufferedAttacks;
  const maxShow = Math.min(list.length, 8);
  const baseX = RING_CX;
  const baseY = RING_CY - 178;

  c.save();
  for (let i = 0; i < maxShow; i++) {
    const att = list[i];
    const offset = (i - (maxShow - 1) / 2) * 34;
    const x = baseX + offset;
    const y = baseY + Math.sin(time * 4.5 + i * 0.9) * 5;
    const isSword = att.kind === 'sword';
    const rgb = isSword ? '118,255,232' : '255,156,88';

    const g = c.createRadialGradient(x, y, 2, x, y, 20);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, `rgba(${rgb}, 0.85)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, 20, 0, Math.PI * 2);
    c.fill();

    c.strokeStyle = `rgba(${rgb}, 0.95)`;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(x, y, 12, 0, Math.PI * 2);
    c.stroke();

    c.font = `700 ${fpx(13)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
    c.fillStyle = '#07141a';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(isSword ? '剑' : '雷', x, y + 0.5);
  }
  if (list.length > 0) {
    c.font = `700 ${fpx(13)}px "Noto Serif SC", serif`;
    c.fillStyle = '#ffe8a3';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.shadowColor = 'rgba(0,0,0,0.9)';
    c.shadowBlur = 8;
    c.fillText(`蓄势待发 · ${list.length} 招（+${formatQi(pb.bufferedQi)}）`, baseX, baseY - 22);
  }
  c.restore();
}

/** 沿着圆环轨道顺滑奔涌的流光带（先慢后快，速度越快光带越长越炽烈，无跳动） */
function drawActivePulses(c: CanvasRenderingContext2D): void {
  const pb = getBattleState().playback;
  if (!pb || pb.phase !== 'ORBIT') {
    drawBufferedSeals(c);
    return;
  }
  const rule = currentRule();
  const tNow = pb.clock;
  const tl = pb.timeline;
  const stacked = isStackedBattle();
  const speedNorm = Math.min(1, Math.max(0, (pb.currentSpeed - 2.6) / (stacked ? 9 + 2 * rule.activeRingCount : 10.9)));
  const stepAngle = (Math.PI * 2) / SLOTS_PER_RING;

  c.save();
  let drawnPulses = 0;
  for (const track of tl.pulses) {
    if (tNow < track.birth) continue;
    if (drawnPulses >= (stacked ? 12 : 8)) break;
    if (track.end && tNow > track.end.t + 0.16) continue;

    const branchIndex = track.parentId ? Number(track.id.slice(1)) : 0;
    const pulseRole = track.role ?? (branchIndex ? 'branch' : 'main');
    const offset = stacked
      ? pulseRole === 'jindan'
        ? -20 * stackOverlap
        : pulseRole === 'yinyang'
          ? 20 * stackOverlap
          : branchIndex
            ? (branchIndex % 2 ? 1 : -1) * (11 + branchIndex % 4 * 4) * stackOverlap
            : 0
      : 0;
    const pointOnRing = (ring: number, angle: number) => {
      const p = ringPointAtAngle(ring, angle);
      return offset ? { x: p.x + Math.cos(angle) * offset, y: p.y + Math.sin(angle) * offset * RING_RATIO } : p;
    };
    let activeRing = track.start.ring;
    let curAngle = slotAngle(track.start.slot);
    let pos = pointOnRing(activeRing, curAngle);
    let moveKind = 'step';
    let onRingStream = activeRing >= rule.lockedRings;

    for (const mv of track.moves) {
      const duration = mv.duration ?? 1;
      if (tNow >= mv.t && tNow <= mv.t + duration) {
        const u = (tNow - mv.t) / duration;
        moveKind = mv.kind;
        if ((mv.from.ring === mv.to.ring || stacked) && mv.from.ring >= rule.lockedRings) {
          // 同环顺滑弧线传导：阴阳逆行波严格逆时针倒跑，其余顺时针推进
          activeRing = mv.from.ring;
          const a0 = slotAngle(mv.from.slot);
          const a1 = slotAngle(mv.to.slot);
          let da: number;
          if (pulseRole === 'yinyang' || mv.kind === 'reverse') {
            da = -(((a0 - a1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
            if (Math.abs(da) < 0.001) da = -stepAngle;
          } else {
            da = ((a1 - a0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
            if (da < 0.001) da = stepAngle;
          }
          curAngle = a0 + da * u;
          pos = pointOnRing(activeRing, curAngle);
          onRingStream = true;
        } else if (mv.from.ring >= rule.lockedRings && mv.to.ring >= rule.lockedRings) {
          // 跨环平滑螺旋过渡（升维 / 逆流）
          const a0 = slotAngle(mv.from.slot);
          const a1 = slotAngle(mv.to.slot);
          let da = a1 - a0;
          if (da > Math.PI) da -= Math.PI * 2;
          if (da < -Math.PI) da += Math.PI * 2;
          const ease = u * u * (3 - 2 * u);
          const local0 = mv.from.ring - rule.lockedRings;
          const local1 = mv.to.ring - rule.lockedRings;
          const r0 = visibleRingRadius(local0);
          const r1 = visibleRingRadius(local1);
          const r = r0 + (r1 - r0) * ease;
          const a = a0 + da * ease;
          const lift0 = Math.sin(time * 1.4 + local0 * 0.7) * 3.2 - local0 * 5;
          const lift1 = Math.sin(time * 1.4 + local1 * 0.7) * 3.2 - local1 * 5;
          const hover = lift0 + (lift1 - lift0) * ease;
          pos = { x: RING_CX + Math.cos(a) * r, y: RING_CY + Math.sin(a) * r * RING_RATIO + hover };
          onRingStream = false;
        } else {
          const p0 = slotPos(mv.from.ring, mv.from.slot);
          const p1 = slotPos(mv.to.ring, mv.to.slot);
          const ease = u * u * (3 - 2 * u);
          pos = { x: p0.x + (p1.x - p0.x) * ease, y: p0.y + (p1.y - p0.y) * ease };
          onRingStream = false;
        }
        break;
      } else if (tNow > mv.t + duration) {
        activeRing = mv.to.ring;
        curAngle = slotAngle(mv.to.slot);
        pos = pointOnRing(activeRing, curAngle);
        onRingStream = activeRing >= rule.lockedRings;
      }
    }

    const rgb = stacked
      ? pulseRole === 'jindan'
        ? '255,212,56'
        : pulseRole === 'yinyang'
          ? '226,96,255'
          : branchIndex
            ? blendOrbitColor(branchIndex % 2 ? [121, 233, 255] : [222, 154, 255], [255, 105, 63], orbitHeat * 0.43)
            : orbitColor(orbitHeat)
      : moveKind === 'jump' || moveKind === 'ascend'
      ? '255,224,110'
      : moveKind === 'split'
        ? '108,242,255'
        : moveKind === 'reverse'
          ? '208,160,255'
          : speedNorm > 0.65
            ? '188,255,214'
            : '116,255,232';

    c.save();
    c.globalCompositeOperation = 'lighter';

    if (onRingStream) {
      // 沿环流光带（合并路径仅 3 次描边/束，丝滑 60fps 零卡顿）：起势短凝，加速后拉长成半环炽烈流光
      const arcSpan = (pulseRole === 'jindan' || pulseRole === 'yinyang' ? 0.95 : 0.58) + speedNorm * 2.15;
      const dirSign = pulseRole === 'yinyang' ? -1 : 1;
      const segs = 12;
      const pts: Pt[] = [];
      for (let i = 0; i <= segs; i++) {
        pts.push(pointOnRing(activeRing, curAngle - dirSign * arcSpan * (1 - i / segs)));
      }
      const tail = pts[0];
      const head = pts[pts.length - 1];
      c.lineCap = 'round';
      c.lineJoin = 'round';

      // 1. 外层宽幅渐变光晕
      const gOuter = c.createLinearGradient(tail.x, tail.y, head.x, head.y);
      gOuter.addColorStop(0, `rgba(${rgb}, 0)`);
      gOuter.addColorStop(1, `rgba(${rgb}, ${(0.28 + speedNorm * 0.16).toFixed(2)})`);
      c.strokeStyle = gOuter;
      c.lineWidth = 14 + speedNorm * 6;
      c.beginPath();
      pts.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y)));
      c.stroke();

      // 2. 中层主光流
      const gMid = c.createLinearGradient(tail.x, tail.y, head.x, head.y);
      gMid.addColorStop(0, `rgba(${rgb}, 0.04)`);
      gMid.addColorStop(0.6, `rgba(${rgb}, 0.65)`);
      gMid.addColorStop(1, `rgba(${rgb}, 0.98)`);
      c.strokeStyle = gMid;
      c.lineWidth = 4.5 + speedNorm * 2.5;
      c.beginPath();
      pts.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y)));
      c.stroke();

      // 3. 前端白炽流芯
      const coreStart = Math.floor(segs * 0.55);
      c.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      c.lineWidth = 2.4;
      c.beginPath();
      for (let i = coreStart; i <= segs; i++) {
        if (i === coreStart) c.moveTo(pts[i].x, pts[i].y);
        else c.lineTo(pts[i].x, pts[i].y);
      }
      c.stroke();
    } else {
      // 跨环螺旋光迹
      let tr = pb.trails.get(track.id);
      if (!tr) {
        tr = [];
        pb.trails.set(track.id, tr);
      }
      tr.push({ x: pos.x, y: pos.y });
      if (tr.length > 16) tr.shift();
      if (tr.length >= 2) {
        c.strokeStyle = `rgba(${rgb}, 0.92)`;
        c.lineWidth = 4.6;
        c.lineCap = 'round';
        c.shadowColor = `rgba(${rgb}, 1)`;
        c.shadowBlur = 16;
        c.beginPath();
        tr.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y)));
        c.stroke();
      }
    }

    // 流光首端耀点（紧贴轨道）
    const headR = 16 + speedNorm * 10;
    const g = c.createRadialGradient(pos.x, pos.y, 1.5, pos.x, pos.y, headR);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, `rgba(${rgb}, 0.95)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = g;
    c.beginPath();
    c.arc(pos.x, pos.y, headR, 0, Math.PI * 2);
    c.fill();
    c.restore();
    drawnPulses += 1;
  }
  c.restore();

  drawBufferedSeals(c);
}

function drawCallouts(c: CanvasRenderingContext2D): void {
  const ordered = [
    ...callouts.filter(item => item.style === 'num'),
    ...callouts.filter(item => item.style !== 'num'),
  ];
  for (const item of ordered) {
    const progress = 1 - item.life / item.max;
    const a = item.fadingOut ? Math.max(0, Math.min(1, item.life / 0.28)) : Math.min(1, (item.life / item.max) * 1.7);
    const pop = progress < 0.18 ? 0.7 + (progress / 0.18) * 0.55 : 1.08;

    c.save();
    c.globalAlpha = a;
    let drawX = item.x;
    let drawY = item.y;
    if (LAYOUT_MODE === 'portrait') {
      // 竖屏视野窄：飘字按实际宽高夹回场景内，避免贴边被裁或顶到上方提示条
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      const half = (c.measureText(item.text).width * pop) / 2 + 10;
      drawX = Math.max(half, Math.min(STAGE_W - half, item.x));
      drawY = Math.max(SCENE_TOP + fpx(item.size) * pop * 0.8, Math.min(STAGE_H - 20, item.y));
    }
    c.translate(drawX, drawY);
    c.scale(pop, pop);
    c.textAlign = 'center';

    if (item.style === 'split') {
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.strokeStyle = 'rgba(10,32,42,0.92)';
      c.lineWidth = 4;
      c.strokeText(item.text, 0, 0);
      c.fillStyle = '#92f8ff';
      c.fillText(item.text, 0, 0);
    } else if (item.style === 'jump') {
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.strokeStyle = '#ff9d1c';
      c.lineWidth = 4;
      c.shadowColor = '#ffe47c';
      c.strokeText(item.text, 0, 0);
      c.fillStyle = '#fff9d6';
      c.fillText(item.text, 0, 0);
    } else if (item.style === 'crit' || item.style === 'burst') {
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.strokeStyle = '#a81c08';
      c.lineWidth = 4.5;
      c.shadowColor = '#ff7238';
      c.strokeText(item.text, 0, 0);
      c.fillStyle = item.color;
      c.fillText(item.text, 0, 0);
    } else if (item.style === 'sword') {
      c.strokeStyle = 'rgba(128,255,232,0.85)';
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(-46, -6);
      c.lineTo(46, -12);
      c.stroke();
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.shadowColor = '#56ffe0';
      c.fillStyle = '#e6fffb';
      c.fillText(item.text, 0, 0);
    } else if (item.style === 'reverse') {
      c.font = `900 ${fpx(item.size)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.strokeStyle = '#4a1b7a';
      c.lineWidth = 3.5;
      c.shadowColor = '#c88cff';
      c.strokeText(item.text, 0, 0);
      c.fillStyle = '#f2dcff';
      c.fillText(item.text, 0, 0);
    } else {
      c.font = `500 ${fpx(20)}px "PingFang SC", "Microsoft YaHei", "SimHei", sans-serif`;
      c.strokeStyle = 'rgba(4,10,14,0.9)';
      c.lineWidth = 2.2;
      c.strokeText(item.text, 0, 0);
      c.fillStyle = '#ffffff';
      c.fillText(item.text, 0, 0);
    }
    c.restore();
  }
}

/** 主角后肩图层（横屏位于最前景；竖屏放到阵盘之后，让法阵浮在主角身前且阵眼不被遮挡） */
function drawHeroLayer(c: CanvasRenderingContext2D): void {
  // 独立主角图层（从原演武巨殿底图精抠出的后肩主角 hero_ots.webp，配合无主角底图零重叠）
  if (heroImg.complete && heroImg.naturalWidth > 0) {
    const breath = 1 + Math.sin(time * 1.6) * 0.006;
    const hd = HERO_DRAW;
    const pivotX = hd.pivotX;
    const pivotY = hd.pivotY;
    c.save();
    if (heroCastGlow > 0.05) {
      const glowRgb = heroCastTier >= 2 ? '255,222,126' : '112,252,226';
      const hg = c.createRadialGradient(hd.glowX, hd.glowY, 24, hd.glowX, hd.glowY, hd.glowR);
      hg.addColorStop(0, `rgba(${glowRgb}, ${(heroCastGlow * 0.52).toFixed(2)})`);
      hg.addColorStop(1, `rgba(${glowRgb}, 0)`);
      c.fillStyle = hg;
      c.beginPath();
      c.arc(hd.glowX, hd.glowY, hd.glowR, 0, Math.PI * 2);
      c.fill();
      if (heroCastTier === 3) {
        c.filter = `brightness(${(1 + heroCastGlow * 1.15).toFixed(2)})`;
      }
    }
    c.translate(pivotX, pivotY);
    c.scale(breath, breath);
    c.translate(-pivotX, -pivotY);
    // 裁切矩形按 1600×900 设计稿给出，按素材实际分辨率换算，换高清/压缩素材都不会错位
    const ks = heroImg.naturalWidth / 1600;
    c.drawImage(heroImg, hd.sx * ks, hd.sy * ks, hd.sw * ks, hd.sh * ks, hd.dx, hd.dy, hd.dw, hd.dh);
    c.restore();
  }
}

/** 场景底图：横屏原样铺满；竖屏按 cover 等比裁切，避免 16:9 底图被拉伸变形 */
function drawBackdrop(c: CanvasRenderingContext2D, img: HTMLImageElement): void {
  if (LAYOUT_MODE !== 'portrait') {
    c.drawImage(img, 0, 0, STAGE_W, STAGE_H);
    return;
  }
  const k = Math.max(STAGE_W / img.naturalWidth, STAGE_H / img.naturalHeight);
  const dw = img.naturalWidth * k;
  const dh = img.naturalHeight * k;
  // 横向偏左取景（底图多以左侧为主角站位），纵向居中
  c.drawImage(img, (STAGE_W - dw) * 0.42, (STAGE_H - dh) / 2, dw, dh);
}

export function render(): void {
  if (!ctx) return;
  const c = ctx;
  const st = getBattleState();
  const rule = currentRule();
  const retreat = !!st.stacked && (st.runStatus === 'REWARD' || st.runStatus === 'ASCENDED');

  reseedMotesIfLayoutChanged();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.save();
  // 竖屏：世界坐标整体放大绘制到 1080×H 画布
  if (WORLD_SCALE !== 1) c.scale(WORLD_SCALE, WORLD_SCALE);
  if (!retreat && shake > 0.2) c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

  const cx = ZOOM_PIVOT.x;
  const cy = ZOOM_PIVOT.y;
  c.translate(cx + st.camera.panX, cy);
  c.scale(st.camera.zoom, st.camera.zoom);
  c.translate(-cx, -cy);

  const background = retreat ? retreatBackground : realmBackgrounds[rule.realmIndex];
  if (retreat) {
    c.fillStyle = '#122d32';
    c.fillRect(0, 0, STAGE_W, STAGE_H);
  }
  if (background.complete && background.naturalWidth > 0) {
    drawBackdrop(c, background);
  }
  c.fillStyle = retreat ? 'rgba(8, 28, 33, 0.36)' : 'rgba(10, 18, 24, 0.22)';
  c.fillRect(0, 0, STAGE_W, STAGE_H);

  const foeImg = foeImgs[rule.foeArt];
  if (!retreat && foeImg && foeImg.complete && foeImg.naturalWidth > 0) {
    const fw = foeImg.naturalWidth * FOE_SCALE;
    const fh = foeImg.naturalHeight * FOE_SCALE;
    const auraR = 118 * (FOE_SCALE / 0.4);
    const aura = c.createRadialGradient(FOE_POS.x, FOE_POS.y, 12, FOE_POS.x, FOE_POS.y, auraR);
    aura.addColorStop(0, 'rgba(215, 28, 38, 0.48)');
    aura.addColorStop(0.6, 'rgba(130, 12, 24, 0.22)');
    aura.addColorStop(1, 'rgba(130, 12, 24, 0)');
    c.fillStyle = aura;
    c.beginPath();
    c.arc(FOE_POS.x, FOE_POS.y, auraR, 0, Math.PI * 2);
    c.fill();

    c.save();
    if (foeHit > 0.15) c.filter = `brightness(${1 + foeHit * 1.4}) hue-rotate(${rule.foeHue}deg)`;
    else if (rule.foeHue) c.filter = `hue-rotate(${rule.foeHue}deg)`;
    c.drawImage(foeImg, FOE_POS.x - fw / 2 + foeHit * 16, FOE_POS.y - fh * 0.56 + Math.sin(time * 2) * 4, fw, fh);
    c.restore();

    // 对称魔修同步蓄势魔环（ORBIT 期实时飙升魔威，同屏竞速对峙）
    if (st.playback && (st.playback.phase === 'FOE_CLIMAX' || st.playback.phase === 'FOE_SALVO')) {
      c.save();
      const pulse = 1 + Math.sin(time * 8) * 0.08;
      c.translate(FOE_POS.x, FOE_POS.y + 10);
      c.strokeStyle = 'rgba(255, 86, 78, 0.85)';
      c.lineWidth = 3;
      c.setLineDash([12, 8]);
      c.beginPath();
      const ringK = FOE_SCALE / 0.4;
      c.ellipse(0, 0, 96 * pulse * ringK, 34 * pulse * ringK, 0, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.font = `700 ${fpx(18)}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      c.fillStyle = '#ffaba0';
      c.textAlign = 'center';
      c.shadowColor = 'rgba(0,0,0,0.95)';
      c.shadowBlur = 10;
      c.fillText(`魔威蓄势 ${formatQi(st.playback.foeShownPower)}`, 0, -96 * (FOE_SCALE / 0.4) - 8);
      c.restore();
    }
  }

  if (LAYOUT_MODE === 'portrait' && !retreat) drawHeroLayer(c);

  // 法阵从主角身前升起/展开动效（仅运转瞬间播放 0.38s）
  const riseActive = !retreat && riseTimer > 0;
  const riseU = riseActive ? 1 - riseTimer / RISE_DURATION : 1;
  const riseEase = 1 - Math.pow(1 - riseU, 3);
  c.save();
  if (riseActive) {
    c.globalAlpha = Math.max(0.05, riseEase);
    const ox = HERO_ANCHOR.x + (RING_CX - HERO_ANCHOR.x) * riseEase;
    const oy = HERO_ANCHOR.y + (RING_CY - HERO_ANCHOR.y) * riseEase;
    c.translate(ox, oy);
    c.scale(Math.max(0.08, riseEase), Math.max(0.08, riseEase));
    c.translate(-RING_CX, -RING_CY);
  }
  // 青金气机丝：常驻连接主角剑诀锚点与阵心，而非仅在运转瞬间才出现。
  // 布阵静候时转为低调的呼吸气息，运转/升起时转明亮粗壮——确保阵盘在任何时刻
  // 视觉上都「从主角身前引出」，不会变成一个与主角构图无关的悬浮装饰。
  if (!retreat) {
    const active = riseActive || !!st.playback;
    const restPulse = 0.4 + Math.sin(time * 1.1) * 0.12;
    const headAlpha = active ? 0.72 : restPulse;
    const tailAlpha = active ? 0.18 : restPulse * 0.55;
    const tetherG = c.createLinearGradient(HERO_ANCHOR.x, HERO_ANCHOR.y, RING_CX, RING_CY);
    tetherG.addColorStop(0, `rgba(134, 255, 232, ${headAlpha.toFixed(2)})`);
    tetherG.addColorStop(1, `rgba(255, 222, 126, ${tailAlpha.toFixed(2)})`);
    c.strokeStyle = tetherG;
    c.lineWidth = active ? 2.4 : 1.8;
    c.beginPath();
    c.moveTo(HERO_ANCHOR.x, HERO_ANCHOR.y);
    c.quadraticCurveTo((HERO_ANCHOR.x + RING_CX) * 0.5, HERO_ANCHOR.y - 42, RING_CX - BASE_R, RING_CY);
    c.stroke();
  }
  drawFloatingStarRings(c);
  drawCondensedCore(c);
  if (!st.stacked) drawPreviewPaths(c);

  for (const bm of retreat ? [] : beams) {
    const a = Math.max(0, bm.life / bm.max);
    c.save();
    const g = c.createLinearGradient(bm.x, bm.y, bm.x, bm.y - 160);
    g.addColorStop(0, `rgba(${bm.rgb}, ${(a * 0.85).toFixed(2)})`);
    g.addColorStop(1, `rgba(${bm.rgb}, 0)`);
    c.fillStyle = g;
    c.fillRect(bm.x - 14 * a, bm.y - 160, 28 * a, 160);
    c.restore();
  }

  const nodes: { r: number; s: number; y: number; node: DaoRhyme | null }[] = [];
  if (st.stacked) {
    const activeRing = st.playback ? st.playback.activeAnimRing : st.stacked.layer;
    if (!st.playback) {
      drawNetworkEdges(c, st.stacked.trace.edges, 0.65);
      const art = st.stacked.inspectedArt ?? st.stacked.selectedArt;
      if (art) drawDaoArtPath(c, artPath(st.stacked.trace, art.suit), SUITS[art.suit].color);
      for (const [ring, track] of st.board.entries()) {
        if (ring === activeRing) continue;
        for (const [slot, rune] of track.slots.entries()) {
          const idx = ring * SLOTS_PER_RING + slot;
          const isHover = st.hoveredSlot?.ring === ring && st.hoveredSlot?.slot === slot;
          drawStackedEyeSymbol(c, ring, slot, rune, false, isHover, st.stacked.mutatedNodes.has(idx));
        }
      }
    }
    // 聚焦环（滚轮切换时）放大显示纯几何符号，不再使用旧云朵/闪电图形
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const idx = activeRing * SLOTS_PER_RING + s;
      const isHover = st.hoveredSlot?.ring === activeRing && st.hoveredSlot?.slot === s;
      drawStackedEyeSymbol(c, activeRing, s, st.board[activeRing].slots[s], true, isHover, st.stacked.mutatedNodes.has(idx));
    }
    drawHoveredEyeTooltip(c);
  } else {
    for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
      for (let s = 0; s < SLOTS_PER_RING; s++) nodes.push({ r, s, y: slotPos(r, s).y, node: st.board[r].slots[s] });
    }
    nodes.sort((a, b) => a.y - b.y);
    for (const n of nodes) drawStarNode(c, n.r, n.s, n.node);
  }
  c.restore();

  if (retreat) {
    c.restore();
    return;
  }
  drawActivePulses(c);
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const spark of orbitSparks) {
    c.globalAlpha = Math.min(1, spark.life * 3.3);
    c.strokeStyle = spark.color;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(spark.x, spark.y);
    c.lineTo(spark.x - spark.vx * 0.027, spark.y - spark.vy * 0.027);
    c.stroke();
  }
  c.restore();
  for (const w of ripples) {
    const a = Math.max(0, w.life / w.max);
    c.save();
    c.strokeStyle = `rgba(${w.rgb}, ${a.toFixed(3)})`;
    c.lineWidth = 2.6 * a + 1;
    c.beginPath();
    c.ellipse(w.x, w.y, w.r, w.r * RING_RATIO, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  for (const v of volleys) {
    if (v.trail.length < 2) continue;
    c.save();
    c.strokeStyle = `rgba(${v.rgb}, 0.92)`;
    c.lineWidth = v.kind === 'sword' ? 3.8 : 7.5;
    c.lineCap = 'round';
    c.shadowColor = `rgba(${v.rgb}, 1)`;
    c.shadowBlur = 16;
    c.beginPath();
    v.trail.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y)));
    c.stroke();
    const head = v.trail[v.trail.length - 1];
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(head.x, head.y, v.kind === 'sword' ? 4.2 : 8, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  // 三阶物理对撞：金丹弹射金光 & 神念周天坍缩全盘连线
  for (const ray of retreat ? [] : colliderRays) {
    const a = Math.max(0, ray.life / ray.max);
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = a;
    c.strokeStyle = ray.color;
    c.shadowColor = ray.color;
    c.shadowBlur = 14;
    c.lineWidth = ray.width * (0.6 + 0.6 * a);
    c.beginPath();
    c.moveTo(ray.x0, ray.y0);
    c.lineTo(ray.x1, ray.y1);
    c.stroke();
    c.restore();
  }
  // 元婴阴阳和合 / 周天坍缩：旋转太极双环爆裂
  for (const tb of retreat ? [] : taijiBursts) {
    const u = 1 - Math.max(0, tb.life / tb.max);
    const a = Math.max(0, tb.life / tb.max);
    const r = 18 + tb.maxR * Math.pow(u, 0.55);
    c.save();
    c.translate(tb.x, tb.y);
    c.rotate(u * Math.PI * 2.2);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = a;
    c.strokeStyle = '#ffd866';
    c.lineWidth = 3.5;
    c.beginPath();
    c.arc(0, 0, r * 0.65, 0, Math.PI);
    c.stroke();
    c.strokeStyle = '#e066ff';
    c.beginPath();
    c.arc(0, 0, r * 0.65, Math.PI, Math.PI * 2);
    c.stroke();
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  for (const b of bolts) {
    const a = Math.max(0, b.life / b.max);
    c.save();
    c.strokeStyle = `rgba(${b.rgb}, ${a.toFixed(3)})`;
    c.lineWidth = 4.2;
    c.shadowColor = `rgba(${b.rgb}, 1)`;
    c.shadowBlur = 18;
    c.beginPath();
    b.pts.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt.x, pt.y) : c.lineTo(pt.x, pt.y)));
    c.stroke();
    c.restore();
  }

  if (LAYOUT_MODE !== 'portrait') drawHeroLayer(c);

  drawCallouts(c);
  if (screenFlash > 0.02) {
    c.fillStyle = `rgba(255, 252, 240, ${(screenFlash * 0.38).toFixed(3)})`;
    c.fillRect(0, 0, STAGE_W, STAGE_H);
  }
  for (const m of motes) {
    const a = 0.22 + 0.35 * Math.sin(time * 2 + m.p);
    c.fillStyle = `rgba(${m.rgb},${a.toFixed(3)})`;
    c.beginPath();
    c.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}
