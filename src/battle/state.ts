// ============================================================
// 斗法模式 · 纯状态与状态转换层（零 DOM / 零 Canvas 依赖，可独立单测）
// Phase 1：加入本世总修为、连携账本、功德结算、天赋增益与灵宝接入
// ============================================================
import { ALL_DAO_IDS, ALL_RELIC_IDS, BOARD, createDao, getRelicConfig } from '../config';
import { simulateBoardTick } from '../engine';
import { getAppliedTalentBonuses, settleRunKarma } from '../karma';
import { loadKarmaProfile, saveKarmaProfile } from '../storage';
import type { DaoRhyme, GameState, KarmaProfile, MutatedKind, RelicConfig, RingEffect, RingTrack, RunStats } from '../types';
import { formatQi, shortName } from './daoVisual';
import { buildTimeline, pulseStateAt, type Beat, type SlotRef, type Timeline } from './timeline';
import {
  ALL_TREASURE_IDS,
  evaluateTreasures,
  getTreasureConfig,
  type RecipeConfig,
  type TreasureEvaluation,
} from './treasures';
import {
  drawStackedOpponentIntent,
  generateOpponent,
  generateStackedOpponent,
  resolveDaoDuel,
  resolveDualSlotExchange,
  resolveFoeStrike,
  resolvePlayerStrike,
  simulateOpponentTurn,
  simulateStackedOpponentTurn,
  type FoeStrikeResult,
  type OpponentProfile,
  type OpponentTurnSim,
  type PlayerStrikeResult,
} from './opponent';
import {
  SLOTS_PER_RING,
  TOTAL_STAGES,
  createOpeningHand,
  createTwelveRingBoard,
  getStageRule,
  isRingLocked,
  nextStageUid,
  type StageRule,
} from './twelveStages';
import {
  activeRunRings, createRunRings, judgePhysique, stackedInitialPower, stackedStageRule,
} from './stackedRings';
import {
  addArtToDeck, APEX_ARTS_POOL, artPath, COMMON_ARTS_POOL, consumeAndRefillHand, createDaoDeck,
  daoArtPower, drawDaoHand, getArtNetworkModifiers, removeArtFromDeck, shuffle,
  type DaoArt, type DaoDeckState,
} from './daoDeck';
import { buildRingLogs, MUTATED_LABELS, traceDaoNetwork, type ColliderTraceResult, type DaoNetworkTrace } from './daoNetwork';
import { castDivination, type DivinationReport } from './divination';

export type RunStatus = 'PLAYING' | 'REWARD' | 'ASCENDED' | 'FALLEN';

export interface Pt {
  x: number;
  y: number;
}

export interface LedgerEntry {
  seq: number;
  label: string;
  delta: string;
  kind: 'add' | 'mult' | 'release';
}

export type PlaybackPhase = 'ORBIT' | 'ORBIT_SETTLE' | 'PLAYER_CLIMAX' | 'PLAYER_SALVO' | 'FOE_CLIMAX' | 'FOE_SALVO' | 'HOLD';

export interface BufferedAttack {
  id: number;
  configId: string;
  name: string;
  at: SlotRef;
  qi: number;
  kind: 'sword' | 'burst';
  streak: number;
}

export interface RunHighlights {
  critCount: number;
  splitCount: number;
  jumpCount: number;
  reverseCount: number;
  synergyCount: number;
  totalTriggers: number;
  forgedNames: string[];
  powerTier: 'normal' | 'strong' | 'mega' | 'mythic';
}

export interface Playback {
  timeline: Timeline;
  clock: number;
  beatIdx: number;
  shownQi: number;
  bufferedQi: number;
  liveAttackPower: number;
  baseQi: number;
  mult: number;
  phase: PlaybackPhase;
  phaseTimer: number;
  done: boolean;
  holdTimer: number;
  bufferedAttacks: BufferedAttack[];
  highlights: RunHighlights;
  trails: Map<string, Pt[]>;
  triggeredNodes: Set<string>;
  triggerCounts: Map<string, number>;
  releaseStreak: number;
  slotCombo: Map<string, { count: number; lastClock: number }>;
  ringStartClock: number;
  activeAnimRing: number;
  currentSpeed: number;
  foeSim: OpponentTurnSim;
  duel: {
    art: DaoArt;
    art2?: DaoArt;
    at: SlotRef;
    playerPower: number;
    foeLossTotal: number;
    playerLossTotal: number;
    clashSummary: string;
    collider: ColliderTraceResult | null;
  } | null;
  foeShownPower: number;
  playerStrike: PlayerStrikeResult | null;
  foeStrike: FoeStrikeResult | null;
  drainRatioBonus: number;
}

export interface PathLink {
  from: SlotRef;
  to: SlotRef;
  kind: 'upstream' | 'step' | 'split' | 'jump' | 'reverse' | 'release';
  label: string;
}

export interface CameraState {
  zoom: number;
  targetZoom: number;
  panX: number;
  targetPanX: number;
  isZoomedIn: boolean;
}

export interface KarmaResult {
  karmaGained: number;
  profile: KarmaProfile;
}


export interface LootOffer {
  foeName: string;
  foeTreasureOptions: string[];
  freeDaos: DaoRhyme[];
  claimedFreeTreasureId: string | null;
  claimedFreeDaos: boolean;
  extraStealPrice: number;
  boughtExtraSteal: boolean;
  charmUpgradePrice: number;
  boughtCharmUpgrade: boolean;
  mysteryTreasureId: string | null;
  mysteryTreasurePrice: number;
  boughtMysteryTreasure: boolean;
}

export interface BattleStateSnapshot {
  readonly stageIndex: number;
  readonly isStagePreview: boolean;
  readonly qi: number;
  readonly maxQi: number;
  readonly cultivation: number;
  readonly treasures: readonly string[];
  readonly treasureEval: TreasureEvaluation;
  readonly opponent: OpponentProfile;
  readonly pendingLoot: LootOffer | null;
  readonly fleeCost: number;
  readonly maxSingleQi: number;
  readonly totalCultivation: number;
  readonly runStats: Readonly<RunStats>;
  readonly relics: readonly string[];
  readonly pendingRelicChoices: readonly RelicConfig[];
  readonly ledger: readonly LedgerEntry[];
  readonly lastTurnSummary: Readonly<{ baseQi: number; mult: number; totalQi: number }> | null;
  readonly lastClearOverkill: boolean;
  readonly rewardRerollsLeft: number;
  readonly runStatus: RunStatus;
  readonly board: readonly RingTrack[];
  readonly hand: readonly DaoRhyme[];
  readonly selectedCardUid: string | null;
  readonly hoveredSlot: SlotRef | null;
  readonly inspectedSlot: SlotRef | null;
  readonly playback: Playback | null;
  readonly camera: Readonly<CameraState>;
  readonly stacked: StackedFormation | null;
}

export interface StackedStageRewardOption {
  id: string;
  kind: 'learn_art' | 'purify_heal' | 'awaken_eye';
  title: string;
  desc: string;
  art?: DaoArt;
  removeArt?: DaoArt;
  awakenTarget?: { ring: number; slot: number; effectKind: 'split' | 'resonance' | 'rewind' };
}

export interface StackedFormation {
  rings: RingTrack[];
  layer: number;
  physique: ReturnType<typeof judgePhysique>;
  trace: DaoNetworkTrace;
  deckState: DaoDeckState;
  selectedArt: DaoArt | null;
  selectedSlots: [DaoArt | null, DaoArt | null];
  inspectedArt: DaoArt | null;
  /** 本关是否已触发过三阶物理对撞（金丹/元婴/神念：每关一次，固定于开局首次攻击道法） */
  stageColliderUsed: boolean;
  /** 元婴环递增触发孔位（0..8），确保每次碰撞点推进不重复 */
  yuanYingSlot: number;
  /** 阴阳和合永久逆变阵眼映射（index -> MutatedKind），跨关卡永久生效 */
  mutatedNodes: Map<number, MutatedKind>;
  /** 过关轻量 3 选 1 机缘 */
  rewardOptions: StackedStageRewardOption[] | null;
  lastClashSummary: string | null;
  lastColliderNotice: string | null;
  /** 本回合是否已消耗唯一一次「卜卦」机会 */
  divinationUsedThisTurn: boolean;
  /** 最近一次卜卦的隐晦易卦与顺逆两极判词 */
  divinationReport: DivinationReport | null;
}

const STACKED_PLAYER_HEALTH_RATIO = 2.5;
const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
export const CULTIVATION_MILESTONES = [1e4, 1e5, 1e6, 1e7, 1e8] as const;

let stageIndex = 0;
let isStagePreview = false;
let qi = 100;
let maxQi = 100;
let maxSingleQi = 0;
let totalCultivation = 0;
let runStats: RunStats = emptyStats();
let relics: string[] = [];
let treasures: string[] = [];
let opponent: OpponentProfile = generateOpponent(0, 1, () => 0.35);
let pendingLoot: LootOffer | null = null;
let pendingRelicChoices: RelicConfig[] = [];
let ledger: LedgerEntry[] = [];
let lastTurnSummary: { baseQi: number; mult: number; totalQi: number } | null = null;
let lastClearOverkill = false;
let rewardRerollsLeft = 1;
let karmaSettled: KarmaResult | null = null;

let runStatus: RunStatus = 'PLAYING';
let board: RingTrack[] = [];
let hand: DaoRhyme[] = [];
let selectedCardUid: string | null = null;
let hoveredSlot: SlotRef | null = null;
let inspectedSlot: SlotRef | null = null;
let playback: Playback | null = null;
let stacked: StackedFormation | null = null;

const camera: CameraState = {
  zoom: 1.0,
  targetZoom: 1.0,
  panX: 0,
  targetPanX: 0,
  isZoomedIn: false,
};

function emptyStats(): RunStats {
  return { stagesCleared: 0, totalQiGenerated: 0, highestSingleQi: 0, turnsPlayed: 0, daosFused: 0 };
}

export const slotKey = (ring: number, slot: number): string => `${ring}:${slot}`;

export function currentRule(): StageRule {
  return stacked ? stackedStageRule(stageIndex) : getStageRule(stageIndex);
}

export function isStackedBattle(): boolean {
  return stacked !== null;
}

export function getBattleState(): BattleStateSnapshot {
  return {
    stageIndex,
    isStagePreview,
    qi,
    maxQi,
    cultivation: qi,
    treasures,
    treasureEval: evaluateTreasures(treasures),
    opponent,
    pendingLoot,
    fleeCost: getFleeCost(),
    maxSingleQi,
    totalCultivation,
    runStats,
    relics,
    pendingRelicChoices,
    ledger,
    lastTurnSummary,
    lastClearOverkill,
    rewardRerollsLeft,
    runStatus,
    board,
    hand,
    selectedCardUid,
    hoveredSlot,
    inspectedSlot,
    playback,
    camera,
    stacked,
  };
}

export function setHoveredSlot(slot: SlotRef | null): void {
  hoveredSlot = slot;
}

export function setInspectedSlot(slot: SlotRef | null): void {
  inspectedSlot = slot;
}

export function setSelectedCardUid(uid: string | null): void {
  selectedCardUid = uid;
}

export function setRunStatus(status: RunStatus): void {
  runStatus = status;
}

export function setCameraTarget(zoom: number, panX: number, zoomedIn: boolean): void {
  camera.targetZoom = zoom;
  camera.targetPanX = panX;
  camera.isZoomedIn = zoomedIn;
}

export function stepCamera(dt: number): void {
  const k = Math.min(1, dt * 9);
  camera.zoom += (camera.targetZoom - camera.zoom) * k;
  camera.panX += (camera.targetPanX - camera.panX) * k;
}

function resetRunProgress(preview: boolean): void {
  isStagePreview = preview;
  maxSingleQi = 0;
  totalCultivation = 0;
  runStats = emptyStats();
  relics = [];
  pendingRelicChoices = [];
  pendingLoot = null;
  ledger = [];
  lastTurnSummary = null;
  lastClearOverkill = false;
  rewardRerollsLeft = 1;
  karmaSettled = null;
  runStatus = 'PLAYING';
  selectedCardUid = null;
  hoveredSlot = null;
  inspectedSlot = null;
  playback = null;
  stacked = null;
}

function cloneMutableRings(frozenRings: readonly RingTrack[]): RingTrack[] {
  return frozenRings.map(r => ({
    ringIdx: r.ringIdx,
    maxSlots: r.maxSlots,
    unlocked: r.unlocked,
    slots: r.slots.map(s => (s ? { ...s, ringEffect: s.ringEffect ? { ...s.ringEffect } : undefined } : null)),
  }));
}

function createStackedFormation(rng: () => number): void {
  const rings = cloneMutableRings(createRunRings(rng));
  const rule = stackedStageRule(stageIndex);
  board = activeRunRings(rings, rule.unlockedRings);
  const physique = judgePhysique(rings);
  const preferredSuits = physique.strong.map(s => s.suit);
  const deckState = createDaoDeck(rng, preferredSuits);
  drawDaoHand(deckState, 4, rng);
  const mutatedNodes = new Map<number, MutatedKind>();
  stacked = {
    rings,
    layer: board.length - 1,
    physique,
    trace: traceDaoNetwork(board, { mutatedNodes }),
    deckState,
    selectedArt: null,
    selectedSlots: [null, null],
    inspectedArt: null,
    stageColliderUsed: false,
    yuanYingSlot: 0,
    mutatedNodes,
    rewardOptions: null,
    lastClashSummary: null,
    lastColliderNotice: null,
    divinationUsedThisTurn: false,
    divinationReport: null,
  };
  hand = [];
  treasures = [];
  qi = maxQi = Math.round(rule.foePowerTarget * STACKED_PLAYER_HEALTH_RATIO);
  opponent = generateStackedOpponent(stageIndex, rng);
}

export function setStackedLayer(layer: number): boolean {
  if (!stacked || playback || runStatus !== 'PLAYING' || !Number.isInteger(layer) || !board[layer] || layer === stacked.layer) {
    return false;
  }
  stacked.layer = layer;
  inspectedSlot = hoveredSlot = null;
  return true;
}

export function inspectStackedItem(art: DaoArt | null): void {
  if (!stacked || playback || runStatus !== 'PLAYING') return;
  if (art === null || stacked.deckState.hand.includes(art)) stacked.inspectedArt = art;
}

export function selectStackedArt(art: DaoArt): boolean {
  if (!stacked || playback || runStatus !== 'PLAYING' || !stacked.deckState.hand.includes(art)) return false;
  const [s1, s2] = stacked.selectedSlots;
  if (s1 === art) {
    stacked.selectedSlots = [s2, null];
  } else if (s2 === art) {
    stacked.selectedSlots = [s1, null];
  } else if (!s1) {
    stacked.selectedSlots = [art, null];
  } else if (!s2) {
    stacked.selectedSlots = [s1, art];
  } else {
    stacked.selectedSlots = [s1, art];
  }
  stacked.selectedArt = stacked.selectedSlots[0];
  stacked.inspectedArt = null;
  return true;
}

export function swapStackedSlots(): boolean {
  if (!stacked || playback || runStatus !== 'PLAYING') return false;
  const [s1, s2] = stacked.selectedSlots;
  if (!s1 || !s2) return false;
  stacked.selectedSlots = [s2, s1];
  stacked.selectedArt = s2;
  return true;
}

/** 每回合限 1 次：放入 2 张牌后进行卜卦，对魔修全部未发牌组合算平均吉凶与顺逆两极 */
export function castStackedDivination(): DivinationReport | null {
  if (!stacked || playback || runStatus !== 'PLAYING' || stacked.divinationUsedThisTurn) return null;
  const [s1, s2] = stacked.selectedSlots;
  const foeStacked = opponent.stacked;
  if (!s1 || !s2 || !foeStacked) return null;

  // 对手“还没发的牌” = 抽牌堆 + 本回合暗置手牌（对玩家来说都是尚未亮出的未发牌）
  const unseenPool = [...foeStacked.deck.drawPile, ...foeStacked.deck.hand];
  const report = castDivination(
    s1,
    s2,
    board,
    stacked.mutatedNodes,
    stageIndex,
    stacked.stageColliderUsed,
    stacked.yuanYingSlot,
    qi,
    unseenPool,
    foeStacked.trace,
    opponent.cultivation,
  );
  stacked.divinationUsedThisTurn = true;
  stacked.divinationReport = report;
  return report;
}

function buildStackedRewardOptions(rng: () => number): StackedStageRewardOption[] {
  if (!stacked) return [];
  const nextRingIdx = Math.min(stacked.rings.length - 1, stageIndex + 1);
  const ownedIds = new Set(stacked.deckState.deck.map(a => a.id));

  const apexChance = Math.min(0.75, 0.35 + stageIndex * 0.05);
  const preferApex = rng() < apexChance;
  const primaryPool = preferApex ? APEX_ARTS_POOL : COMMON_ARTS_POOL;
  const freshPool = primaryPool.filter(a => !ownedIds.has(a.id));
  const pickPool = freshPool.length > 0 ? freshPool : primaryPool;
  const offeredArt = shuffle(pickPool, rng)[0];

  const removable = stacked.deckState.deck.filter(a => a.tier === 'common');
  const removeTarget = removable.length > 0 ? shuffle(removable, rng)[0] : stacked.deckState.deck[0];

  const nextRing = stacked.rings[nextRingIdx];
  const gatherSlots = nextRing.slots
    .map((dao, slot) => ({ dao, slot }))
    .filter(x => x.dao?.ringEffect?.kind === 'gather');
  const targetSlot = gatherSlots.length > 0 ? gatherSlots[Math.floor(rng() * gatherSlots.length)].slot : 0;
  const topoKinds: ('split' | 'resonance' | 'rewind')[] = ['split', 'resonance', 'rewind'];
  const effectKind = topoKinds[Math.floor(rng() * topoKinds.length)];
  const effectNames = { split: '分光眼', resonance: '共鸣眼', rewind: '回溯眼' };

  return [
    {
      id: 'rew_learn_art',
      kind: 'learn_art',
      title: `${offeredArt.tier === 'apex' ? '★ 参悟顶尖道法' : '参悟新道法'} · ${offeredArt.name}`,
      desc: `[${offeredArt.tag}] ${offeredArt.desc}`,
      art: offeredArt,
    },
    {
      id: 'rew_purify_heal',
      kind: 'purify_heal',
      title: `炼化精简 · 移除「${removeTarget.name}」`,
      desc: stacked.deckState.deck.length > 6
        ? '移出牌库提纯卡组，更易抽到核心顶尖道法'
        : '牌库已精纯至 6 张下限，改为额外稳固道心',
      removeArt: removeTarget,
    },
    {
      id: 'rew_awaken_eye',
      kind: 'awaken_eye',
      title: `点化灵脉 · 第${nextRingIdx + 1}环${targetSlot + 1}眼化为「${effectNames[effectKind]}」`,
      desc: '直接往 108 眼阵盘里种下新的光波发动机，越转光波越多',
      awakenTarget: { ring: nextRingIdx, slot: targetSlot, effectKind },
    },
  ];
}

export function claimStackedReward(optionId: string, rng: () => number = Math.random): StageRule | null {
  if (!stacked || runStatus !== 'REWARD') return null;
  const opt = stacked.rewardOptions?.find(o => o.id === optionId);
  if (opt) {
    if (opt.kind === 'learn_art' && opt.art) {
      addArtToDeck(stacked.deckState, opt.art);
    } else if (opt.kind === 'purify_heal' && opt.removeArt) {
      removeArtFromDeck(stacked.deckState, opt.removeArt);
    } else if (opt.kind === 'awaken_eye' && opt.awakenTarget) {
      const { ring, slot, effectKind } = opt.awakenTarget;
      const cell = stacked.rings[ring]?.slots[slot];
      if (cell) {
        const mapCfg: Record<'split' | 'resonance' | 'rewind', { id: string; name: string }> = {
          split: { id: 'dao_chain', name: '分光' },
          resonance: { id: 'dao_resonance', name: '共鸣' },
          rewind: { id: 'dao_reverse', name: '回溯' },
        };
        const cfg = mapCfg[effectKind];
        const nextEffect: RingEffect = { kind: effectKind };
        stacked.rings[ring].slots[slot] = {
          ...cell,
          configId: cfg.id,
          name: cfg.name,
          ringEffect: nextEffect,
        };
      }
    }
  }
  return advanceStackedAfterReward(rng);
}

export function advanceStackedAfterReward(rng: () => number = Math.random): StageRule | null {
  if (!stacked || runStatus !== 'REWARD') return null;
  stageIndex++;
  const rule = currentRule();
  board = activeRunRings(stacked.rings, rule.unlockedRings);
  stacked.layer = board.length - 1;
  stacked.trace = traceDaoNetwork(board, { mutatedNodes: stacked.mutatedNodes });
  opponent = generateStackedOpponent(stageIndex, rng);
  qi = maxQi = Math.round(rule.foePowerTarget * STACKED_PLAYER_HEALTH_RATIO);
  drawDaoHand(stacked.deckState, 4, rng);
  stacked.selectedArt = null;
  stacked.selectedSlots = [null, null];
  stacked.inspectedArt = null;
  stacked.stageColliderUsed = false;
  stacked.rewardOptions = null;
  stacked.lastClashSummary = null;
  stacked.lastColliderNotice = null;
  stacked.divinationUsedThisTurn = false;
  stacked.divinationReport = null;
  ledger = [];
  lastTurnSummary = null;
  hoveredSlot = inspectedSlot = null;
  runStatus = 'PLAYING';
  return rule;
}

export function startNewRunState(rng: () => number = Math.random, format: 'classic' | 'stacked' = 'classic'): void {
  const profile = loadKarmaProfile();
  const bonuses = getAppliedTalentBonuses(profile.unlockedTalents);

  resetRunProgress(false);
  stageIndex = 0;
  if (format === 'stacked') {
    createStackedFormation(rng);
    return;
  }
  maxQi = 100 + bonuses.initialQi;
  qi = maxQi;
  const openTr = ALL_TREASURE_IDS[Math.floor(rng() * ALL_TREASURE_IDS.length) % ALL_TREASURE_IDS.length];
  treasures = [openTr];
  board = createTwelveRingBoard(1);
  hand = createOpeningHand();
  opponent = generateOpponent(0, 1, rng);

  for (let i = 0; i < bonuses.initialHand; i++) {
    const id = ALL_DAO_IDS[Math.floor(rng() * ALL_DAO_IDS.length)];
    hand.push(createDao(id, 1, nextStageUid('talent_hand')));
  }
}

export function jumpToStageState(targetIdx: number, rng: () => number = Math.random): StageRule {
  const profile = loadKarmaProfile();
  const bonuses = getAppliedTalentBonuses(profile.unlockedTalents);
  const useStacked = !!stacked;
  resetRunProgress(true);
  stageIndex = Math.max(0, Math.min(TOTAL_STAGES - 1, targetIdx));
  if (useStacked) {
    createStackedFormation(rng);
    return currentRule();
  }
  const rule = currentRule();
  maxQi = Math.max(100 + rule.realmIndex * 90, Math.round(rule.foePowerTarget * 0.4)) + bonuses.initialQi;
  qi = maxQi;
  const trCount = Math.min(4, 1 + rule.realmIndex);
  treasures = ALL_TREASURE_IDS.slice(0, trCount);
  board = createTwelveRingBoard(rule.unlockedRings);
  opponent = generateOpponent(stageIndex, rule.unlockedRings);

  const put = (r: number, s: number, id: string, lv: number) => {
    if (r < rule.unlockedRings) board[r].slots[s] = createDao(id, Math.min(5, lv), nextStageUid('pre'));
  };
  for (let r = 0; r < rule.lockedRings; r++) {
    const lv = Math.min(5, 1 + Math.floor(r / 2));
    put(r, 0, 'dao_gather', lv);
    put(r, 2, 'dao_chain', lv);
    put(r, 4, 'dao_jump', lv);
    put(r, 6, 'dao_crit', lv);
    put(r, 8, 'dao_sword', lv);
  }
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
  return rule;
}

export function findTripleFusion(): { configId: string; level: number; uids: string[] } | null {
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

export function applyTripleFusion(): DaoRhyme | null {
  if (playback || runStatus !== 'PLAYING') return null;
  const f = findTripleFusion();
  if (!f) return null;
  for (const uid of f.uids) {
    const idx = hand.findIndex((c) => c.uid === uid);
    if (idx >= 0) hand.splice(idx, 1);
  }
  const upgraded = createDao(f.configId, f.level + 1, nextStageUid('fuse'));
  hand.push(upgraded);
  runStats.daosFused += 1;
  return upgraded;
}

export function placeSelectedOnSlot(hit: SlotRef): { ok: boolean; card?: DaoRhyme; locked?: boolean } {
  if (stacked) return { ok: false, locked: true };
  if (isRingLocked(stageIndex, hit.ring)) return { ok: false, locked: true };
  if (!selectedCardUid) return { ok: false };
  const idx = hand.findIndex((c) => c.uid === selectedCardUid);
  if (idx < 0) return { ok: false };
  const card = hand[idx];
  const replaced = board[hit.ring].slots[hit.slot];
  hand.splice(idx, 1);
  if (replaced) hand.push(replaced);
  board[hit.ring].slots[hit.slot] = card;
  selectedCardUid = null;
  inspectedSlot = hit;
  return { ok: true, card };
}

export function recallSlotToHand(hit: SlotRef): DaoRhyme | null {
  if (stacked) return null;
  if (isRingLocked(stageIndex, hit.ring)) return null;
  const existing = board[hit.ring].slots[hit.slot];
  if (!existing) return null;
  board[hit.ring].slots[hit.slot] = null;
  hand.push(existing);
  inspectedSlot = null;
  return existing;
}

/** 突破大境界（condenseNotice !== null）时随机抽取 3 件未拥有灵宝 */
export function rollBreakthroughRelics(nextStageIdx: number, rng: () => number = Math.random): RelicConfig[] {
  const nextRule = getStageRule(nextStageIdx);
  if (!nextRule.condenseNotice) {
    pendingRelicChoices = [];
    return [];
  }
  const pool = ALL_RELIC_IDS.filter((id) => !relics.includes(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  pendingRelicChoices = pool.slice(0, 3).map((id) => getRelicConfig(id));
  return pendingRelicChoices;
}

export function equipBattleRelic(relicId: string): boolean {
  if (relics.includes(relicId)) return false;
  if (!ALL_RELIC_IDS.includes(relicId)) return false;
  relics.push(relicId);
  pendingRelicChoices = [];
  return true;
}

export function applyRewardAndAdvance(daos: DaoRhyme[], qiHeal: number): StageRule {
  hand.push(...daos);
  stageIndex += 1;
  const nr = currentRule();
  board[nr.unlockedRings - 1].unlocked = true;
  const bonuses = getAppliedTalentBonuses(loadKarmaProfile().unlockedTalents);
  maxQi = Math.max(maxQi, 100 + nr.realmIndex * 90 + bonuses.initialQi);
  qi = Math.min(maxQi, qi + qiHeal);
  pendingRelicChoices = [];
  runStatus = 'PLAYING';
  return nr;
}

export function applyFoeCounterDamage(counter: number): boolean {
  qi = Math.max(0, qi - counter);
  if (qi <= 0) {
    runStatus = 'FALLEN';
    return true;
  }
  return false;
}

/** 单局结束时结算功德并持久化写入存档（幂等） */
export function settleCurrentRunKarma(ascended: boolean): KarmaResult {
  if (karmaSettled) return karmaSettled;
  const profile = loadKarmaProfile();
  if (isStagePreview) {
    karmaSettled = { karmaGained: 0, profile };
    return karmaSettled;
  }
  const rule = currentRule();
  const fakeGameState: GameState = {
    realm: rule.realmIndex,
    subStage: 0,
    currentQi: qi,
    stageThreshold: opponent.maxCultivation,
    turnCountInStage: 1,
    nextQiCost: rule.turnCost,
    appliedTalents: profile.unlockedTalents,
    board,
    hand,
    relics,
    activeTribulation: null,
    rebirthUsed: false,
    freeTurnsLeft: 0,
    isGameOver: !ascended,
    isVictory: ascended,
    runStats: { ...runStats },
  };
  const { karmaGained, updatedProfile } = settleRunKarma(fakeGameState, profile);
  saveKarmaProfile(updatedProfile);
  karmaSettled = { karmaGained, profile: updatedProfile };
  return karmaSettled;
}

function recordLedgerEntry(beat: Beat): void {
  if (beat.kind === 'expire') return;
  const seq = ledger.length + 1;
  const tag = CIRCLED_NUMS[seq - 1] ?? `${seq}`;
  if (beat.effectName && beat.sourceRing !== undefined) {
    ledger.push({
      seq, label: `${beat.sourceRing + 1}环 · ${beat.at.slot + 1}眼 · ${beat.effectName}`,
      delta: beat.text, kind: beat.kind === 'release' ? 'release' : beat.text.includes('倍率') ? 'mult' : 'add',
    });
    return;
  }
  const node = board[beat.at.ring]?.slots[beat.at.slot];
  const nodeName = node ? shortName(node) : '星位';

  if (beat.kind === 'release') {
    const delta = beat.qi ? `+${formatQi(beat.qi)}` : beat.text;
    ledger.push({ seq, label: `第${tag}枪 · ${beat.releaseName ?? nodeName} 释放`, delta, kind: 'release' });
  } else if (beat.kind === 'crit' || beat.kind === 'synergy') {
    ledger.push({ seq, label: `第${tag}枪 · ${nodeName} ${beat.text}${beat.kind === 'crit' ? '（暴击！）' : ''}`, delta: beat.text, kind: 'mult' });
  } else {
    const isMult = beat.text.includes('×') || beat.text.includes('x');
    ledger.push({ seq, label: `第${tag}枪 · ${nodeName} ${beat.text}`, delta: beat.text, kind: isMult ? 'mult' : 'add' });
  }
}

export function startZhouTianPlayback(rng: () => number = Math.random): Playback | null {
  if (playback || runStatus !== 'PLAYING') return null;
  if (stacked && (!stacked.selectedSlots[0] || !stacked.selectedSlots[1])) return null;
  const rule = currentRule();
  // 运转消耗少量修为（保底留 1 点修为进入对波，不因启动自身先暴毙）
  const turnSpend = Math.max(0, Math.min(rule.turnCost, qi - 1));
  qi = Math.max(1, qi - turnSpend);
  runStats.turnsPlayed += 1;
  selectedCardUid = null;
  inspectedSlot = null;
  ledger = [];
  lastTurnSummary = null;

  const playerEval = evaluateTreasures(treasures);
  const slot1 = stacked?.selectedSlots[0] ?? null;
  const slot2 = stacked?.selectedSlots[1] ?? null;
  let logs: import('../types').SimulationLogEntry[] = [];
  let foeSim: OpponentTurnSim;
  let duel: Playback['duel'] = null;

  if (stacked && slot1 && slot2 && opponent.stacked) {
    const foe1 = opponent.stacked.intent;
    const foe2 = opponent.stacked.intent2;

    const colliderOnSlot1 = !stacked.stageColliderUsed && slot1.role === 'attack';
    const colliderOnSlot2 = !stacked.stageColliderUsed && !colliderOnSlot1 && slot2.role === 'attack';

    const mods1 = getArtNetworkModifiers(slot1);
    const trace1 = traceDaoNetwork(board, {
      mutatedNodes: stacked.mutatedNodes,
      modifiers: mods1,
      collider: colliderOnSlot1 ? { stageIndex, yuanYingSlot: stacked.yuanYingSlot, active: true } : undefined,
    });

    let activeCollider: ColliderTraceResult | null = null;
    if (colliderOnSlot1) {
      stacked.stageColliderUsed = true;
      activeCollider = trace1.collider;
      if (trace1.collider.yuanYingCollision) {
        const hit = trace1.collider.yuanYingCollision;
        stacked.mutatedNodes.set(hit.index, hit.mutatedTo);
        stacked.yuanYingSlot = (stacked.yuanYingSlot + 1) % SLOTS_PER_RING;
      }
    }

    const p1Power = daoArtPower(slot1, foe1.suit, trace1, { slotIndex: 0 });
    const f1Power = daoArtPower(foe1, slot1.suit, opponent.stacked.trace);
    const ex1 = resolveDualSlotExchange(slot1, foe1, p1Power, f1Power, trace1, qi);

    const mods2 = getArtNetworkModifiers(slot2);
    const trace2 = traceDaoNetwork(board, {
      mutatedNodes: stacked.mutatedNodes,
      modifiers: mods2,
      collider: colliderOnSlot2 ? { stageIndex, yuanYingSlot: stacked.yuanYingSlot, active: true } : undefined,
    });
    if (colliderOnSlot2) {
      stacked.stageColliderUsed = true;
      activeCollider = trace2.collider;
      if (trace2.collider.yuanYingCollision) {
        const hit = trace2.collider.yuanYingCollision;
        stacked.mutatedNodes.set(hit.index, hit.mutatedTo);
        stacked.yuanYingSlot = (stacked.yuanYingSlot + 1) % SLOTS_PER_RING;
      }
    }

    const p2Power = daoArtPower(slot2, foe2.suit, trace2, {
      slotIndex: 1,
      carryBonusPct: ex1.carryOut.bonusPct,
      carryFlatPower: ex1.carryOut.flatPower,
      prevSlotWasAttack: slot1.role === 'attack',
      prevSlotPower: p1Power,
    });
    const f2Power = daoArtPower(foe2, slot2.suit, opponent.stacked.trace);
    const ex2 = resolveDualSlotExchange(slot2, foe2, p2Power, f2Power, trace2, Math.max(0, qi - ex1.damageToPlayer - ex1.selfBurn));

    stacked.trace = traceDaoNetwork(board, { mutatedNodes: stacked.mutatedNodes });

    const visualTrace = colliderOnSlot2 ? trace2 : trace1;
    const visualArt = colliderOnSlot2 ? slot2 : slot1;
    const visualMods = colliderOnSlot2 ? mods2 : mods1;
    logs = buildRingLogs(visualTrace, visualArt.suit, !!visualMods.ignoreCounterPenalty);

    const totalDamageToFoe = ex1.damageToFoe + ex2.damageToFoe;
    const totalDamageToPlayer = ex1.damageToPlayer + ex1.selfBurn + ex2.damageToPlayer + ex2.selfBurn;

    const colliderNotes: string[] = [];
    if (activeCollider?.jinDanTriggered) colliderNotes.push('金丹弹射双波(×50%)');
    if (activeCollider?.yuanYingCollision) {
      const c = activeCollider.yuanYingCollision;
      colliderNotes.push(`阴阳和合→第${c.at.ring + 1}环${c.at.slot + 1}眼永久逆变「${MUTATED_LABELS[c.mutatedTo].name}」`);
    }
    if (activeCollider?.shenNianCollapse) {
      const s = activeCollider.shenNianCollapse;
      colliderNotes.push(`神念周天坍缩·同纹 ${s.resonatedSlots.length} 眼齐鸣(+${s.bonusCharge})`);
    }
    stacked.lastColliderNotice = colliderNotes.length > 0 ? colliderNotes.join(' · ') : null;
    const clashSummary = `【先手】${ex1.summary} ｜ 【后手】${ex2.summary}`;
    stacked.lastClashSummary = clashSummary;

    foeSim = {
      ...simulateStackedOpponentTurn(opponent, slot1.suit, slot2.suit),
      power: totalDamageToPlayer,
    };
    const at = artPath(visualTrace, visualArt.suit).at(-1) ?? { ring: stacked.layer, slot: 0 };
    duel = {
      art: slot1,
      art2: slot2,
      at,
      playerPower: totalDamageToFoe,
      foeLossTotal: totalDamageToFoe,
      playerLossTotal: totalDamageToPlayer,
      clashSummary,
      collider: activeCollider,
    };
  } else {
    logs = simulateBoardTick(board, rng, {
      relics: [...relics],
      fullCycleMode: true,
      treasureMods: playerEval.modifiers,
    }).logs;
    foeSim = simulateOpponentTurn(opponent, rng);
  }

  const starting = stacked ? stackedInitialPower : null;
  const initBase = starting?.base ?? BOARD.initialBaseQi + (playerEval.modifiers.initialBaseQiBonus ?? 0);
  const initMult = starting?.mult ?? BOARD.initialMultiplier + (playerEval.modifiers.initialMultBonus ?? 0);
  const timeline = buildTimeline(logs, initBase, initMult);
  playback = {
    timeline,
    clock: 0,
    beatIdx: 0,
    shownQi: 0,
    bufferedQi: 0,
    liveAttackPower: 0,
    baseQi: initBase,
    mult: initMult,
    phase: 'ORBIT',
    phaseTimer: 0,
    done: false,
    holdTimer: 0,
    bufferedAttacks: [],
    highlights: {
      critCount: 0,
      splitCount: 0,
      jumpCount: 0,
      reverseCount: 0,
      synergyCount: 0,
      totalTriggers: 0,
      forgedNames: playerEval.forgedRecipes.map((r) => r.name),
      powerTier: 'normal',
    },
    trails: new Map(),
    triggeredNodes: new Set(),
    triggerCounts: new Map(),
    releaseStreak: 0,
    slotCombo: new Map(),
    ringStartClock: 0,
    activeAnimRing: 0,
    currentSpeed: 3.12,
    foeSim,
    duel,
    foeShownPower: 0,
    playerStrike: null,
    foeStrike: null,
    drainRatioBonus: playerEval.modifiers.drainRatioBonus ?? 0,
  };
  return playback;
}

export interface BeatContext {
  configId: string;
  triggerCount: number;
  releaseStreak: number;
}

export type PlaybackOutcome = 'ASCENDED' | 'REWARD' | 'CONTINUE' | 'FALLEN';

export interface PlaybackTickCallbacks {
  onEmptyConduit: (ring: number, slot: number) => void;
  onBeat: (beat: Beat, ctx: BeatContext) => void;
  onAttackBuffered?: (attack: BufferedAttack, all: readonly BufferedAttack[]) => void;
  onLiveAttackUpdate?: (livePower: number, base: number, mult: number, attackCount: number, highlights: Readonly<RunHighlights>) => void;
  onOrbitSettled?: () => void;
  onPlayerClimaxStart?: (attacks: readonly BufferedAttack[], totalQi: number, highlights: Readonly<RunHighlights>) => void;
  onPlayerSalvoFire?: (attacks: readonly BufferedAttack[], totalQi: number, highlights: Readonly<RunHighlights>, strike: PlayerStrikeResult) => void;
  onFoeClimaxStart?: (foeSim: OpponentTurnSim, foe: OpponentProfile) => void;
  onFoeSalvoFire?: (foeSim: OpponentTurnSim, strike: FoeStrikeResult) => void;
  onDuelResolved?: (
    attack: BufferedAttack, foeSim: OpponentTurnSim, playerStrike: PlayerStrikeResult, foeStrike: FoeStrikeResult,
  ) => void;
  onHudUpdate: (base: number, mult: number, total: number) => void;
  onCultivationChanged?: (prev: number, next: number, crossedMilestone: number | null) => void;
  onPlaybackComplete: (totalQi: number, outcome: PlaybackOutcome) => void;
}

export function tickPlayback(dt: number, cb: PlaybackTickCallbacks, rng: () => number = Math.random): void {
  if (!playback) return;
  const rule = currentRule();
  const tl = playback.timeline;

  if (playback.phase === 'ORBIT') {
    // 每一环起势从容（2.6 拍/秒），随本环进度平滑加速至 13.5 拍/秒，呈现先慢后快的流光环绕
    const mainPulse = tl.pulses[0];
    if (mainPulse) {
      const curState = pulseStateAt(mainPulse, playback.clock);
      if (curState && curState.at.ring !== playback.activeAnimRing) {
        playback.activeAnimRing = curState.at.ring;
        playback.ringStartClock = playback.clock;
      }
    }
    const ringElapsed = Math.max(0, playback.clock - playback.ringStartClock);
    const ringProgress = Math.min(1, (ringElapsed % SLOTS_PER_RING) / Math.max(1, SLOTS_PER_RING - 1));
    const progress = Math.max(0, Math.min(1, playback.clock / Math.max(1, tl.maxT)));
    const speed = stacked ? 4.8 + (8.16 + board.length * 2.46) * Math.pow(progress, 0.74)
      : 3.12 + 13.08 * Math.pow(ringProgress, 1.8);
    playback.currentSpeed = speed;
    playback.clock += dt * speed;
    const orbitFrac = Math.min(1, playback.clock / Math.max(1, tl.maxT + 0.4));
    playback.foeShownPower = Math.round(playback.foeSim.power * Math.pow(orbitFrac, 1.15));

    for (const track of tl.pulses) {
      for (const mv of track.moves) {
        if (Math.abs(playback.clock - (mv.t + (mv.duration ?? 1))) < 0.22) {
          if (mv.to.ring >= rule.lockedRings && !board[mv.to.ring].slots[mv.to.slot]) {
            cb.onEmptyConduit(mv.to.ring, mv.to.slot);
          }
        }
      }
    }

    while (playback.beatIdx < tl.beats.length && tl.beats[playback.beatIdx].t <= playback.clock) {
      const beat = tl.beats[playback.beatIdx];
      const key = slotKey(beat.at.ring, beat.at.slot);
      playback.triggeredNodes.add(key);
      const node = board[beat.sourceRing ?? beat.at.ring]?.slots[beat.at.slot];
      const configId = beat.configId ?? node?.configId ?? (beat.releaseName?.includes('剑') ? 'dao_sword' : 'dao_burst');
      const nextCount = (playback.triggerCounts.get(configId) ?? 0) + 1;
      playback.triggerCounts.set(configId, nextCount);
      const prevSlot = playback.slotCombo.get(key);
      const slotCount = prevSlot && playback.clock - prevSlot.lastClock < 3.25 ? prevSlot.count + 1 : 1;
      playback.slotCombo.set(key, { count: slotCount, lastClock: playback.clock });

      if (beat.kind === 'ring-settle') playback.bufferedQi += beat.qi ?? 0;
      if (beat.kind === 'release') {
        playback.releaseStreak += 1;
        const qiVal = beat.qi ?? 0;
        playback.bufferedQi += qiVal;
        const isSword = configId === 'dao_sword' || (beat.releaseName ?? '').includes('剑');
        const attack: BufferedAttack = {
          id: playback.releaseStreak,
          configId,
          name: beat.releaseName ?? (isSword ? '万剑诀' : '灵爆术'),
          at: beat.at,
          qi: qiVal,
          kind: isSword ? 'sword' : 'burst',
          streak: playback.releaseStreak,
        };
        playback.bufferedAttacks.push(attack);
        cb.onAttackBuffered?.(attack, playback.bufferedAttacks);
      }
      recordLedgerEntry(beat);
      cb.onBeat(beat, { configId, triggerCount: nextCount, releaseStreak: playback.releaseStreak });
      if (beat.kind !== 'expire') {
        playback.highlights.totalTriggers += 1;
        if (beat.kind === 'crit') playback.highlights.critCount += 1;
        else if (beat.kind === 'split') playback.highlights.splitCount += 1;
        else if (beat.kind === 'jump') playback.highlights.jumpCount += 1;
        else if (beat.kind === 'reverse') playback.highlights.reverseCount += 1;
        else if (beat.kind === 'synergy') playback.highlights.synergyCount += 1;
      }
      const track = tl.pulses.find((p) => p.id === beat.pulseId);
      if (track) {
        const stP = pulseStateAt(track, beat.t);
        if (stP) {
          playback.baseQi = stP.power.baseQi;
          playback.mult = stP.power.multiplier;
        }
      }
      playback.liveAttackPower = Math.max(0, playback.bufferedQi);
      cb.onLiveAttackUpdate?.(
        playback.liveAttackPower,
        playback.baseQi,
        playback.mult,
        stacked ? playback.highlights.splitCount : playback.bufferedAttacks.length,
        playback.highlights,
      );
      playback.beatIdx += 1;
    }

    if (playback.clock >= tl.maxT + 0.55) {
      playback.liveAttackPower = tl.totalQi;
      const hl = playback.highlights;
      const specialSum = hl.critCount + hl.splitCount + hl.jumpCount + hl.forgedNames.length;
      if (tl.totalQi >= opponent.maxCultivation * 1.35 || (hl.forgedNames.length > 0 && tl.totalQi >= opponent.maxCultivation * 0.85)) {
        hl.powerTier = 'mythic';
      } else if (tl.totalQi >= opponent.maxCultivation * 0.8 || playback.bufferedAttacks.length >= 4 || specialSum >= 4) {
        hl.powerTier = 'mega';
      } else if (tl.totalQi >= opponent.maxCultivation * 0.4 || playback.bufferedAttacks.length >= 2 || specialSum >= 1) {
        hl.powerTier = 'strong';
      } else {
        hl.powerTier = 'normal';
      }
      cb.onLiveAttackUpdate?.(tl.totalQi, playback.baseQi, playback.mult, stacked ? hl.splitCount : playback.bufferedAttacks.length, hl);

      if (stacked) {
        playback.phase = 'ORBIT_SETTLE';
        playback.phaseTimer = 0.58;
        cb.onOrbitSettled?.();
      } else {
        startPlayerClimax(playback, cb);
      }
    }
  } else if (playback.phase === 'ORBIT_SETTLE') {
    playback.phaseTimer -= dt;
    if (playback.phaseTimer <= 0) {
      const duel = playback.duel!;
      const { playerStrike, foeStrike } = resolveDaoDuel(duel.foeLossTotal, duel.playerLossTotal, qi, opponent.cultivation);
      playback.playerStrike = playerStrike;
      playback.foeStrike = foeStrike;
      playback.foeShownPower = foeStrike.foePower;
      playback.shownQi = duel.playerPower;
      opponent.cultivation -= playerStrike.foeLoss;
      qi -= foeStrike.playerLoss;
      playback.phase = 'HOLD';
      playback.done = true;
      playback.holdTimer = 1.25;
      cb.onDuelResolved?.({
        id: 1,
        name: duel.art.name,
        configId: duel.art.kind === 'sword' ? 'dao_sword' : 'dao_burst',
        at: duel.at,
        qi: duel.playerPower,
        kind: duel.art.kind,
        streak: 1,
      }, playback.foeSim, playerStrike, foeStrike);
      cb.onHudUpdate(playback.baseQi, playback.mult, duel.playerPower);
    }
  } else if (playback.phase === 'PLAYER_CLIMAX') {
    playback.phaseTimer -= dt;
    if (playback.phaseTimer <= 0) {
      playback.phase = 'PLAYER_SALVO';
      playback.phaseTimer = 0.62;
      playback.shownQi = tl.totalQi;
      const strike = resolvePlayerStrike(tl.totalQi, opponent.cultivation, playback.drainRatioBonus);
      playback.playerStrike = strike;
      opponent.cultivation = Math.max(0, opponent.cultivation - strike.foeLoss);
      qi += strike.playerGain;
      maxQi = Math.max(maxQi, qi);
      cb.onPlayerSalvoFire?.(playback.bufferedAttacks, tl.totalQi, playback.highlights, strike);
      cb.onHudUpdate(playback.baseQi, playback.mult, tl.totalQi);
    }
  } else if (playback.phase === 'PLAYER_SALVO') {
    playback.phaseTimer -= dt;
    if (playback.phaseTimer <= 0) {
      if (opponent.cultivation <= 0) {
        // 魔修已被玩家先手斩杀，跳过魔修反攻，直接进入夺宝结算！
        playback.phase = 'HOLD';
        playback.done = true;
        playback.holdTimer = 0.52;
      } else {
        // 阶段 2：魔修存活，轮到魔修反攻玩家！
        playback.foeShownPower = playback.foeSim.power;
        playback.phase = 'FOE_CLIMAX';
        playback.phaseTimer = playback.foeSim.attackCount >= 2 || playback.foeSim.evaluation.forgedRecipes.length > 0 ? 0.92 : 0.72;
        cb.onFoeClimaxStart?.(playback.foeSim, opponent);
      }
    }
  } else if (playback.phase === 'FOE_CLIMAX') {
    playback.phaseTimer -= dt;
    if (playback.phaseTimer <= 0) {
      playback.phase = 'FOE_SALVO';
      playback.phaseTimer = 0.56;
      const fStrike = resolveFoeStrike(playback.foeSim.power, qi);
      playback.foeStrike = fStrike;
      qi = Math.max(0, qi - fStrike.playerLoss);
      cb.onFoeSalvoFire?.(playback.foeSim, fStrike);
      cb.onHudUpdate(playback.baseQi, playback.mult, tl.totalQi);
    }
  } else if (playback.phase === 'FOE_SALVO') {
    playback.phaseTimer -= dt;
    if (playback.phaseTimer <= 0) {
      playback.phase = 'HOLD';
      playback.done = true;
      playback.holdTimer = 0.48;
    }
  } else {
    playback.holdTimer -= dt;
    if (playback.holdTimer <= 0) {
      const finalQi = playback.duel?.playerPower ?? playback.timeline.totalQi;
      const finalBase = playback.baseQi;
      const finalMult = playback.mult;
      playback = null;

      const prevCult = totalCultivation;
      totalCultivation += finalQi;
      runStats.totalQiGenerated = totalCultivation;
      if (finalQi > maxSingleQi) maxSingleQi = finalQi;
      runStats.highestSingleQi = maxSingleQi;
      lastTurnSummary = { baseQi: finalBase, mult: finalMult, totalQi: finalQi };

      const crossed = CULTIVATION_MILESTONES.find((m) => prevCult < m && totalCultivation >= m) ?? null;
      cb.onCultivationChanged?.(prevCult, totalCultivation, crossed);

      if (qi <= 0) {
        runStatus = 'FALLEN';
        cb.onPlaybackComplete(finalQi, 'FALLEN');
      } else if (opponent.cultivation <= 0) {
        runStats.stagesCleared += 1;
        lastClearOverkill = finalQi >= opponent.maxCultivation * 2;
        rewardRerollsLeft = 1;
        if (stageIndex >= TOTAL_STAGES - 1) {
          runStatus = 'ASCENDED';
          cb.onPlaybackComplete(finalQi, 'ASCENDED');
        } else {
          runStatus = 'REWARD';
          if (stacked) {
            stacked.rewardOptions = buildStackedRewardOptions(rng);
          } else {
            pendingLoot = buildLootOffer(opponent, treasures, stageIndex, lastClearOverkill, rng);
          }
          cb.onPlaybackComplete(finalQi, 'REWARD');
        }
      } else {
        if (stacked) {
          const played = stacked.selectedSlots.filter((c): c is DaoArt => c !== null);
          consumeAndRefillHand(stacked.deckState, played, 4, rng);
          drawStackedOpponentIntent(opponent, rng);
          stacked.selectedArt = null;
          stacked.selectedSlots = [null, null];
          stacked.inspectedArt = null;
          stacked.stageColliderUsed = false;
          stacked.divinationUsedThisTurn = false;
          stacked.divinationReport = null;
        }
        cb.onPlaybackComplete(finalQi, 'CONTINUE');
      }
    }
  }
}

function startPlayerClimax(pb: Playback, cb: PlaybackTickCallbacks): void {
  const total = pb.timeline.totalQi;
  if (total === 0) {
    pb.phase = 'PLAYER_SALVO';
    pb.phaseTimer = 0;
    return;
  }
  const tier = pb.highlights.powerTier;
  pb.phase = 'PLAYER_CLIMAX';
  pb.phaseTimer = tier === 'mythic' ? 1.18 : tier === 'mega' ? 1.02 : tier === 'strong' ? 0.88 : 0.68;
  cb.onPlayerClimaxStart?.(pb.bufferedAttacks, total, pb.highlights);
}

export function getSlotPaths(ref: SlotRef, previewCard: DaoRhyme | null): PathLink[] {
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
    out.push({ from: ref, to: { ring, slot: nextSlot }, kind: 'step', label: '未触发则原环顺传' });
    if (ring + 1 < rule.unlockedRings) {
      out.push({ from: ref, to: { ring: ring + 1, slot }, kind: 'jump', label: '概率升维跃迁（×倍率）' });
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

export interface DaoUpgradeOption {
  configId: string;
  name: string;
  category: DaoRhyme['category'];
  fromLevel: number; // 0 表示尚未拥有，选后直接获 1 阶
  toLevel: number;
  description: string;
  ownedLocation: 'board' | 'hand' | 'new';
}

const FUNCTIONAL_IDS = ['dao_gather', 'dao_chain', 'dao_jump', 'dao_crit', 'dao_resonance', 'dao_reverse'] as const;
const OFFENSIVE_IDS = ['dao_sword', 'dao_burst'] as const;

function findLowestOwned(configId: string): { loc: 'board' | 'hand'; level: number; ring?: number; slot?: number; handIdx?: number } | null {
  const rule = currentRule();
  let best: { loc: 'board' | 'hand'; level: number; ring?: number; slot?: number; handIdx?: number } | null = null;
  for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const n = board[r].slots[s];
      if (n && n.configId === configId && n.level < 5) {
        if (!best || n.level < best.level) best = { loc: 'board', level: n.level, ring: r, slot: s };
      }
    }
  }
  hand.forEach((c, idx) => {
    if (c.configId === configId && c.level < 5) {
      if (!best || c.level < best.level) best = { loc: 'hand', level: c.level, handIdx: idx };
    }
  });
  return best;
}

function hasMaxOwned(configId: string): boolean {
  const rule = currentRule();
  for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const n = board[r].slots[s];
      if (n && n.configId === configId && n.level >= 5) return true;
    }
  }
  return hand.some((c) => c.configId === configId && c.level >= 5);
}

function buildUpgradeOption(configId: string): DaoUpgradeOption {
  const found = findLowestOwned(configId);
  const nextRule = getStageRule(Math.min(TOTAL_STAGES - 1, stageIndex + 1));
  const baseNewLv = Math.min(5, 1 + Math.floor(nextRule.realmIndex * 0.75));
  const maxed = !found && hasMaxOwned(configId);
  const fromLevel = found ? found.level : maxed ? 5 : 0;
  const toLevel = found ? Math.min(5, found.level + 1) : maxed ? 5 : baseNewLv;
  const preview = createDao(configId, toLevel, 'preview');
  return {
    configId,
    name: preview.name,
    category: preview.category,
    fromLevel,
    toLevel,
    description: preview.description,
    ownedLocation: found ? found.loc : maxed ? 'board' : 'new',
  };
}

/** 过关奖励：生成 3 枚功能性道韵升阶选项 + 2 枚攻击性道韵升阶选项（每类各选 1 枚） */
export function getStageUpgradeChoices(rng: () => number = Math.random): {
  functional: DaoUpgradeOption[];
  offensive: DaoUpgradeOption[];
} {
  const funcPool = [...FUNCTIONAL_IDS];
  for (let i = funcPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [funcPool[i], funcPool[j]] = [funcPool[j], funcPool[i]];
  }
  // 优先展示已拥有的功能道韵，方便直接原地升阶并补充手牌
  funcPool.sort((a, b) => Number(!!findLowestOwned(b)) - Number(!!findLowestOwned(a)));
  return {
    functional: funcPool.slice(0, 3).map(buildUpgradeOption),
    offensive: OFFENSIVE_IDS.map(buildUpgradeOption),
  };
}

/** 应用单枚道韵奖励：若阵上/手牌已有未满阶则原地升 1 阶，同时必向手牌发放 1 枚升阶后的新道韵供布入新环 */
export function applyDaoUpgrade(configId: string): DaoRhyme {
  const found = findLowestOwned(configId);
  const nextRule = getStageRule(Math.min(TOTAL_STAGES - 1, stageIndex + 1));
  const baseNewLv = Math.min(5, 1 + Math.floor(nextRule.realmIndex * 0.75));
  const maxed = !found && hasMaxOwned(configId);
  const toLevel = found ? Math.min(5, found.level + 1) : maxed ? 5 : baseNewLv;

  if (found && found.loc === 'board' && found.ring !== undefined && found.slot !== undefined) {
    board[found.ring].slots[found.slot] = createDao(configId, toLevel, nextStageUid('upg'));
  } else if (found && found.loc === 'hand' && found.handIdx !== undefined) {
    hand[found.handIdx] = createDao(configId, toLevel, nextStageUid('upg'));
  }

  const granted = createDao(configId, toLevel, nextStageUid('loot'));
  hand.push(granted);
  return granted;
}

/** 完成过关 1功能+1攻击 升级后推进至下一关并解锁新环 */
export function advanceStageAfterUpgrades(funcId: string, offId: string): StageRule {
  applyDaoUpgrade(funcId);
  applyDaoUpgrade(offId);
  stageIndex += 1;
  const nr = currentRule();
  board[nr.unlockedRings - 1].unlocked = true;
  const heal = 45 + nr.realmIndex * 35;
  maxQi = Math.max(maxQi, 100 + nr.realmIndex * 90);
  qi = Math.min(maxQi, qi + heal);
  pendingRelicChoices = [];
  runStatus = 'PLAYING';
  return nr;
}

// ============================================================
// 过关奖励重设计：道途秘匣（三选一，每匣 5 枚道韵 + 宗门同道升阶 + 超额破障加赏）
// 匹配每关 +9 槽位节奏，兼顾流派抉择与低操作负担
// ============================================================
export interface StageRewardPack {
  id: string;
  title: string;
  tag: string;
  desc: string;
  signatureConfigId: string;
  signatureName: string;
  daos: DaoRhyme[];
  bonusDao: DaoRhyme | null;
  qiHeal: number;
}

const ARCHETYPE_PACKS: readonly {
  id: string;
  title: string;
  tag: string;
  desc: string;
  signatureConfigId: string;
  ids: readonly string[];
  healBonus: number;
}[] = [
  {
    id: 'pack_sword',
    title: '青竹剑雨匣',
    tag: '多段剑阵',
    desc: '分光叠剑雨，瞬蓄多发万剑齐射；本匣同道万剑诀额外+1阶',
    signatureConfigId: 'dao_sword',
    ids: ['dao_sword', 'dao_sword', 'dao_chain', 'dao_crit', 'dao_gather'],
    healBonus: 0,
  },
  {
    id: 'pack_thunder',
    title: '极境劫雷匣',
    tag: '暴击核爆',
    desc: '聚灵锋芒叠满倍率，灵爆术一击破障；本匣同道灵爆术额外+1阶',
    signatureConfigId: 'dao_burst',
    ids: ['dao_burst', 'dao_burst', 'dao_gather', 'dao_crit', 'dao_chain'],
    healBonus: 10,
  },
  {
    id: 'pack_gather',
    title: '太虚聚灵匣',
    tag: '厚积薄发',
    desc: '双聚灵奠定海量基础气，配周天共鸣滚雪球；额外多回真气',
    signatureConfigId: 'dao_gather',
    ids: ['dao_gather', 'dao_gather', 'dao_crit', 'dao_resonance', 'dao_sword'],
    healBonus: 28,
  },
  {
    id: 'pack_ascend',
    title: '九霄升维匣',
    tag: '概率跃迁',
    desc: '双升维博高额跃迁倍率，联动周天道韵爆发；本匣升维额外+1阶',
    signatureConfigId: 'dao_jump',
    ids: ['dao_jump', 'dao_jump', 'dao_resonance', 'dao_chain', 'dao_burst'],
    healBonus: 15,
  },
  {
    id: 'pack_reverse',
    title: '颠倒永动匣',
    tag: '逆流循环',
    desc: '逆流倒灌配合分光多束，反复冲刷阵眼叠满连携蓄势',
    signatureConfigId: 'dao_reverse',
    ids: ['dao_reverse', 'dao_chain', 'dao_crit', 'dao_gather', 'dao_sword'],
    healBonus: 15,
  },
];

export function getStageRewardPacks(rng: () => number = Math.random): StageRewardPack[] {
  const nextRule = getStageRule(Math.min(TOTAL_STAGES - 1, stageIndex + 1));
  const baseLv = Math.min(5, 1 + Math.floor(nextRule.realmIndex * 0.75));
  const sigLv = Math.min(5, baseLv + 1);
  const healBase = 48 + nextRule.realmIndex * 36;

  const pool = [...ARCHETYPE_PACKS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return pool.slice(0, 3).map((tpl) => {
    const sigPreview = createDao(tpl.signatureConfigId, sigLv, 'preview_sig');
    let upgradedFirstSig = false;
    const daos = tpl.ids.map((id) => {
      let lv = baseLv;
      if (id === tpl.signatureConfigId && !upgradedFirstSig) {
        lv = sigLv;
        upgradedFirstSig = true;
      } else if (rng() < 0.25) {
        lv = Math.min(5, baseLv + 1);
      }
      return createDao(id, lv, nextStageUid('pack'));
    });

    const bonusId = tpl.ids[Math.floor(rng() * tpl.ids.length)];
    const bonusDao = lastClearOverkill ? createDao(bonusId, sigLv, nextStageUid('overkill')) : null;

    return {
      id: tpl.id,
      title: tpl.title,
      tag: tpl.tag,
      desc: tpl.desc,
      signatureConfigId: tpl.signatureConfigId,
      signatureName: sigPreview.name,
      daos,
      bonusDao,
      qiHeal: healBase + tpl.healBonus,
    };
  });
}

export function consumeRewardReroll(): boolean {
  if (rewardRerollsLeft <= 0) return false;
  rewardRerollsLeft -= 1;
  return true;
}

/** 领取道途秘匣：入手 5 枚道韵（超额破障 +1 枚共 6 枚）+ 原地升阶 1 枚同道阵眼 + 解锁新环 */
export function advanceStageWithPack(pack: StageRewardPack): { nextRule: StageRule; addedCount: number; upgradedName: string | null } {
  let upgradedName: string | null = null;
  const found = findLowestOwned(pack.signatureConfigId);
  if (found) {
    const toLv = Math.min(5, found.level + 1);
    const upg = createDao(pack.signatureConfigId, toLv, nextStageUid('sig_upg'));
    if (found.loc === 'board' && found.ring !== undefined && found.slot !== undefined) {
      board[found.ring].slots[found.slot] = upg;
    } else if (found.loc === 'hand' && found.handIdx !== undefined) {
      hand[found.handIdx] = upg;
    }
    upgradedName = upg.name;
  }

  const allNew = pack.bonusDao ? [...pack.daos, pack.bonusDao] : [...pack.daos];
  hand.push(...allNew);

  stageIndex += 1;
  const nr = currentRule();
  board[nr.unlockedRings - 1].unlocked = true;
  const bonuses = getAppliedTalentBonuses(loadKarmaProfile().unlockedTalents);
  maxQi = Math.max(maxQi, 100 + nr.realmIndex * 90 + bonuses.initialQi);
  qi = Math.min(maxQi, qi + pack.qiHeal);
  pendingRelicChoices = [];
  lastClearOverkill = false;
  rewardRerollsLeft = 1;
  runStatus = 'PLAYING';
  return { nextRule: nr, addedCount: allNew.length, upgradedName };
}

/** 一键速布：将手牌按「增幅 → 传导 → 释放」顺序自动填入当前活跃环空槽，减少重复点选 */
export function quickFillActiveRing(): number {
  if (playback || runStatus !== 'PLAYING' || hand.length === 0) return 0;
  const rule = currentRule();
  const order: Record<DaoRhyme['category'], number> = { AMPLIFY: 0, CONDUCT: 1, RELEASE: 2 };
  const sorted = [...hand].sort((a, b) => order[a.category] - order[b.category] || b.level - a.level);

  const emptySlots: SlotRef[] = [];
  // 优先填最新解锁的外环，再补内层活跃环
  for (let r = rule.unlockedRings - 1; r >= rule.lockedRings; r--) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      if (!board[r].slots[s]) emptySlots.push({ ring: r, slot: s });
    }
  }

  const count = Math.min(sorted.length, emptySlots.length);
  for (let i = 0; i < count; i++) {
    const card = sorted[i];
    const slot = emptySlots[i];
    board[slot.ring].slots[slot.slot] = card;
    const hIdx = hand.findIndex((c) => c.uid === card.uid);
    if (hIdx >= 0) hand.splice(hIdx, 1);
  }
  selectedCardUid = null;
  return count;
}

// ============================================================
// 神识遁走换敌 & 战后「杀人夺宝 + 修为加购」一体化逻辑
// ============================================================
function buildLootOffer(
  defeated: OpponentProfile,
  ownedTreasures: readonly string[],
  curStageIdx: number,
  overkill: boolean,
  rng: () => number = Math.random,
): LootOffer {
  const ownedSet = new Set(ownedTreasures);
  const foeTreasureOptions = defeated.treasures.filter((id) => !ownedSet.has(id));

  const daoPool = [...defeated.allDaos];
  for (let i = daoPool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [daoPool[i], daoPool[j]] = [daoPool[j], daoPool[i]];
  }
  const wantCount = overkill ? 5 : 4;
  const freeDaos = daoPool.slice(0, wantCount).map((d) => createDao(d.configId, d.level, nextStageUid('steal_dao')));
  while (freeDaos.length < wantCount) {
    const id = ALL_DAO_IDS[Math.floor(rng() * ALL_DAO_IDS.length) % ALL_DAO_IDS.length];
    freeDaos.push(createDao(id, Math.min(5, 1 + Math.floor(curStageIdx / 3)), nextStageUid('steal_dao')));
  }

  const mysteryCandidates = ALL_TREASURE_IDS.filter((id) => !ownedSet.has(id) && !foeTreasureOptions.includes(id));
  const mysteryTreasureId = mysteryCandidates.length > 0
    ? mysteryCandidates[Math.floor(rng() * mysteryCandidates.length)]
    : null;
  const baseScale = 1 + Math.floor(curStageIdx / 3) * 0.35;
  const marketPrice = (basePrice: number, share: number) =>
    Math.round(Math.max(basePrice * baseScale, defeated.maxCultivation * share));

  return {
    foeName: defeated.name,
    foeTreasureOptions,
    freeDaos,
    claimedFreeTreasureId: null,
    claimedFreeDaos: false,
    extraStealPrice: marketPrice(55, 0.08),
    boughtExtraSteal: false,
    charmUpgradePrice: marketPrice(45, 0.06),
    boughtCharmUpgrade: false,
    mysteryTreasureId,
    mysteryTreasurePrice: mysteryTreasureId ? marketPrice(getTreasureConfig(mysteryTreasureId).price, 0.10) : 80,
    boughtMysteryTreasure: false,
  };
}

function addTreasureAndCheckForge(treasureId: string): RecipeConfig[] {
  const beforeForged = new Set(evaluateTreasures(treasures).forgedRecipes.map((r) => r.id));
  if (!treasures.includes(treasureId)) {
    treasures.push(treasureId);
  }
  const afterForged = evaluateTreasures(treasures).forgedRecipes;
  return afterForged.filter((r) => !beforeForged.has(r.id));
}

/** 消耗少量修为「神识遁走」，避开天胡魔头并重新搜寻一名本关魔修（至少保留 1 点修为） */
function getFleeCost(): number {
  return Math.max(12 + stageIndex * 6, Math.round(currentRule().foePowerTarget * 0.02));
}

export function fleeAndRerollOpponent(rng: () => number = Math.random): { ok: boolean; cost: number; opponent: OpponentProfile } {
  const cost = getFleeCost();
  if (stacked || playback || runStatus !== 'PLAYING' || qi <= cost) {
    return { ok: false, cost, opponent };
  }
  qi = Math.max(1, qi - cost);
  const rule = currentRule();
  opponent = generateOpponent(stageIndex, rule.unlockedRings, rng);
  return { ok: true, cost, opponent };
}

/** 战后免费夺宝：选择 1 件魔修天材地宝，并同时掠夺魔修的 4~5 枚真实道韵入囊 */
export function claimFreeLootTreasure(treasureId: string | null): { ok: boolean; newlyForged: RecipeConfig[]; daosAdded: number } {
  if (runStatus !== 'REWARD' || !pendingLoot || pendingLoot.claimedFreeDaos) return { ok: false, newlyForged: [], daosAdded: 0 };
  const options = pendingLoot.foeTreasureOptions;
  if (treasureId === null ? options.length > 0 : !options.includes(treasureId)) {
    return { ok: false, newlyForged: [], daosAdded: 0 };
  }
  pendingLoot.claimedFreeTreasureId = treasureId;
  pendingLoot.claimedFreeDaos = true;
  hand.push(...pendingLoot.freeDaos);
  const newlyForged = treasureId === null ? [] : addTreasureAndCheckForge(treasureId);
  return { ok: true, newlyForged, daosAdded: pendingLoot.freeDaos.length };
}

/** 修为加购 1：压血强夺魔修身上另一件天材地宝（底线保留 1 点修为） */
export function buyExtraLootTreasure(treasureId: string): { ok: boolean; newlyForged: RecipeConfig[] } {
  if (!pendingLoot?.claimedFreeDaos || pendingLoot.boughtExtraSteal) return { ok: false, newlyForged: [] };
  if (qi <= pendingLoot.extraStealPrice) return { ok: false, newlyForged: [] };
  if (!pendingLoot.foeTreasureOptions.includes(treasureId) || treasures.includes(treasureId)) return { ok: false, newlyForged: [] };
  qi = Math.max(1, qi - pendingLoot.extraStealPrice);
  pendingLoot.boughtExtraSteal = true;
  const newlyForged = addTreasureAndCheckForge(treasureId);
  return { ok: true, newlyForged };
}

/** 修为加购 2：灵火淬炼——花修为给最低阶的已拥有道韵直接升 1 阶（底线保留 1 点修为） */
export function buyLootCharmUpgrade(): { ok: boolean; upgraded: DaoRhyme | null } {
  if (!pendingLoot || pendingLoot.boughtCharmUpgrade) return { ok: false, upgraded: null };
  if (qi <= pendingLoot.charmUpgradePrice) return { ok: false, upgraded: null };
  const rule = currentRule();
  let best: { loc: 'board' | 'hand'; level: number; ring?: number; slot?: number; handIdx?: number; configId: string } | null = null;
  for (let r = rule.lockedRings; r < rule.unlockedRings; r++) {
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const n = board[r].slots[s];
      if (n && n.level < 5 && (!best || n.level < best.level)) {
        best = { loc: 'board', level: n.level, ring: r, slot: s, configId: n.configId };
      }
    }
  }
  hand.forEach((c, idx) => {
    if (c.level < 5 && (!best || c.level < best.level)) {
      best = { loc: 'hand', level: c.level, handIdx: idx, configId: c.configId };
    }
  });
  if (!best) return { ok: false, upgraded: null };

  qi = Math.max(1, qi - pendingLoot.charmUpgradePrice);
  pendingLoot.boughtCharmUpgrade = true;
  const upg = createDao(best.configId, best.level + 1, nextStageUid('forge_upg'));
  if (best.loc === 'board' && best.ring !== undefined && best.slot !== undefined) {
    board[best.ring].slots[best.slot] = upg;
  } else if (best.loc === 'hand' && best.handIdx !== undefined) {
    hand[best.handIdx] = upg;
  }
  return { ok: true, upgraded: upg };
}

/** 修为加购 3：秘境奇珍——花修为买下额外 1 件天材地宝（底线保留 1 点修为） */
export function buyLootMysteryTreasure(): { ok: boolean; newlyForged: RecipeConfig[] } {
  if (!pendingLoot || pendingLoot.boughtMysteryTreasure || !pendingLoot.mysteryTreasureId) {
    return { ok: false, newlyForged: [] };
  }
  if (qi <= pendingLoot.mysteryTreasurePrice) return { ok: false, newlyForged: [] };
  qi = Math.max(1, qi - pendingLoot.mysteryTreasurePrice);
  pendingLoot.boughtMysteryTreasure = true;
  const newlyForged = addTreasureAndCheckForge(pendingLoot.mysteryTreasureId);
  return { ok: true, newlyForged };
}

/** 领完夺宝战利品后踏入下一关：解锁新环 + 生成下一关高一环对称魔修 */
export function proceedToNextStageAfterLoot(rng: () => number = Math.random): StageRule | null {
  if (runStatus !== 'REWARD' || !pendingLoot?.claimedFreeDaos) return null;
  stageIndex += 1;
  const nr = currentRule();
  board[nr.unlockedRings - 1].unlocked = true;
  opponent = generateOpponent(stageIndex, nr.unlockedRings, rng);
  pendingLoot = null;
  pendingRelicChoices = [];
  lastClearOverkill = false;
  rewardRerollsLeft = 1;
  runStatus = 'PLAYING';
  return nr;
}
