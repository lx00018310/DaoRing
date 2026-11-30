// ============================================================
// 斗法模式 · 纯状态与状态转换层（零 DOM / 零 Canvas 依赖，可独立单测）
// ============================================================
import { BOARD, createDao } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, RingTrack } from '../types';
import { shortName } from './daoVisual';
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

export interface BattleStateSnapshot {
  readonly stageIndex: number;
  readonly qi: number;
  readonly maxQi: number;
  readonly maxSingleQi: number;
  readonly runStatus: RunStatus;
  readonly board: readonly RingTrack[];
  readonly hand: readonly DaoRhyme[];
  readonly selectedCardUid: string | null;
  readonly hoveredSlot: SlotRef | null;
  readonly inspectedSlot: SlotRef | null;
  readonly playback: Playback | null;
  readonly camera: Readonly<CameraState>;
}

let stageIndex = 0;
let qi = 100;
let maxQi = 100;
let maxSingleQi = 0;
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

export function startNewRunState(): void {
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
}

export function jumpToStageState(targetIdx: number): StageRule {
  stageIndex = Math.max(0, Math.min(TOTAL_STAGES - 1, targetIdx));
  const rule = currentRule();
  maxQi = 100 + rule.realmIndex * 90;
  qi = maxQi;
  runStatus = 'PLAYING';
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

export function applyRewardAndAdvance(daos: DaoRhyme[], qiHeal: number): StageRule {
  hand.push(...daos);
  stageIndex += 1;
  const nr = currentRule();
  board[nr.unlockedRings - 1].unlocked = true;
  maxQi = Math.max(maxQi, 100 + nr.realmIndex * 90);
  qi = Math.min(maxQi, qi + qiHeal);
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

export function startZhouTianPlayback(rng: () => number = Math.random): Playback | null {
  if (playback || runStatus !== 'PLAYING') return null;
  const rule = currentRule();
  qi = Math.max(0, qi - rule.turnCost);
  selectedCardUid = null;
  inspectedSlot = null;

  const sim = simulateBoardTick(board, rng, { relics: [] });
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
  return playback;
}

export interface PlaybackTickCallbacks {
  onEmptyConduit: (ring: number, slot: number) => void;
  onBeat: (beat: Beat) => void;
  onHudUpdate: (base: number, mult: number, total: number) => void;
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
      playback.triggeredNodes.add(slotKey(beat.at.ring, beat.at.slot));
      if (beat.kind === 'release' && beat.qi) {
        playback.shownQi += beat.qi;
      }
      cb.onBeat(beat);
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
      playback = null;
      if (finalQi > maxSingleQi) maxSingleQi = finalQi;
      if (finalQi >= rule.threshold) {
        if (stageIndex >= TOTAL_STAGES - 1) {
          runStatus = 'ASCENDED';
          cb.onPlaybackComplete(finalQi, 'ASCENDED');
        } else {
          runStatus = 'REWARD';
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
