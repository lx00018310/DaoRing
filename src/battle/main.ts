// ============================================================
// DaoRing · 青竹星轨五重进阶十二关主控制器
// 境界与关卡规则（一环即一关，每环 9 个道韵位，共 12 关）：
//   1. 炼气（第 1 关）：1 环（9 位）
//   2. 筑基（第 2–3 关）：炼气环 + 2 环（共 27 位）
//   3. 金丹（第 4–6 关）：筑基凝聚为「金丹」（不可更改）+ 3 环（共 27 位）
//   4. 元婴（第 7–9 关）：金丹凝聚为「元婴」（不可更改）+ 3 环（共 27 位）
//   5. 化神（第 10–12 关）：元婴凝聚为「神念」（不可更改）+ 3 环（共 27 位）
// 通关第 12 关即成仙，真气耗尽即陨落。
// ============================================================
import { sound } from '../audio';
import { BOARD, createDao } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, RingTrack } from '../types';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, formatQi, shortName } from './daoVisual';
import { FOE_ART_FILES, FOE_CUTIN_FILES, FOE_CUTIN_STYLE, type FoeArt } from './foes';
import { sfx } from './sfx';
import { buildTimeline, pulseStateAt, type Beat, type Timeline } from './timeline';
import {
  SLOTS_PER_RING,
  TOTAL_STAGES,
  createOpeningHand,
  createTwelveRingBoard,
  generateStageRewards,
  getStageRule,
  isRingLocked,
  nextStageUid,
  type RewardChoice,
} from './twelveStages';

const STAGE_W = 1600;
const STAGE_H = 900;
const RUNES = '乾坤震巽坎离艮兑太虚周天剑气分光升维破妄归宗无极青竹雷劫'.split('');

interface SlotRef {
  ring: number;
  slot: number;
}

interface Pt {
  x: number;
  y: number;
}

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

const RING_CX = 795;
const RING_CY = 576;
const RING_RATIO = 0.35;
const BASE_R = 132;
const RING_GAP = 94;
const FOE_POS: Pt = { x: 1095, y: 312 };

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('cv');
const ctx = canvas.getContext('2d')!;
const handEl = $('hand');
const hintEl = $('hint');
const toastEl = $('toast');
const totalEl = $('total-qi');
const baseEl = $('calc-base');
const multEl = $('calc-mult');
const modalEl = $('modal');
const btnRun = $<HTMLButtonElement>('btn-run');
const btnFuse = $<HTMLButtonElement>('btn-fuse');
const jumpSelect = $<HTMLSelectElement>('jump-stage');

function fitStage(): void {
  const s = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stageEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
}
fitStage();
window.addEventListener('resize', fitStage);

/** 与星轨阵中法器意象 1:1 完全一致的底部道韵 SVG 图标 */
function artifactSvg(configId: string): string {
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

const bgImg = new Image();
bgImg.src = 'assets/battle/bg_martial_plaza_ots.webp';
const foeImgs: Record<FoeArt, HTMLImageElement> = {
  elder: loadImg(`assets/battle/${FOE_ART_FILES.elder}`),
  corpse: loadImg(`assets/battle/${FOE_ART_FILES.corpse}`),
  lord: loadImg(`assets/battle/${FOE_ART_FILES.lord}`),
  bone: loadImg(`assets/battle/${FOE_ART_FILES.bone}`),
  god: loadImg(`assets/battle/${FOE_ART_FILES.god}`),
};
function loadImg(src: string): HTMLImageElement {
  const i = new Image();
  i.src = src;
  return i;
}

// ---------------- 对局状态（五重进阶 · 十二关） ----------------
let stageIndex = 0; // 0..11
let qi = 100;
let maxQi = 100;
let maxSingleQi = 0;
let runStatus: 'PLAYING' | 'REWARD' | 'ASCENDED' | 'FALLEN' = 'PLAYING';
let board: RingTrack[] = [];
let hand: DaoRhyme[] = [];
let selectedCardUid: string | null = null;
let hoveredSlot: SlotRef | null = null;
let inspectedSlot: SlotRef | null = null;

let camZoom = 1.0;
let targetZoom = 1.0;
let camPanX = 0;
let targetPanX = 0;
let isZoomedIn = false;

interface Playback {
  timeline: Timeline;
  clock: number;
  beatIdx: number;
  shownQi: number;
  baseQi: number;
  mult: number;
  done: boolean;
  holdTimer: number;
  trails: Map<string, Pt[]>;
  triggeredNodes: Set<string>;
}
let playback: Playback | null = null;

const nodeFlash = new Map<string, number>();
const emptyConduitSpark = new Map<string, number>();
let corePulse = 0;
let time = 0;
let foeHit = 0;
let shake = 0;
let toastTimer = 0;

const callouts: FloatCallout[] = [];
const volleys: SwordVolley[] = [];
const ripples: PulseRipple[] = [];
const bolts: Lightning[] = [];
const beams: AscendBeam[] = [];
const motes = Array.from({ length: 48 }, (_, i) => ({
  x: Math.random() * STAGE_W,
  y: Math.random() * STAGE_H,
  vx: (Math.random() - 0.5) * 16,
  vy: -12 - Math.random() * 18,
  r: 1.4 + Math.random() * 2.4,
  p: i * 0.6,
  rgb: i % 3 === 0 ? '255,222,126' : '118,255,232',
}));

const slotKey = (ring: number, slot: number): string => `${ring}:${slot}`;
const currentRule = () => getStageRule(stageIndex);

function toast(msg: string, ms = 2500): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

function setHint(html: string): void {
  hintEl.innerHTML = html;
}

function visibleRingRadius(localIdx: number): number {
  return BASE_R + RING_GAP * localIdx;
}

function slotAngle(slot: number): number {
  return Math.PI + (slot * Math.PI * 2) / SLOTS_PER_RING;
}

function slotPos(ring: number, slot: number): Pt {
  const rule = currentRule();
  if (ring < rule.lockedRings) {
    return { x: RING_CX, y: RING_CY - 8 };
  }
  const localIdx = ring - rule.lockedRings;
  const r = visibleRingRadius(localIdx);
  const a = slotAngle(slot);
  const hoverLift = Math.sin(time * 1.4 + localIdx * 0.7) * 3.2 - localIdx * 5;
  return {
    x: RING_CX + Math.cos(a) * r,
    y: RING_CY + Math.sin(a) * r * RING_RATIO + hoverLift,
  };
}

function startNewRun(): void {
  stageIndex = 0;
  maxQi = 100;
  qi = 100;
  maxSingleQi = 0;
  runStatus = 'PLAYING';
  board = createTwelveRingBoard(1);
  hand = createOpeningHand();
  selectedCardUid = null;
  inspectedSlot = null;
  playback = null;
  nodeFlash.clear();
  emptyConduitSpark.clear();
  modalEl.hidden = true;
  jumpSelect.value = '0';
  updateHud(10, 1.0, 0);
  renderHand();
  setHint('第 1 关·炼气开脉（1 环 9 位）：选下方道韵布阵，空位默认可传导，点「周天」破障！');
}

/** 快捷跳关预览：自动按该关境界填充已凝聚核心 + 合理手牌，方便直接验证金丹/元婴/神念 */
function jumpToStagePreview(targetIdx: number): void {
  if (playback) return;
  stageIndex = Math.max(0, Math.min(TOTAL_STAGES - 1, targetIdx));
  const rule = currentRule();
  maxQi = 100 + rule.realmIndex * 90;
  qi = maxQi;
  runStatus = 'PLAYING';
  board = createTwelveRingBoard(rule.unlockedRings);

  const put = (r: number, s: number, id: string, lv: number) => {
    if (r < rule.unlockedRings) board[r].slots[s] = createDao(id, Math.min(5, lv), nextStageUid('pre'));
  };

  // 已锁定凝聚的核心环（金丹/元婴/神念）自动预填底蕴道韵
  for (let r = 0; r < rule.lockedRings; r++) {
    const lv = Math.min(5, 1 + Math.floor(r / 2));
    put(r, 0, 'dao_gather', lv);
    put(r, 2, 'dao_chain', lv);
    put(r, 4, 'dao_jump', lv);
    put(r, 6, 'dao_crit', lv);
  }
  // 当前活跃环放几枚起始道韵，其余留空方便你亲手体验布阵
  const top = rule.unlockedRings - 1;
  const lv = Math.min(5, 1 + rule.realmIndex);
  put(top, 0, 'dao_gather', lv);
  put(top, 2, 'dao_chain', lv);
  put(top, 5, 'dao_sword', lv);

  hand = [
    createDao('dao_gather', lv, nextStageUid('h')),
    createDao('dao_chain', lv, nextStageUid('h')),
    createDao('dao_jump', lv, nextStageUid('h')),
    createDao('dao_crit', lv, nextStageUid('h')),
    createDao('dao_resonance', lv, nextStageUid('h')),
    createDao('dao_reverse', lv, nextStageUid('h')),
    createDao('dao_sword', lv, nextStageUid('h')),
    createDao('dao_burst', lv, nextStageUid('h')),
  ];

  selectedCardUid = null;
  inspectedSlot = null;
  modalEl.hidden = true;
  jumpSelect.value = String(stageIndex);
  updateHud(10, 1.0, 0);
  renderHand();
  if (rule.coreName) {
    toast(`已切至第 ${rule.stageNumber} 关：前 ${rule.lockedRings} 环已凝聚为「${rule.coreName}」（不可更改）`);
  }
}

function findTripleFusion(): { configId: string; level: number; uids: string[] } | null {
  const groups = new Map<string, DaoRhyme[]>();
  for (const c of hand) {
    if (c.level >= 5) continue;
    const key = `${c.configId}@${c.level}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  for (const list of groups.values()) {
    if (list.length >= 3) {
      return { configId: list[0].configId, level: list[0].level, uids: list.slice(0, 3).map((c) => c.uid) };
    }
  }
  return null;
}

function updateHud(base: number, mult: number, total: number): void {
  const rule = currentRule();
  $('stage-title').textContent = `第 ${rule.stageNumber} 关 · ${rule.stageTitle}`;
  const coreBadge = $('core-badge');
  if (rule.coreName) {
    coreBadge.textContent = `${rule.coreName}已凝（锁 ${rule.lockedRings} 环）`;
  } else {
    coreBadge.textContent = `${rule.realmName} · ${rule.activeRingCount} 环`;
  }

  const qiPct = Math.max(0, Math.min(100, (qi / Math.max(1, maxQi)) * 100));
  $('qi-fill').style.width = `${qiPct.toFixed(1)}%`;
  $('qi-txt').textContent = `${qi}/${maxQi}`;
  $('cost-txt').textContent = `耗气 ${rule.turnCost}`;

  $('foe-name').textContent = rule.foeName;
  $('th-txt').textContent = `破障 ${formatQi(rule.threshold)}`;
  const foePct = Math.max(0, Math.min(100, (1 - total / Math.max(1, rule.threshold)) * 100));
  $('foe-fill').style.width = `${foePct.toFixed(1)}%`;

  baseEl.textContent = formatQi(base);
  multEl.textContent = `×${mult.toFixed(2)}`;
  totalEl.textContent = formatQi(total);

  const activeSlots = rule.activeRingCount * SLOTS_PER_RING;
  $('window-tip').textContent = rule.coreName
    ? `「${rule.coreName}」不可更改（自动供能）+ 活跃 ${rule.activeRingCount} 环（${activeSlots} 位）· 共 12 关`
    : `当前活跃 ${rule.activeRingCount} 环（${activeSlots} 个道韵位）· 通关 12 关即成仙`;

  btnRun.disabled = !!playback || runStatus !== 'PLAYING';
  btnFuse.disabled = !!playback || runStatus !== 'PLAYING' || !findTripleFusion();
}

function renderHand(): void {
  if (hand.length === 0) {
    handEl.innerHTML = '<span style="font-size:13px;color:#9cc4c0;padding:0 12px;">手牌已空 · 可点击阵中道韵收回，或直接运转周天</span>';
    updateHud(Number(baseEl.textContent) || 10, 1.0, 0);
    return;
  }
  handEl.replaceChildren(
    ...hand.map((card) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `orb-card${card.uid === selectedCardUid ? ' sel' : ''}`;
      b.style.setProperty('--c-rgb', CATEGORY_RGB[card.category]);
      b.style.setProperty('--c-hex', CATEGORY_HEX[card.category]);
      b.innerHTML = `
        <span class="art-icon-wrap">${artifactSvg(card.configId)}</span>
        <span class="lv">${ROMAN[card.level] ?? card.level}</span>
        <span class="nm">${shortName(card)}</span>
      `;
      b.title = `${card.name} ${ROMAN[card.level]}阶：${card.description}`;
      b.onclick = () => {
        if (playback || runStatus !== 'PLAYING') return;
        sfx.unlock();
        if (selectedCardUid === card.uid) {
          selectedCardUid = null;
          setHint('已取消选中。点阵中已放道韵可收回手牌，点「周天」破障。');
        } else {
          selectedCardUid = card.uid;
          inspectedSlot = null;
          sfx.chime(1);
          setHint(`已执 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b>（${card.description}）· 悬停活跃星位看上下游流路，点击布入。`);
        }
        renderHand();
      };
      return b;
    }),
  );
  btnFuse.disabled = !!playback || runStatus !== 'PLAYING' || !findTripleFusion();
}

// ---------------- 上下游路径推演 ----------------
interface PathLink {
  from: SlotRef;
  to: SlotRef;
  kind: 'upstream' | 'step' | 'split' | 'jump' | 'reverse' | 'release';
  label: string;
}

function getSlotPaths(ref: SlotRef, previewCard: DaoRhyme | null): PathLink[] {
  const rule = currentRule();
  const out: PathLink[] = [];
  const { ring, slot } = ref;
  const n = SLOTS_PER_RING;
  const prevSlot = (slot - 1 + n) % n;
  const nextSlot = (slot + 1) % n;

  out.push({ from: { ring, slot: prevSlot }, to: ref, kind: 'upstream', label: '上游来气' });
  if (ring > 0) {
    const innerNode = board[ring - 1].slots[slot];
    if (innerNode?.configId === 'dao_jump' || ring === rule.lockedRings) {
      out.push({
        from: { ring: ring - 1, slot },
        to: ref,
        kind: 'upstream',
        label: ring === rule.lockedRings && rule.coreName ? `${rule.coreName}供能汇入` : '内环升维汇入',
      });
    }
  }

  const card = previewCard ?? board[ring].slots[slot];
  if (!card) {
    out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'step', label: '默认顺环传导' });
    return out;
  }

  if (card.configId === 'dao_jump') {
    if (ring + 1 < rule.unlockedRings) {
      out.push({ from: ref, to: { ring: ring + 1, slot }, kind: 'jump', label: '升维跃迁外环' });
    } else {
      out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'step', label: '顶环顺传' });
    }
  } else if (card.configId === 'dao_chain') {
    out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'split', label: '分光主束' });
    out.push({ from: ref, to: { ring, slot: (slot + 2) % n }, kind: 'split', label: '分光扩散' });
  } else if (card.configId === 'dao_reverse') {
    out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'step', label: '顺环传导' });
    if (ring > 0) {
      out.push({ from: ref, to: { ring: ring - 1, slot }, kind: 'reverse', label: '概率倒灌' });
    }
  } else if (card.category === 'RELEASE') {
    out.push({ from: ref, to: ref, kind: 'release', label: `${shortName(card)} · 斩魔` });
  } else {
    out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'step', label: '增幅顺传' });
  }
  return out;
}

// ---------------- 周天运转 & 过关/成仙/陨落判定 ----------------
function runZhouTian(): void {
  if (playback || runStatus !== 'PLAYING') return;
  sfx.unlock();
  const rule = currentRule();
  qi = Math.max(0, qi - rule.turnCost);

  selectedCardUid = null;
  inspectedSlot = null;
  renderHand();
  setZoom(false);

  const sim = simulateBoardTick(board, Math.random, { relics: [] });
  const timeline = buildTimeline(sim.logs, BOARD.initialBaseQi, BOARD.initialMultiplier);
  playback = {
    timeline,
    clock: 0,
    beatIdx: 0,
    shownQi: 0,
    baseQi: BOARD.initialBaseQi,
    mult: BOARD.initialMultiplier,
    done: false,
    holdTimer: 0,
    trails: new Map(),
    triggeredNodes: new Set(),
  };
  nodeFlash.clear();
  emptyConduitSpark.clear();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  setHint('周天极速运转中：未触发道韵暗态，命中瞬间高亮点爆！');
  sfx.chime(2);
}

function finishTurnResolution(totalQi: number): void {
  const rule = currentRule();
  if (totalQi > maxSingleQi) maxSingleQi = totalQi;

  if (totalQi >= rule.threshold) {
    // 过关！
    sfx.win();
    if (stageIndex >= TOTAL_STAGES - 1) {
      runStatus = 'ASCENDED';
      openEndModal(true);
    } else {
      runStatus = 'REWARD';
      openRewardModal();
    }
  } else {
    // 未能破障：触发对手 21:9 漫画镜头特写 + 魔焰血雷反击！
    void playFoeCounterCutIn(rule, totalQi);
  }
}

function openRewardModal(): void {
  const nextRule = getStageRule(stageIndex + 1);
  const choices: RewardChoice[] = generateStageRewards(stageIndex + 1, Math.random);

  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>破障过关 · 解锁第 ${nextRule.stageNumber} 环</h2>
      <div style="font-size:14px;color:#a8d0cc;">
        下一关：<b>${nextRule.stageTitle}</b> · 破障阈值 <b>${formatQi(nextRule.threshold)}</b> · 解锁新环 <b>9 个道韵位</b>
      </div>
      ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}
      <div class="rew-grid" id="rew-grid"></div>
    </div>
  `;

  const grid = modalEl.querySelector('#rew-grid')!;
  grid.replaceChildren(
    ...choices.map((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rew-card';
      btn.innerHTML = `
        <h3>${ch.title}</h3>
        <p>${ch.desc} · 调息回真气 +${ch.qiHeal}</p>
        <div class="rew-icons">
          ${ch.daos.map((d) => `<span class="rew-tag" style="color:${CATEGORY_HEX[d.category]}">${shortName(d)} ${ROMAN[d.level]}</span>`).join('')}
        </div>
      `;
      btn.onclick = () => {
        sfx.chime(4);
        hand.push(...ch.daos);
        stageIndex += 1;
        const nr = currentRule();
        // 解锁新一环（一环即一关）
        board[nr.unlockedRings - 1].unlocked = true;
        maxQi = Math.max(maxQi, 100 + nr.realmIndex * 90);
        qi = Math.min(maxQi, qi + ch.qiHeal);
        runStatus = 'PLAYING';
        modalEl.hidden = true;
        jumpSelect.value = String(stageIndex);
        updateHud(10, 1.0, 0);
        renderHand();
        toast(nr.condenseNotice ?? `已解锁第 ${nr.stageNumber} 环（+9 道韵位）`, 3200);
      };
      return btn;
    }),
  );
  modalEl.hidden = false;
}

function openEndModal(ascended: boolean): void {
  const rule = currentRule();
  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>${ascended ? '十二重周天圆满 · 飞升成仙' : '真气枯竭 · 道途陨落'}</h2>
      <p style="font-size:15px;line-height:1.85;color:#d6efec;">
        ${ascended ? '历经炼气、筑基、金丹、元婴、化神五重进阶，终破第 12 关天劫古魔，白日飞升！' : `止步于第 ${rule.stageNumber} 关（${rule.stageTitle}），兵解重修以图来世。`}<br/>
        最高单次周天产气：<b style="color:#ffe494">${formatQi(maxSingleQi)}</b>
      </p>
      <button type="button" class="primary-btn" id="btn-again">再修一世</button>
    </div>
  `;
  modalEl.querySelector('#btn-again')!.addEventListener('click', startNewRun);
  modalEl.hidden = false;
}

function extractNumericOnly(raw: string): string | null {
  const m = raw.match(/([+×x]\s*\d+(?:\.\d+)?[万亿%]?)/i);
  if (m) return m[1].replace(/\s+/g, '').replace(/^x/i, '×');
  return null;
}

function onBeat(beat: Beat): void {
  const rule = currentRule();
  const key = slotKey(beat.at.ring, beat.at.slot);
  const isLocked = beat.at.ring < rule.lockedRings;
  const p = slotPos(beat.at.ring, beat.at.slot);

  if (playback) playback.triggeredNodes.add(key);
  if (isLocked) corePulse = 1.0;
  else nodeFlash.set(key, 1.0);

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
    expire: '140,164,168',
  };

  ripples.push({
    x: p.x,
    y: p.y,
    r: 12,
    maxR: beat.kind === 'release' ? 115 : 68,
    life: 0.36,
    max: 0.36,
    rgb: rgbMap[beat.kind],
  });

  if (beat.kind === 'split') {
    sfx.chime(3);
    callouts.push({ x: p.x, y: p.y - 44, vy: 56, text: '分光!', color: '#78f2ff', size: 30, style: 'split', life: 0.95, max: 0.95 });
  } else if (beat.kind === 'jump') {
    sfx.chime(5);
    beams.push({ x: p.x, y: p.y, life: 0.42, max: 0.42, rgb: '255,224,108' });
    callouts.push({ x: p.x, y: p.y - 46, vy: 64, text: '升维!', color: '#ffe47c', size: 32, style: 'jump', life: 0.95, max: 0.95 });
    const num = extractNumericOnly(beat.text);
    if (num) callouts.push({ x: p.x + 26, y: p.y - 26, vy: 46, text: num, color: '#98ffe8', size: 22, style: 'num', life: 0.85, max: 0.85 });
  } else if (beat.kind === 'reverse') {
    sfx.chime(4);
    callouts.push({ x: p.x, y: p.y - 44, vy: 52, text: '逆流!', color: '#d4a6ff', size: 30, style: 'reverse', life: 0.95, max: 0.95 });
  } else if (beat.kind === 'crit') {
    sfx.chime(4);
    shake = Math.max(shake, 5);
    const num = extractNumericOnly(beat.text) ?? '×2';
    callouts.push({ x: p.x, y: p.y - 48, vy: 60, text: `暴击 ${num}`, color: '#ffd86b', size: 32, style: 'crit', life: 1.0, max: 1.0 });
  } else if (beat.kind === 'release') {
    const isSword = (beat.releaseName ?? '').includes('剑');
    const qiText = beat.qi ? `+${formatQi(beat.qi)}` : extractNumericOnly(beat.text) ?? '';
    callouts.push({
      x: p.x,
      y: p.y - 54,
      vy: 64,
      text: isSword ? '万剑!' : '灵爆!',
      color: isSword ? '#84ffe8' : '#ff9a68',
      size: 34,
      style: isSword ? 'sword' : 'burst',
      life: 1.05,
      max: 1.05,
    });
    if (qiText) callouts.push({ x: p.x, y: p.y - 24, vy: 50, text: qiText, color: '#ffe89a', size: 30, style: 'num', life: 1.05, max: 1.05 });

    if (isSword) {
      sfx.sword();
      for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const arcSpread = (160 + i * 38) * side;
        volleys.push({
          x0: p.x + (Math.random() - 0.5) * 32,
          y0: p.y - 22,
          cx1: p.x + arcSpread * 0.75,
          cy1: p.y - 140 - Math.random() * 90,
          cx2: FOE_POS.x + arcSpread * 0.85,
          cy2: FOE_POS.y - 80 + (Math.random() - 0.5) * 90,
          x1: FOE_POS.x + (Math.random() - 0.5) * 44,
          y1: FOE_POS.y + (Math.random() - 0.5) * 44,
          t: -i * 0.03,
          dur: 0.36,
          kind: 'sword',
          rgb: i % 3 === 0 ? '255,226,132' : '110,255,232',
          trail: [],
        });
      }
    } else {
      sfx.thunder();
      volleys.push({
        x0: p.x,
        y0: p.y - 22,
        cx1: (p.x + FOE_POS.x) * 0.5 - 80,
        cy1: p.y - 210,
        cx2: FOE_POS.x + 60,
        cy2: FOE_POS.y - 140,
        x1: FOE_POS.x,
        y1: FOE_POS.y,
        t: 0,
        dur: 0.32,
        kind: 'burst',
        rgb: '255,154,84',
        trail: [],
      });
      bolts.push(makeBolt(FOE_POS.x + (Math.random() - 0.5) * 60, 20, FOE_POS.x, FOE_POS.y + 30, '255,204,104'));
    }

    if (playback && beat.qi) {
      playback.shownQi += beat.qi;
      foeHit = 1.0;
      shake = Math.max(shake, beat.qi >= 200 ? 12 : 6);
    }
  } else {
    sfx.chime(1);
    const num = extractNumericOnly(beat.text);
    if (num) {
      callouts.push({
        x: p.x + (Math.random() - 0.5) * 20,
        y: p.y - 40,
        vy: 54,
        text: num,
        color: num.startsWith('×') ? '#ffe284' : '#84ffe8',
        size: 25,
        style: 'num',
        life: 0.85,
        max: 0.85,
      });
    }
  }
}

function makeBolt(x0: number, y0: number, x1: number, y1: number, rgb: string): Lightning {
  const pts: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    const j = i === 0 || i === 8 ? 0 : (Math.random() - 0.5) * 48;
    pts.push({ x: x0 + (x1 - x0) * k + j, y: y0 + (y1 - y0) * k + j * 0.35 });
  }
  return { pts, life: 0.28, max: 0.28, rgb };
}

// ---------------- Pointer / Zoom ----------------
function stageToWorld(sx: number, sy: number): Pt {
  const cx = STAGE_W * 0.5;
  const cy = STAGE_H * 0.56;
  return { x: (sx - cx - camPanX) / camZoom + cx, y: (sy - cy) / camZoom + cy };
}

function hitTest(sx: number, sy: number): SlotRef | null {
  const rule = currentRule();
  const wp = stageToWorld(sx, sy);
  let best: { ref: SlotRef; dist: number } | null = null;
  for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const p = slotPos(r, s);
      const d = Math.hypot(wp.x - p.x, wp.y - (p.y - 14));
      if (d <= 32 && (!best || d < best.dist)) best = { ref: { ring: r, slot: s }, dist: d };
    }
  }
  return best ? best.ref : null;
}

function setZoom(zoomIn: boolean): void {
  isZoomedIn = zoomIn;
  targetZoom = zoomIn ? 1.38 : 1.0;
  if (!zoomIn) targetPanX = 0;
  $('btn-zoom').textContent = zoomIn ? '🔭 拉远全境' : '🔍 拉近布阵';
}

let dragging = false;
let dragMoved = false;
let dragLastX = 0;

function toCanvas(e: MouseEvent): Pt {
  const rect = canvas.getBoundingClientRect();
  return { x: ((e.clientX - rect.left) / rect.width) * STAGE_W, y: ((e.clientY - rect.top) / rect.height) * STAGE_H };
}

canvas.addEventListener('mousedown', (e) => {
  dragging = true;
  dragMoved = false;
  dragLastX = e.clientX;
});
window.addEventListener('mousemove', (e) => {
  if (dragging) {
    const dx = e.clientX - dragLastX;
    if (Math.abs(dx) > 4) dragMoved = true;
    dragLastX = e.clientX;
    if (camZoom > 1.04) targetPanX = Math.max(-280, Math.min(280, targetPanX + dx * 1.1));
    return;
  }
  const p = toCanvas(e);
  hoveredSlot = hitTest(p.x, p.y);
  canvas.style.cursor = hoveredSlot ? 'pointer' : camZoom > 1.04 ? 'grab' : 'default';
});
window.addEventListener('mouseup', () => {
  dragging = false;
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    targetZoom = Math.max(1.0, Math.min(1.58, targetZoom - e.deltaY * 0.0009));
    if (targetZoom <= 1.04) targetPanX = 0;
    isZoomedIn = targetZoom > 1.15;
    $('btn-zoom').textContent = isZoomedIn ? '🔭 拉远全境' : '🔍 拉近布阵';
  },
  { passive: false },
);

canvas.addEventListener('click', (e) => {
  if (dragMoved || playback || runStatus !== 'PLAYING') return;
  const p = toCanvas(e);
  const hit = hitTest(p.x, p.y);
  if (!hit) {
    inspectedSlot = null;
    return;
  }
  if (isRingLocked(stageIndex, hit.ring)) {
    toast('该层已凝聚为核心，不可更改');
    return;
  }
  sfx.unlock();

  if (selectedCardUid) {
    const idx = hand.findIndex((c) => c.uid === selectedCardUid);
    if (idx < 0) return;
    const card = hand[idx];
    const replaced = board[hit.ring].slots[hit.slot];
    // 放入阵眼；若该位原有道韵则退回手牌方便自由调整
    hand.splice(idx, 1);
    if (replaced) hand.push(replaced);
    board[hit.ring].slots[hit.slot] = card;
    selectedCardUid = null;
    inspectedSlot = hit;
    const sp = slotPos(hit.ring, hit.slot);
    ripples.push({ x: sp.x, y: sp.y, r: 12, maxR: 78, life: 0.42, max: 0.42, rgb: CATEGORY_RGB[card.category] });
    sfx.place();
    sfx.chime(2);
    renderHand();
    setHint(`已将 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b> 布入第 ${hit.ring + 1} 环·${hit.slot + 1}号星位！`);
  } else {
    const existing = board[hit.ring].slots[hit.slot];
    if (inspectedSlot && inspectedSlot.ring === hit.ring && inspectedSlot.slot === hit.slot && existing) {
      board[hit.ring].slots[hit.slot] = null;
      hand.push(existing);
      inspectedSlot = null;
      sfx.whoosh();
      renderHand();
      toast(`已收回 ${existing.name} 至手牌`);
    } else {
      inspectedSlot = hit;
      if (existing) {
        setHint(`<b style="color:${CATEGORY_HEX[existing.category]}">${existing.name}</b>（第 ${hit.ring + 1} 环·${hit.slot + 1}号）· ${existing.description} · 再次点击收回手牌`);
      } else {
        setHint(`第 ${hit.ring + 1} 环·${hit.slot + 1}号默认传导灵点（不放也可传导）· 选下方道韵点击布入`);
      }
    }
  }
});

// ---------------- Update & Render ----------------
function update(dt: number): void {
  time += dt;
  const k = Math.min(1, dt * 9);
  camZoom += (targetZoom - camZoom) * k;
  camPanX += (targetPanX - camPanX) * k;

  if (foeHit > 0) foeHit = Math.max(0, foeHit - dt * 3.8);
  if (shake > 0) shake = Math.max(0, shake - dt * 36);
  if (corePulse > 0) corePulse = Math.max(0, corePulse - dt * 2.8);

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

  if (playback) {
    const rule = currentRule();
    if (!playback.done) {
      const speed = 6.5;
      playback.clock += dt * speed;
      const tl = playback.timeline;

      for (const track of tl.pulses) {
        for (const mv of track.moves) {
          if (Math.abs(playback.clock - (mv.t + 1)) < 0.22) {
            if (mv.to.ring >= rule.lockedRings && !board[mv.to.ring].slots[mv.to.slot]) {
              emptyConduitSpark.set(slotKey(mv.to.ring, mv.to.slot), 1.0);
            }
          }
        }
      }

      while (playback.beatIdx < tl.beats.length && tl.beats[playback.beatIdx].t <= playback.clock) {
        const beat = tl.beats[playback.beatIdx];
        onBeat(beat);
        const track = tl.pulses.find((p) => p.id === beat.pulseId);
        if (track) {
          const st = pulseStateAt(track, beat.t);
          if (st) {
            playback.baseQi = Math.max(playback.baseQi, st.power.baseQi);
            playback.mult = Math.max(playback.mult, st.power.multiplier);
          }
        }
        updateHud(playback.baseQi, playback.mult, playback.shownQi);
        playback.beatIdx += 1;
      }

      if (playback.clock >= tl.maxT + 1.4) {
        playback.done = true;
        playback.holdTimer = 0.95;
        updateHud(playback.baseQi, playback.mult, tl.totalQi);
      }
    } else {
      playback.holdTimer -= dt;
      if (playback.holdTimer <= 0) {
        const finalQi = playback.timeline.totalQi;
        playback = null;
        finishTurnResolution(finalQi);
      }
    }
  }

  for (let i = callouts.length - 1; i >= 0; i--) {
    callouts[i].life -= dt;
    callouts[i].y -= callouts[i].vy * dt;
    if (callouts[i].life <= 0) callouts.splice(i, 1);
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
}

/** 绘制圆心不可更改的凝聚核心：金丹（金辉）/ 元婴（紫青灵婴）/ 神念（青白法相） */
function drawCondensedCore(): void {
  const rule = currentRule();
  if (!rule.coreName) return;

  const cx = RING_CX;
  const cy = RING_CY - 8 + Math.sin(time * 2.0) * 3;
  const pulseBoost = 1 + corePulse * 0.36;
  const r = 34 * pulseBoost;

  const palette = rule.coreName === '金丹'
    ? { inner: '#fffef0', mid: '#ffd872', outer: '#d88b26', rgb: '255,214,108' }
    : rule.coreName === '元婴'
      ? { inner: '#f8f0ff', mid: '#c89eff', outer: '#6e3cc4', rgb: '202,154,255' }
      : { inner: '#f4ffff', mid: '#86ffe8', outer: '#22a699', rgb: '124,255,232' };

  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r * 2.6);
  g.addColorStop(0, `rgba(${palette.rgb}, ${0.88 + corePulse * 0.12})`);
  g.addColorStop(0.45, `rgba(${palette.rgb}, ${0.38 + corePulse * 0.25})`);
  g.addColorStop(1, `rgba(${palette.rgb}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(time * (i % 2 === 0 ? 1.1 : -0.9) + i);
    ctx.strokeStyle = `rgba(${palette.rgb}, ${0.85 - i * 0.2})`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(0, 0, r + 10 + i * 7, (r + 10 + i * 7) * 0.48, i * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  const coreG = ctx.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, r * 0.75);
  coreG.addColorStop(0, palette.inner);
  coreG.addColorStop(0.5, palette.mid);
  coreG.addColorStop(1, palette.outer);
  ctx.fillStyle = coreG;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.75, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowColor = 'rgba(0,0,0,0.95)';
  ctx.shadowBlur = 8;
  ctx.font = '700 20px "Ma Shan Zheng", "Noto Serif SC", serif';
  ctx.fillStyle = '#181004';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rule.coreName, cx, cy + 1);

  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 11px "Noto Serif SC", serif';
  ctx.fillStyle = '#ffe8a8';
  ctx.fillText(`已凝 ${rule.lockedRings} 环 · 不可更改`, cx, cy + r + 14);
  ctx.restore();
}

function drawFloatingStarRings(): void {
  const rule = currentRule();
  const visibleCount = rule.activeRingCount;
  const maxR = visibleRingRadius(visibleCount - 1) + 34;

  ctx.save();
  const shadowG = ctx.createRadialGradient(RING_CX, RING_CY + 28, 30, RING_CX, RING_CY + 28, maxR);
  shadowG.addColorStop(0, 'rgba(92, 255, 228, 0.18)');
  shadowG.addColorStop(0.65, 'rgba(72, 224, 206, 0.08)');
  shadowG.addColorStop(1, 'rgba(72, 224, 206, 0)');
  ctx.save();
  ctx.translate(RING_CX, RING_CY + 28);
  ctx.scale(1, RING_RATIO);
  ctx.fillStyle = shadowG;
  ctx.beginPath();
  ctx.arc(0, 0, maxR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (let localIdx = 0; localIdx < visibleCount; localIdx++) {
    const ring = rule.lockedRings + localIdx;
    const rad = visibleRingRadius(localIdx);
    const hoverLift = Math.sin(time * 1.4 + localIdx * 0.7) * 3.2 - localIdx * 5;
    const cy = RING_CY + hoverLift;
    const rgb = rule.realmIndex >= 2 ? '255,218,128' : '116,255,232';

    ctx.save();
    ctx.strokeStyle = `rgba(${rgb}, 0.22)`;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.ellipse(RING_CX, cy, rad, rad * RING_RATIO, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${rgb}, 0.86)`;
    ctx.lineWidth = 2.4;
    ctx.shadowColor = `rgba(${rgb}, 0.92)`;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(RING_CX, cy, rad, rad * RING_RATIO, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = `rgba(${rgb}, 0.34)`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(RING_CX, cy, rad - 13, (rad - 13) * RING_RATIO, 0, 0, Math.PI * 2);
    ctx.stroke();

    const runeCount = 18 + localIdx * 6;
    const dir = localIdx % 2 === 0 ? 1 : -1;
    ctx.font = '700 12px "Noto Serif SC", serif';
    ctx.fillStyle = `rgba(${rgb}, 0.56)`;
    ctx.textAlign = 'center';
    for (let k = 0; k < runeCount; k++) {
      const a = (k / runeCount) * Math.PI * 2 + time * 0.14 * dir;
      const rx = RING_CX + Math.cos(a) * (rad - 6.5);
      const ry = cy + Math.sin(a) * (rad - 6.5) * RING_RATIO + 4;
      ctx.fillText(RUNES[(k + ring * 5) % RUNES.length], rx, ry);
    }

    ctx.font = '700 12px "Noto Serif SC", serif';
    ctx.fillStyle = `rgba(${rgb}, 0.88)`;
    ctx.textAlign = 'left';
    ctx.fillText(`第${ring + 1}环`, RING_CX + rad + 12, cy + 4);
    ctx.restore();
  }
  ctx.restore();
}

function drawPreviewPaths(): void {
  const focus = hoveredSlot ?? inspectedSlot;
  if (!focus || playback) return;
  const previewCard = selectedCardUid ? hand.find((c) => c.uid === selectedCardUid) ?? null : null;
  const links = getSlotPaths(focus, previewCard);

  ctx.save();
  for (const lk of links) {
    const p0 = slotPos(lk.from.ring, lk.from.slot);
    if (lk.kind === 'release') {
      const mx = (p0.x + FOE_POS.x) * 0.5 - 40;
      const my = Math.min(p0.y, FOE_POS.y) - 90;
      ctx.strokeStyle = 'rgba(255,146,96,0.9)';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y - 22);
      ctx.quadraticCurveTo(mx, my, FOE_POS.x, FOE_POS.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 13px "Noto Serif SC", serif';
      ctx.fillStyle = '#ffbe94';
      ctx.textAlign = 'center';
      ctx.fillText(lk.label, mx, my - 8);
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
    const st = styles[lk.kind];
    const mx = (p0.x + p1.x) * 0.5;
    const my = (p0.y + p1.y) * 0.5 - (lk.kind === 'jump' ? 56 : 34);

    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width;
    ctx.shadowColor = st.color;
    ctx.shadowBlur = 12;
    ctx.setLineDash(st.dash);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y - 14);
    ctx.quadraticCurveTo(mx, my, p1.x, p1.y - 14);
    ctx.stroke();
    ctx.setLineDash([]);

    const u = (time * 1.3) % 1;
    const inv = 1 - u;
    const bx = inv * inv * p0.x + 2 * inv * u * mx + u * u * p1.x;
    const by = inv * inv * (p0.y - 14) + 2 * inv * u * my + u * u * (p1.y - 14);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 12px "Noto Serif SC", serif';
    ctx.fillStyle = st.color;
    ctx.textAlign = 'center';
    ctx.fillText(lk.label, mx, my - 6);
  }
  ctx.restore();
}

function drawStarNode(ring: number, slot: number, node: DaoRhyme | null): void {
  const p = slotPos(ring, slot);
  const key = slotKey(ring, slot);
  const isHover = hoveredSlot?.ring === ring && hoveredSlot?.slot === slot;
  const isInspect = inspectedSlot?.ring === ring && inspectedSlot?.slot === slot;

  ctx.save();
  ctx.translate(p.x, p.y);

  if (!node) {
    const spark = emptyConduitSpark.get(key) ?? 0;
    const r = isHover ? 16 : 11.5 + spark * 5;
    ctx.strokeStyle = spark > 0.05 ? `rgba(148,255,238,${(0.65 + spark * 0.35).toFixed(2)})` : isHover ? '#ffe48e' : 'rgba(130,248,228,0.52)';
    ctx.fillStyle = spark > 0.05 ? `rgba(148,255,238,${(0.28 + spark * 0.45).toFixed(2)})` : isHover ? 'rgba(255,228,142,0.28)' : 'rgba(116,255,232,0.12)';
    ctx.lineWidth = spark > 0.05 ? 2.4 : isHover ? 2.2 : 1.3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spark > 0.05 ? '#ffffff' : 'rgba(164,252,238,0.72)';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6 + spark * 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const rgb = CATEGORY_RGB[node.category];
  const hex = CATEGORY_HEX[node.category];
  const flash = nodeFlash.get(key) ?? 0;
  const inRun = playback !== null;
  const wasTriggered = playback?.triggeredNodes.has(key) ?? false;
  const dimmed = inRun && !wasTriggered && flash <= 0;
  const popScale = 1 + Math.sin(flash * Math.PI) * 0.36;
  const bob = Math.sin(time * 2.4 + ring * 1.3 + slot * 0.9) * (dimmed ? 1.5 : 4.2);
  const cy = -24 + bob;
  const rad = (isHover || isInspect ? 22.5 : 19.5) * popScale;

  if (dimmed) ctx.globalAlpha = 0.42;

  ctx.strokeStyle = flash > 0.1 ? '#ffffff' : isHover || isInspect ? '#ffe89c' : `rgba(${rgb}, ${dimmed ? 0.35 : 0.78})`;
  ctx.fillStyle = `rgba(${rgb}, ${dimmed ? 0.08 : 0.22 + flash * 0.4})`;
  ctx.lineWidth = flash > 0.1 ? 2.8 : isHover || isInspect ? 2.2 : 1.3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 21 * popScale, 9 * popScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (!dimmed) {
    const auraR = rad * (2.0 + flash * 1.2);
    const aura = ctx.createRadialGradient(0, cy, 4, 0, cy, auraR);
    aura.addColorStop(0, flash > 0.1 ? `rgba(255,255,255,${(0.65 + flash * 0.35).toFixed(2)})` : `rgba(${rgb}, ${wasTriggered ? 0.65 : 0.48})`);
    aura.addColorStop(0.55, `rgba(${rgb}, ${0.14 + flash * 0.32})`);
    aura.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, cy, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // 8 种悬浮仙侠法器意象（与底部道韵 SVG 1:1 完全一致）
  ctx.save();
  ctx.translate(0, cy);
  ctx.scale(popScale, popScale);
  if (dimmed) ctx.filter = 'grayscale(72%) brightness(0.58)';
  else if (flash > 0.1) ctx.filter = `brightness(${(1.25 + flash * 0.85).toFixed(2)})`;
  ctx.shadowColor = flash > 0.1 ? '#ffffff' : `rgba(${rgb}, ${dimmed ? 0.2 : 0.92})`;
  ctx.shadowBlur = flash > 0.1 ? 20 : dimmed ? 2 : 12;

  if (node.configId === 'dao_sword') {
    for (let k = -2; k <= 2; k++) {
      const sx = k * 7.5;
      const sy = -4 + Math.abs(k) * 3.8 + Math.sin(time * 3 + k) * (dimmed ? 0.5 : 2);
      ctx.fillStyle = k === 0 ? '#dcfff8' : '#7effe6';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 17);
      ctx.lineTo(sx + 2.8, sy + 9);
      ctx.lineTo(sx, sy + 14);
      ctx.lineTo(sx - 2.8, sy + 9);
      ctx.closePath();
      ctx.fill();
    }
  } else if (node.configId === 'dao_gather') {
    ctx.fillStyle = 'rgba(232,250,255,0.9)';
    for (const [ox, oy, rr] of [[-11, 4, 11], [0, -3, 14], [12, 4, 10], [1, 8, 10]]) {
      ctx.beginPath();
      ctx.arc(ox, oy, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (node.configId === 'dao_burst') {
    ctx.save();
    ctx.rotate(0.14);
    ctx.fillStyle = 'rgba(255,92,44,0.9)';
    ctx.strokeStyle = '#ffe284';
    ctx.lineWidth = 2;
    ctx.fillRect(-10, -17, 20, 33);
    ctx.strokeRect(-10, -17, 20, 33);
    ctx.strokeStyle = '#fff5c0';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(1, -11);
    ctx.lineTo(-4, 0);
    ctx.lineTo(2, 0);
    ctx.lineTo(-2, 11);
    ctx.stroke();
    ctx.restore();
  } else if (node.configId === 'dao_chain') {
    ctx.fillStyle = 'rgba(122,248,255,0.88)';
    ctx.strokeStyle = '#fff3c4';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(13, 0);
    ctx.lineTo(0, 20);
    ctx.lineTo(-13, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 12);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.fill();
  } else if (node.configId === 'dao_jump') {
    ctx.strokeStyle = '#ffe48a';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-8, 18);
    ctx.lineTo(-8, -18);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,218,110,0.92)';
    ctx.strokeStyle = '#fff4cc';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(-7, -17);
    ctx.lineTo(15, -9);
    ctx.lineTo(-7, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (node.configId === 'dao_reverse') {
    ctx.save();
    ctx.rotate(time * (dimmed ? 0.2 : 1.1));
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d4a6ff';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 8, 0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffe299';
    ctx.beginPath();
    ctx.ellipse(0, 0, 17, 8, -0.55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#f4e4ff';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (node.configId === 'dao_crit') {
    ctx.fillStyle = '#ffe07a';
    ctx.strokeStyle = '#fff7d6';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(4.5, -4.5);
    ctx.lineTo(20, 0);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 20);
    ctx.lineTo(-4.5, 4.5);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-4.5, -4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.save();
    ctx.rotate(time * (dimmed ? 0.2 : 0.9));
    ctx.strokeStyle = '#84ffe8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffe28a';
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '700 11px "Noto Serif SC", serif';
  ctx.fillStyle = dimmed ? '#7e9698' : hex;
  ctx.fillText(`${shortName(node)}${ROMAN[node.level] ?? ''}`, 0, 14);
  ctx.restore();
  ctx.restore();
}

function drawActivePulses(): void {
  if (!playback || playback.done) return;
  const tNow = playback.clock;
  const tl = playback.timeline;

  ctx.save();
  for (const track of tl.pulses) {
    if (tNow < track.birth) continue;
    if (track.end && tNow > track.end.t + 0.16) continue;

    let pos = slotPos(track.start.ring, track.start.slot);
    let moveKind = 'step';
    for (const mv of track.moves) {
      if (tNow >= mv.t && tNow <= mv.t + 1) {
        const u = tNow - mv.t;
        const a = slotPos(mv.from.ring, mv.from.slot);
        const b = slotPos(mv.to.ring, mv.to.slot);
        const lift = mv.kind === 'jump' || mv.kind === 'ascend' ? Math.sin(u * Math.PI) * 58 : Math.sin(u * Math.PI) * 14;
        pos = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u - lift };
        moveKind = mv.kind;
        break;
      } else if (tNow > mv.t + 1) {
        pos = slotPos(mv.to.ring, mv.to.slot);
      }
    }

    let tr = playback.trails.get(track.id);
    if (!tr) {
      tr = [];
      playback.trails.set(track.id, tr);
    }
    tr.push({ x: pos.x, y: pos.y - 14 });
    if (tr.length > 14) tr.shift();

    const rgb = moveKind === 'jump' || moveKind === 'ascend'
      ? '255,224,110'
      : moveKind === 'split'
        ? '108,242,255'
        : moveKind === 'reverse'
          ? '208,160,255'
          : '116,255,232';

    if (tr.length >= 2) {
      ctx.strokeStyle = `rgba(${rgb}, 0.88)`;
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.shadowColor = `rgba(${rgb}, 1)`;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      tr.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
    }

    const g = ctx.createRadialGradient(pos.x, pos.y - 14, 2, pos.x, pos.y - 14, 22);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, `rgba(${rgb}, 0.96)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y - 14, 22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCallouts(): void {
  for (const c of callouts) {
    const progress = 1 - c.life / c.max;
    const a = Math.min(1, (c.life / c.max) * 1.7);
    const pop = progress < 0.18 ? 0.7 + (progress / 0.18) * 0.55 : 1.08;

    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(c.x, c.y);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';

    if (c.style === 'split') {
      ctx.font = `900 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.fillStyle = 'rgba(98,242,255,0.45)';
      ctx.fillText(c.text, -7, 0);
      ctx.fillText(c.text, 7, 0);
      ctx.fillStyle = '#e8ffff';
      ctx.shadowColor = '#38e8ff';
      ctx.shadowBlur = 16;
      ctx.fillText(c.text, 0, 0);
    } else if (c.style === 'jump') {
      ctx.font = `900 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.strokeStyle = '#ff9d1c';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#ffe47c';
      ctx.shadowBlur = 20;
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = '#fff9d6';
      ctx.fillText(c.text, 0, 0);
    } else if (c.style === 'crit' || c.style === 'burst') {
      ctx.font = `900 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.strokeStyle = '#a81c08';
      ctx.lineWidth = 4.5;
      ctx.shadowColor = '#ff7238';
      ctx.shadowBlur = 20;
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
    } else if (c.style === 'sword') {
      ctx.strokeStyle = 'rgba(128,255,232,0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-46, -6);
      ctx.lineTo(46, -12);
      ctx.stroke();
      ctx.font = `900 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.shadowColor = '#56ffe0';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#e6fffb';
      ctx.fillText(c.text, 0, 0);
    } else if (c.style === 'reverse') {
      ctx.font = `900 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.strokeStyle = '#4a1b7a';
      ctx.lineWidth = 3.5;
      ctx.shadowColor = '#c88cff';
      ctx.shadowBlur = 18;
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = '#f2dcff';
      ctx.fillText(c.text, 0, 0);
    } else {
      ctx.font = `900 ${c.size}px "Noto Serif SC", serif`;
      ctx.strokeStyle = 'rgba(4,10,14,0.92)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
    }
    ctx.restore();
  }
}

function render(): void {
  const rule = currentRule();
  ctx.save();
  ctx.clearRect(0, 0, STAGE_W, STAGE_H);
  if (shake > 0.2) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

  const cx = STAGE_W * 0.5;
  const cy = STAGE_H * 0.56;
  ctx.translate(cx + camPanX, cy);
  ctx.scale(camZoom, camZoom);
  ctx.translate(-cx, -cy);

  if (bgImg.complete && bgImg.naturalWidth > 0) ctx.drawImage(bgImg, 0, 0, STAGE_W, STAGE_H);
  ctx.fillStyle = 'rgba(10, 18, 24, 0.22)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // 远端魔修立绘（按当前关卡境界切换）
  const foeImg = foeImgs[rule.foeArt];
  if (foeImg && foeImg.complete && foeImg.naturalWidth > 0) {
    const fw = foeImg.naturalWidth * 0.4;
    const fh = foeImg.naturalHeight * 0.4;
    const aura = ctx.createRadialGradient(FOE_POS.x, FOE_POS.y, 12, FOE_POS.x, FOE_POS.y, 118);
    aura.addColorStop(0, 'rgba(215, 28, 38, 0.48)');
    aura.addColorStop(0.6, 'rgba(130, 12, 24, 0.22)');
    aura.addColorStop(1, 'rgba(130, 12, 24, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(FOE_POS.x, FOE_POS.y, 118, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    if (foeHit > 0.15) ctx.filter = `brightness(${1 + foeHit * 1.4}) hue-rotate(${rule.foeHue}deg)`;
    else if (rule.foeHue) ctx.filter = `hue-rotate(${rule.foeHue}deg)`;
    ctx.drawImage(foeImg, FOE_POS.x - fw / 2 + foeHit * 16, FOE_POS.y - fh * 0.56 + Math.sin(time * 2) * 4, fw, fh);
    ctx.restore();
  }

  drawFloatingStarRings();
  drawCondensedCore();
  drawPreviewPaths();

  for (const bm of beams) {
    const a = Math.max(0, bm.life / bm.max);
    ctx.save();
    const g = ctx.createLinearGradient(bm.x, bm.y, bm.x, bm.y - 160);
    g.addColorStop(0, `rgba(${bm.rgb}, ${(a * 0.85).toFixed(2)})`);
    g.addColorStop(1, `rgba(${bm.rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(bm.x - 14 * a, bm.y - 160, 28 * a, 160);
    ctx.restore();
  }

  const nodes: { r: number; s: number; y: number; node: DaoRhyme | null }[] = [];
  for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      nodes.push({ r, s, y: slotPos(r, s).y, node: board[r].slots[s] });
    }
  }
  nodes.sort((a, b) => a.y - b.y);
  for (const n of nodes) drawStarNode(n.r, n.s, n.node);

  drawActivePulses();
  for (const w of ripples) {
    const a = Math.max(0, w.life / w.max);
    ctx.save();
    ctx.strokeStyle = `rgba(${w.rgb}, ${a.toFixed(3)})`;
    ctx.lineWidth = 2.6 * a + 1;
    ctx.beginPath();
    ctx.ellipse(w.x, w.y, w.r, w.r * RING_RATIO, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const v of volleys) {
    if (v.trail.length < 2) continue;
    ctx.save();
    ctx.strokeStyle = `rgba(${v.rgb}, 0.92)`;
    ctx.lineWidth = v.kind === 'sword' ? 3.8 : 7.5;
    ctx.lineCap = 'round';
    ctx.shadowColor = `rgba(${v.rgb}, 1)`;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    v.trail.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.stroke();
    const head = v.trail[v.trail.length - 1];
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(head.x, head.y, v.kind === 'sword' ? 4.2 : 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const b of bolts) {
    const a = Math.max(0, b.life / b.max);
    ctx.save();
    ctx.strokeStyle = `rgba(${b.rgb}, ${a.toFixed(3)})`;
    ctx.lineWidth = 4.2;
    ctx.shadowColor = `rgba(${b.rgb}, 1)`;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    b.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.stroke();
    ctx.restore();
  }

  drawCallouts();
  for (const m of motes) {
    const a = 0.22 + 0.35 * Math.sin(time * 2 + m.p);
    ctx.fillStyle = `rgba(${m.rgb},${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Button bindings
btnRun.addEventListener('click', runZhouTian);
$('btn-zoom').addEventListener('click', () => setZoom(!isZoomedIn));
btnFuse.addEventListener('click', () => {
  if (playback || runStatus !== 'PLAYING') return;
  const f = findTripleFusion();
  if (!f) return;
  for (const uid of f.uids) {
    const idx = hand.findIndex((c) => c.uid === uid);
    if (idx >= 0) hand.splice(idx, 1);
  }
  const upgraded = createDao(f.configId, f.level + 1, nextStageUid('fuse'));
  hand.push(upgraded);
  sfx.win();
  renderHand();
  toast(`三合一生阶成功：获得 ${upgraded.name} ${ROMAN[upgraded.level]}阶！`);
});
jumpSelect.addEventListener('change', () => jumpToStagePreview(Number(jumpSelect.value)));
$('btn-mute').addEventListener('click', (e) => {
  const muted = sound.toggleMute();
  (e.currentTarget as HTMLButtonElement).textContent = muted ? '🔇 静音' : '🔊 音效';
});
$('btn-reset').addEventListener('click', startNewRun);

startNewRun();
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

async function playFoeCounterCutIn(rule: ReturnType<typeof currentRule>, totalQi: number): Promise<void> {
  const counter = Math.round(rule.turnCost * 0.85);
  const style = FOE_CUTIN_STYLE[rule.foeArt];
  const cutinEl = $('cutin');
  const img = $<HTMLImageElement>('cutin-img');
  img.src = `assets/battle/${FOE_CUTIN_FILES[rule.foeArt]}`;
  $('cutin-foe').textContent = rule.foeName;
  $('cutin-skill').textContent = style.skill;
  cutinEl.style.setProperty('--cutin-rgb', style.rgb);
  cutinEl.style.setProperty('--cutin-accent', style.accent);
  cutinEl.hidden = false;
  btnRun.disabled = true;
  sfx.thunder();

  await new Promise((r) => setTimeout(r, 760));
  cutinEl.hidden = true;

  // 魔焰血雷由远端魔修扑向前景主角
  bolts.push(makeBolt(FOE_POS.x, FOE_POS.y, 410, 680, style.rgb));
  bolts.push(makeBolt(FOE_POS.x + 28, FOE_POS.y - 16, 460, 720, style.rgb));
  ripples.push({ x: 430, y: 690, r: 16, maxR: 160, life: 0.45, max: 0.45, rgb: style.rgb });
  callouts.push({
    x: 450,
    y: 620,
    vy: 52,
    text: `-${counter}`,
    color: '#ff6e5a',
    size: 38,
    style: 'burst',
    life: 1.15,
    max: 1.15,
  });

  qi = Math.max(0, qi - counter);
  shake = 16;
  sfx.fail();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, totalQi);
  if (qi <= 0) {
    runStatus = 'FALLEN';
    openEndModal(false);
  } else {
    toast(`未能破障（${formatQi(totalQi)} / ${formatQi(rule.threshold)}），${rule.foeName}施展「${style.skill}」扣真气 ${counter}！`, 3400);
    setHint('可调整活跃环道韵位置或收回重排，再次催动「周天」破障！');
  }
}
