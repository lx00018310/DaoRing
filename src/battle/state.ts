// ============================================================
// 斗法模式 · 纯状态与状态转换层（零 DOM / 零 Canvas 依赖，可独立单测）
// Phase 1：加入本世总修为、连携账本、功德结算、天赋增益与灵宝接入
// ============================================================
import { ALL_DAO_IDS, ALL_RELIC_IDS, BOARD, createDao, getRelicConfig } from '../config';
import { simulateBoardTick } from '../engine';
import { getAppliedTalentBonuses, settleRunKarma } from '../karma';
import { loadKarmaProfile, saveKarmaProfile } from '../storage';
import type { DaoRhyme, GameState, KarmaProfile, RelicConfig, RingTrack, RunStats } from '../types';
import { formatQi, shortName } from './daoVisual';
import { buildTimeline, pulseStateAt, type Beat, type SlotRef, type Timeline } from './timeline';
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

export interface Playback {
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
  triggerCounts: Map<string, number>;
  releaseStreak: number;
  slotCombo: Map<string, { count: number; lastClock: number }>;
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

export interface BattleStateSnapshot {
  readonly stageIndex: number;
  readonly qi: number;
  readonly maxQi: number;
  readonly maxSingleQi: number;
  readonly totalCultivation: number;
  readonly runStats: Readonly<RunStats>;
  readonly relics: readonly string[];
  readonly pendingRelicChoices: readonly RelicConfig[];
  readonly ledger: readonly LedgerEntry[];
  readonly lastTurnSummary: Readonly<{ baseQi: number; mult: number; totalQi: number }> | null;
  readonly runStatus: RunStatus;
  readonly board: readonly RingTrack[];
  readonly hand: readonly DaoRhyme[];
  readonly selectedCardUid: string | null;
  readonly hoveredSlot: SlotRef | null;
  readonly inspectedSlot: SlotRef | null;
  readonly playback: Playback | null;
  readonly camera: Readonly<CameraState>;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
export const CULTIVATION_MILESTONES = [1e4, 1e5, 1e6, 1e7, 1e8] as const;

let stageIndex = 0;
let qi = 100;
let maxQi = 100;
let maxSingleQi = 0;
let totalCultivation = 0;
let runStats: RunStats = emptyStats();
let relics: string[] = [];
let pendingRelicChoices: RelicConfig[] = [];
let ledger: LedgerEntry[] = [];
let lastTurnSummary: { baseQi: number; mult: number; totalQi: number } | null = null;
let karmaSettled: KarmaResult | null = null;

let runStatus: RunStatus = 'PLAYING';
let board: RingTrack[] = [];
let hand: DaoRhyme[] = [];
let selectedCardUid: string | null = null;
let hoveredSlot: SlotRef | null = null;
let inspectedSlot: SlotRef | null = null;
let playback: Playback | null = null;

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
  return getStageRule(stageIndex);
}

export function getBattleState(): BattleStateSnapshot {
  return {
    stageIndex,
    qi,
    maxQi,
    maxSingleQi,
    totalCultivation,
    runStats,
    relics,
    pendingRelicChoices,
    ledger,
    lastTurnSummary,
    runStatus,
    board,
    hand,
    selectedCardUid,
    hoveredSlot,
    inspectedSlot,
    playback,
    camera,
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

export function startNewRunState(rng: () => number = Math.random): void {
  const profile = loadKarmaProfile();
  const bonuses = getAppliedTalentBonuses(profile.unlockedTalents);

  stageIndex = 0;
  maxQi = 100 + bonuses.initialQi;
  qi = maxQi;
  maxSingleQi = 0;
  totalCultivation = 0;
  runStats = emptyStats();
  relics = [];
  pendingRelicChoices = [];
  ledger = [];
  lastTurnSummary = null;
  karmaSettled = null;
  runStatus = 'PLAYING';
  board = createTwelveRingBoard(1);
  hand = createOpeningHand();

  for (let i = 0; i < bonuses.initialHand; i++) {
    const id = ALL_DAO_IDS[Math.floor(rng() * ALL_DAO_IDS.length)];
    hand.push(createDao(id, 1, nextStageUid('talent_hand')));
  }

  selectedCardUid = null;
  inspectedSlot = null;
  playback = null;
}

export function jumpToStageState(targetIdx: number): StageRule {
  const profile = loadKarmaProfile();
  const bonuses = getAppliedTalentBonuses(profile.unlockedTalents);
  stageIndex = Math.max(0, Math.min(TOTAL_STAGES - 1, targetIdx));
  const rule = currentRule();
  maxQi = 100 + rule.realmIndex * 90 + bonuses.initialQi;
  qi = maxQi;
  runStatus = 'PLAYING';
  pendingRelicChoices = [];
  ledger = [];
  lastTurnSummary = null;
  karmaSettled = null;
  board = createTwelveRingBoard(rule.unlockedRings);

  const put = (r: number, s: number, id: string, lv: number) => {
    if (r < rule.unlockedRings) board[r].slots[s] = createDao(id, Math.min(5, lv), nextStageUid('pre'));
  };
  for (let r = 0; r < rule.lockedRings; r++) {
    const lv = Math.min(5, 1 + Math.floor(r / 2));
    put(r, 0, 'dao_gather', lv);
    put(r, 2, 'dao_chain', lv);
    put(r, 4, 'dao_jump', lv);
    put(r, 6, 'dao_crit', lv);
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
  selectedCardUid = null;
  inspectedSlot = null;
  playback = null;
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
  const rule = currentRule();
  const fakeGameState: GameState = {
    realm: rule.realmIndex,
    subStage: 0,
    currentQi: qi,
    stageThreshold: rule.threshold,
    turnCountInStage: 1,
    nextQiCost: rule.turnCost,
    appliedTalents: loadKarmaProfile().unlockedTalents,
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
  const profile = loadKarmaProfile();
  const { karmaGained, updatedProfile } = settleRunKarma(fakeGameState, profile);
  saveKarmaProfile(updatedProfile);
  karmaSettled = { karmaGained, profile: updatedProfile };
  return karmaSettled;
}

function recordLedgerEntry(beat: Beat): void {
  if (beat.kind === 'expire') return;
  const seq = ledger.length + 1;
  const tag = CIRCLED_NUMS[seq - 1] ?? `${seq}`;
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
  const rule = currentRule();
  qi = Math.max(0, qi - rule.turnCost);
  runStats.turnsPlayed += 1;
  selectedCardUid = null;
  inspectedSlot = null;
  ledger = [];
  lastTurnSummary = null;

  const sim = simulateBoardTick(board, rng, { relics: [...relics], fullCycleMode: true });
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
    triggerCounts: new Map(),
    releaseStreak: 0,
    slotCombo: new Map(),
  };
  return playback;
}

export interface BeatContext {
  configId: string;
  triggerCount: number;
  releaseStreak: number;
}

export interface PlaybackTickCallbacks {
  onEmptyConduit: (ring: number, slot: number) => void;
  onBeat: (beat: Beat, ctx: BeatContext) => void;
  onHudUpdate: (base: number, mult: number, total: number) => void;
  onCultivationChanged?: (prev: number, next: number, crossedMilestone: number | null) => void;
  onPlaybackComplete: (totalQi: number, outcome: 'ASCENDED' | 'REWARD' | 'COUNTER') => void;
}

export function tickPlayback(dt: number, cb: PlaybackTickCallbacks): void {
  if (!playback) return;
  const rule = currentRule();

  if (!playback.done) {
    const speed = 6.5;
    playback.clock += dt * speed;
    const tl = playback.timeline;

    for (const track of tl.pulses) {
      for (const mv of track.moves) {
        if (Math.abs(playback.clock - (mv.t + 1)) < 0.22) {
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
      const node = board[beat.at.ring]?.slots[beat.at.slot];
      const configId = node?.configId ?? (beat.releaseName?.includes('剑') ? 'dao_sword' : 'dao_burst');
      const nextCount = (playback.triggerCounts.get(configId) ?? 0) + 1;
      playback.triggerCounts.set(configId, nextCount);
      const prevSlot = playback.slotCombo.get(key);
      const slotCount = prevSlot && playback.clock - prevSlot.lastClock < 3.25 ? prevSlot.count + 1 : 1;
      playback.slotCombo.set(key, { count: slotCount, lastClock: playback.clock });

      if (beat.kind === 'release') {
        playback.releaseStreak += 1;
        if (beat.qi) playback.shownQi += beat.qi;
      }
      recordLedgerEntry(beat);
      cb.onBeat(beat, { configId, triggerCount: nextCount, releaseStreak: playback.releaseStreak });
      const track = tl.pulses.find((p) => p.id === beat.pulseId);
      if (track) {
        const st = pulseStateAt(track, beat.t);
        if (st) {
          playback.baseQi = Math.max(playback.baseQi, st.power.baseQi);
          playback.mult = Math.max(playback.mult, st.power.multiplier);
        }
      }
      cb.onHudUpdate(playback.baseQi, playback.mult, playback.shownQi);
      playback.beatIdx += 1;
    }

    if (playback.clock >= tl.maxT + 1.4) {
      playback.done = true;
      playback.holdTimer = 0.95;
      cb.onHudUpdate(playback.baseQi, playback.mult, tl.totalQi);
    }
  } else {
    playback.holdTimer -= dt;
    if (playback.holdTimer <= 0) {
      const finalQi = playback.timeline.totalQi;
      const finalBase = playback.baseQi;
      const finalMult = playback.mult;
      playback = null;

      // 累加「本世总修为」与运行统计（永不在回合间清零）
      const prevCult = totalCultivation;
      totalCultivation += finalQi;
      runStats.totalQiGenerated = totalCultivation;
      if (finalQi > maxSingleQi) maxSingleQi = finalQi;
      runStats.highestSingleQi = maxSingleQi;
      lastTurnSummary = { baseQi: finalBase, mult: finalMult, totalQi: finalQi };

      const crossed = CULTIVATION_MILESTONES.find((m) => prevCult < m && totalCultivation >= m) ?? null;
      cb.onCultivationChanged?.(prevCult, totalCultivation, crossed);

      if (finalQi >= rule.threshold) {
        runStats.stagesCleared += 1;
        if (stageIndex >= TOTAL_STAGES - 1) {
          runStatus = 'ASCENDED';
          cb.onPlaybackComplete(finalQi, 'ASCENDED');
        } else {
          runStatus = 'REWARD';
          rollBreakthroughRelics(stageIndex + 1);
          cb.onPlaybackComplete(finalQi, 'REWARD');
        }
      } else {
        cb.onPlaybackComplete(finalQi, 'COUNTER');
      }
    }
  }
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
