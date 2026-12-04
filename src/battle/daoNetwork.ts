// ============================================================
// DaoRing · 108 眼多分支光波引擎 + 三阶物理对撞链（金丹 / 元婴 / 神念）
// - 金丹(S04+)：主波至金丹环(Ring 3)分出 50% 顺行回环波从第 1 环重跑
// - 元婴(S07+)：主波至元婴环(Ring 6, 孔位递增)分出阴阳逆行波；首次交汇(jinDanIdx >= yinYangIdx)
//   触发「阴阳和合」永久逆变（太极聚渊 / 阴阳锋芒 / 混沌奇点），后续战斗永久生效
// - 神念(S10+)：阴阳和合逆变瞬间触发「周天坍缩」，同花色全盘齐鸣触发一次
// ============================================================
import type { DaoSuit, MutatedKind, RingEffect, RingTrack, SimulationLogEntry } from '../types';
import type { SlotRef } from './timeline';
import { DAO_SUITS, SUITS } from './daoDeck';
import { SLOTS_PER_RING } from './twelveStages';

export interface NetworkEdge {
  from: SlotRef;
  to: SlotRef;
  kind: 'branch' | 'echo' | 'resonance';
}

interface RingStep {
  at: SlotRef;
  suit?: DaoSuit;
  effect?: RingEffect;
  mutated?: MutatedKind;
  next?: SlotRef;
  rewind?: boolean;
  split?: { id: number; to: SlotRef; label?: string };
}

type ElementValues = Record<DaoSuit, number>;

const emptyElements = (): ElementValues => ({ mountain: 0, river: 0, star: 0, moon: 0, thunder: 0, flame: 0 });
const slotRef = (index: number): SlotRef => ({ ring: Math.floor(index / SLOTS_PER_RING), slot: index % SLOTS_PER_RING });

interface RingPath {
  id: number;
  role: 'main' | 'branch' | 'jindan' | 'yinyang';
  share: number;
  steps: RingStep[];
  values: ElementValues;
  /** 太极聚渊等全象聚灵值（对任意属性均按 ×2 计入） */
  omniValue: number;
  focus: number;
}

export interface YuanYingCollisionEvent {
  index: number;
  at: SlotRef;
  suit: DaoSuit;
  originalKind: RingEffect['kind'];
  mutatedTo: MutatedKind;
}

export interface ShenNianCollapseEvent {
  suit: DaoSuit;
  resonatedSlots: SlotRef[];
  bonusCharge: number;
}

export interface ColliderTraceResult {
  jinDanTriggered: boolean;
  yuanYingCollision: YuanYingCollisionEvent | null;
  shenNianCollapse: ShenNianCollapseEvent | null;
}

export interface DaoNetworkTrace {
  edges: NetworkEdge[];
  paths: RingPath[];
  charge: ElementValues;
  sameSuitPaths: Record<DaoSuit, SlotRef[]>;
  rewindCount: number;
  totalFocus: number;
  collider: ColliderTraceResult;
}

export interface TraceNetworkOptions {
  mutatedNodes?: ReadonlyMap<number, MutatedKind>;
  collider?: {
    stageIndex: number;
    yuanYingSlot: number;
    active: boolean;
  };
  modifiers?: {
    branchShareOverride?: number;
    extraSplitPerBranch?: boolean;
    allowDoubleRewind?: boolean;
    ignoreCounterPenalty?: boolean;
    doubleGather?: boolean;
  };
}

export function determineMutationKind(effect: RingEffect | undefined): MutatedKind {
  if (!effect || effect.kind === 'gather') return 'taiji_gather';
  if (effect.kind === 'focus') return 'yinyang_focus';
  return 'chaos_singularity';
}

export const MUTATED_LABELS: Record<MutatedKind, { name: string; desc: string }> = {
  taiji_gather: { name: '太极聚渊', desc: '底值翻倍且全象通吃（任意属性皆按 ×2 吸收）' },
  yinyang_focus: { name: '阴阳锋芒', desc: '锋芒翻倍且额外分出 1 道分支光波' },
  chaos_singularity: { name: '混沌奇点', desc: '分支结算升至 ×0.40（或回溯允许触发 2 次）' },
};

function elementWeight(suit: DaoSuit, artSuit: DaoSuit, ignoreCounterPenalty = false): number {
  if (suit === artSuit) return 2;
  if (SUITS[suit].counters === artSuit) return ignoreCounterPenalty ? 0.5 : -0.5;
  return 0.5;
}

function pathCharge(path: RingPath, suit: DaoSuit, ignoreCounterPenalty = false): number {
  if (path.share <= 0) return 0;
  const base =
    DAO_SUITS.reduce((total, type) => total + path.values[type] * elementWeight(type, suit, ignoreCounterPenalty), 0) +
    path.omniValue * 2;
  return (base * (100 + path.focus) * path.share) / 100;
}

export function traceDaoNetwork(board: readonly RingTrack[], options?: TraceNetworkOptions): DaoNetworkTrace {
  const cells = board.filter(ring => ring.unlocked).flatMap(ring => ring.slots);
  const destinations = new Map<number, number>();
  const edges: NetworkEdge[] = [];
  const mutatedMap = options?.mutatedNodes;
  const mods = options?.modifiers;
  const colliderCfg = options?.collider;

  const nextBySuit = new Map<DaoSuit, number>();
  for (let i = cells.length - 1; i >= 0; i--) {
    const cell = cells[i];
    if (!cell?.suit || !cell.ringEffect) continue;
    const kind = cell.ringEffect.kind;
    const to =
      kind === 'split'
        ? i + 1
        : kind === 'resonance'
          ? nextBySuit.get(cell.suit)
          : kind === 'rewind'
            ? i - SLOTS_PER_RING
            : undefined;
    if (to !== undefined && to >= 0 && to < cells.length) {
      destinations.set(i, to);
      const edgeKind = kind === 'rewind' ? 'echo' : kind === 'split' ? 'branch' : 'resonance';
      edges.push({ from: slotRef(i), to: slotRef(to), kind: edgeKind });
    }
    nextBySuit.set(cell.suit, i);
  }

  const paths: RingPath[] = [{ id: 0, role: 'main', share: 1, steps: [], values: emptyElements(), omniValue: 0, focus: 0 }];
  const queue: { at: number; activated: Map<number, number>; isReverse?: boolean }[] = [{ at: 0, activated: new Map() }];
  const sameSuitPaths: Record<DaoSuit, SlotRef[]> = {
    mountain: [], river: [], star: [], moon: [], thunder: [], flame: [],
  };

  const canJinDan = !!(colliderCfg?.active && colliderCfg.stageIndex >= 3 && cells.length > 27);
  const canYuanYing = !!(canJinDan && colliderCfg!.stageIndex >= 6 && cells.length > 54);
  const canShenNian = !!(canYuanYing && colliderCfg!.stageIndex >= 9);
  const yuanYingTargetIdx = 54 + ((colliderCfg?.yuanYingSlot ?? 0) % SLOTS_PER_RING);

  let jinDanTriggered = false;
  let jinDanSpawnStep = -1;
  let yuanYingSpawnStep = -1;
  let yuanYingCollision: YuanYingCollisionEvent | null = null;
  let shenNianCollapse: ShenNianCollapseEvent | null = null;
  let rewindCount = 0;

  // 为了保证物理碰撞在本次运转内精确结算，先追踪主路并在到达金丹/元婴环时记录出发时刻
  for (let id = 0; id < queue.length; id++) {
    const start = queue[id];
    const path = paths[id];
    const activated = start.activated;

    // 阴阳逆行波：从 yuanYingTargetIdx 逆向走回碰撞点，无沿途蓄势效果
    if (start.isReverse) {
      const stopAt = yuanYingCollision ? yuanYingCollision.index : 0;
      for (let i = start.at; i >= stopAt; i--) {
        const at = slotRef(i);
        const step: RingStep = { at, suit: cells[i]?.suit, effect: cells[i]?.ringEffect };
        if (i > stopAt) step.next = slotRef(i - 1);
        path.steps.push(step);
      }
      continue;
    }

    let previousSuit: DaoSuit | undefined;
    let sameSuit: SlotRef[] = [];
    let guard = 0;
    const maxSteps = cells.length * 3 + 12;

    for (let i = start.at; i < cells.length && guard < maxSteps; guard++) {
      const cell = cells[i];
      const effect = cell?.ringEffect;
      const mut = mutatedMap?.get(i);
      const at = slotRef(i);
      const step: RingStep = { at, suit: cell?.suit, effect, mutated: mut };
      let next = i + 1;

      // 1. 金丹弹射：主波首次抵达金丹环第 1 眼 (index 27) 时，在对角位置 (+Math.floor(9/2)=4 眼) 启用 50% 金丹光波从第 1 环重跑
      const jdOppositeSlot = (at.slot + Math.floor(SLOTS_PER_RING / 2)) % SLOTS_PER_RING;
      if (id === 0 && canJinDan && !jinDanTriggered && i === 27) {
        jinDanTriggered = true;
        jinDanSpawnStep = path.steps.length;
        const jdId = paths.length;
        step.split = { id: jdId, to: slotRef(jdOppositeSlot), label: '金丹弹射' };
        paths.push({
          id: jdId, role: 'jindan', share: 0.5, steps: [], values: emptyElements(), omniValue: 0, focus: 0,
        });
        queue.push({ at: jdOppositeSlot, activated: new Map() });
      }

      // 2. 元婴双轨对撞：主波首次抵达元婴环递增孔位 (54 + k) 时分出阴阳逆行波，并计算首次交汇点
      if (id === 0 && canYuanYing && yuanYingSpawnStep < 0 && i === yuanYingTargetIdx) {
        yuanYingSpawnStep = path.steps.length;
        // 金丹波在主波走过 (yuanYingSpawnStep - jinDanSpawnStep) 步后，位于 jdPos
        const elapsed = Math.max(0, yuanYingSpawnStep - jinDanSpawnStep);
        const jdOppositeStart = Math.floor(SLOTS_PER_RING / 2);
        const jdPos = Math.min(yuanYingTargetIdx, jdOppositeStart + elapsed);
        // 首次交汇/越过：jinDanIdx >= yinYangIdx → 中点向上取整确保永不擦肩
        const hitIdx = Math.max(0, Math.min(cells.length - 1, Math.ceil((jdPos + yuanYingTargetIdx) / 2)));
        const hitCell = cells[hitIdx];
        const hitSuit: DaoSuit = hitCell?.suit ?? 'mountain';
        const hitEffect = hitCell?.ringEffect;
        const mutatedTo = determineMutationKind(hitEffect);
        yuanYingCollision = {
          index: hitIdx,
          at: slotRef(hitIdx),
          suit: hitSuit,
          originalKind: hitEffect?.kind ?? 'gather',
          mutatedTo,
        };

        const yyId = paths.length;
        step.split = { id: yyId, to: slotRef(yuanYingTargetIdx), label: '阴阳逆行' };
        paths.push({
          id: yyId, role: 'yinyang', share: 0, steps: [], values: emptyElements(), omniValue: 0, focus: 0,
        });
        queue.push({ at: yuanYingTargetIdx, activated: new Map(), isReverse: true });
      }

      if (cell?.suit && effect) {
        const gatherMult = (mods?.doubleGather ? 2 : 1) * (mut === 'taiji_gather' ? 2 : 1);
        if (effect.kind === 'gather') {
          if (mut === 'taiji_gather') {
            path.omniValue += effect.amount * gatherMult;
          } else {
            path.values[cell.suit] += effect.amount * gatherMult;
          }
        }
        if (effect.kind === 'focus') {
          const focusGain = effect.percent * (mut === 'yinyang_focus' ? 2 : 1);
          path.focus += focusGain;
          if (mut === 'yinyang_focus' && id === 0 && i + 1 < cells.length && paths.length < 28) {
            const bId = paths.length;
            if (!step.split) step.split = { id: bId, to: slotRef(i + 1), label: '阴阳锋芒分枝' };
            paths.push({
              id: bId, role: 'branch', share: mods?.branchShareOverride ?? 0.25, steps: [],
              values: { ...path.values }, omniValue: path.omniValue, focus: path.focus,
            });
            queue.push({ at: i + 1, activated: new Map(activated) });
          }
        }

        const dest = destinations.get(i);
        const timesUsed = activated.get(i) ?? 0;
        const maxUses =
          effect.kind === 'rewind'
            ? (mods?.allowDoubleRewind || mut === 'chaos_singularity' ? 2 : 1)
            : 1;

        if (dest !== undefined && timesUsed < maxUses) {
          if (effect.kind === 'rewind') {
            activated.set(i, timesUsed + 1);
            rewindCount += 1;
            next = dest;
            step.rewind = true;
          } else if (id === 0 && paths.length < 32) {
            activated.set(i, timesUsed + 1);
            const baseShare = mut === 'chaos_singularity' ? 0.4 : (mods?.branchShareOverride ?? 0.2);
            const spawnCopies = mods?.extraSplitPerBranch ? 2 : 1;
            for (let c = 0; c < spawnCopies && paths.length < 32; c++) {
              const branchId = paths.length;
              if (c === 0 && !step.split) step.split = { id: branchId, to: slotRef(dest) };
              paths.push({
                id: branchId, role: 'branch', share: baseShare, steps: [],
                values: { ...path.values }, omniValue: path.omniValue, focus: path.focus,
              });
              queue.push({ at: dest, activated: new Map(activated) });
            }
          }
        }
        sameSuit = previousSuit === cell.suit ? [...sameSuit, at] : [at];
        previousSuit = cell.suit;
        if (sameSuit.length > sameSuitPaths[cell.suit].length) sameSuitPaths[cell.suit] = sameSuit;
      } else {
        previousSuit = undefined;
        sameSuit = [];
      }
      if (next < cells.length) step.next = slotRef(next);
      path.steps.push(step);
      i = next;
    }
  }

  // 3. 神念·周天坍缩：阴阳和合发生时，全盘同花色所有已解锁阵眼同时共鸣触发一次
  const charge = emptyElements();
  for (const suit of DAO_SUITS) {
    const raw = paths.reduce((sum, path) => sum + pathCharge(path, suit, !!mods?.ignoreCounterPenalty), 0);
    charge[suit] = Math.max(0, Math.round(raw * 10000) / 10000);
  }

  if (canShenNian && yuanYingCollision) {
    const targetSuit = yuanYingCollision.suit;
    const resonatedSlots: SlotRef[] = [];
    let collapseBase = 0;
    let collapseFocus = 0;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (!cell || cell.suit !== targetSuit || !cell.ringEffect) continue;
      resonatedSlots.push(slotRef(i));
      if (cell.ringEffect.kind === 'gather') collapseBase += cell.ringEffect.amount * 2;
      else if (cell.ringEffect.kind === 'focus') collapseFocus += cell.ringEffect.percent;
      else collapseBase += 55;
    }
    const bonusCharge = Math.round((collapseBase * (100 + collapseFocus)) / 100);
    shenNianCollapse = { suit: targetSuit, resonatedSlots, bonusCharge };
    // 全盘同属性坍缩齐鸣，直接叠加到该属性与主蓄势池
    charge[targetSuit] += bonusCharge;
    for (const s of DAO_SUITS) {
      if (s !== targetSuit) charge[s] += Math.round(bonusCharge * 0.35);
    }
  }

  return {
    edges,
    paths,
    charge,
    sameSuitPaths,
    rewindCount,
    totalFocus: paths[0]?.focus ?? 0,
    collider: {
      jinDanTriggered,
      yuanYingCollision,
      shenNianCollapse,
    },
  };
}

export function buildRingLogs(trace: DaoNetworkTrace, suit: DaoSuit, ignoreCounterPenalty = false): SimulationLogEntry[] {
  const logs: SimulationLogEntry[] = [];
  for (const path of trace.paths) {
    for (const step of path.steps) {
      const { at, effect, next } = step;
      const log = (action: string, detail: string, fields: Partial<SimulationLogEntry> = {}) => {
        logs.push({
          seq: logs.length, pulseId: `P${path.id}`, ringIdx: at.ring, slotIdx: at.slot, action, detail, ...fields,
        });
      };
      if (path.role !== 'yinyang') {
        if (effect?.kind === 'gather' && step.suit) {
          const value =
            step.mutated === 'taiji_gather'
              ? effect.amount * 4
              : effect.amount * elementWeight(step.suit, suit, ignoreCounterPenalty);
          log('RING_CHARGE', step.mutated === 'taiji_gather' ? '太极聚渊' : '聚灵', {
            baseQiDelta: value, sourceRing: at.ring,
            effectName: step.mutated === 'taiji_gather' ? '太极聚渊' : '聚灵',
            configId: 'dao_gather',
          });
        } else if (effect?.kind === 'focus') {
          const pct = effect.percent * (step.mutated === 'yinyang_focus' ? 2 : 1);
          log('RING_CHARGE', step.mutated === 'yinyang_focus' ? '阴阳锋芒' : '锋芒', {
            multiplierDelta: pct / 100, sourceRing: at.ring,
            effectName: step.mutated === 'yinyang_focus' ? '阴阳锋芒' : '锋芒',
            configId: 'dao_crit',
          });
        }
      }
      if (step.split) {
        const name = step.split.label ?? (effect?.kind === 'resonance' ? '共鸣分支' : '分光');
        log('CHAIN_SPLIT', name, {
          spawnedPulseIds: [`P${step.split.id}`],
          spawnedRings: [step.split.to.ring],
          spawnedSlots: [step.split.to.slot],
          sourceRing: at.ring,
          effectName: name,
          configId: effect?.kind === 'resonance' ? 'dao_resonance' : 'dao_chain',
        });
      }
      if (next) {
        const reverse = step.rewind || path.role === 'yinyang';
        const action = reverse ? 'REVERSE_FLOW' : next.ring === at.ring ? 'MOVE' : 'AUTO_ASCEND';
        log(action, path.role === 'yinyang' ? '阴阳逆行' : reverse ? '回溯' : '顺行', {
          fromRing: at.ring, fromSlot: at.slot, toRing: next.ring, toSlot: next.slot,
          ...(reverse && {
            sourceRing: at.ring,
            effectName: path.role === 'yinyang' ? '阴阳逆行' : '回溯',
            configId: 'dao_reverse',
          }),
        });
      } else if (path.role === 'yinyang') {
        const mutName = trace.collider.yuanYingCollision
          ? MUTATED_LABELS[trace.collider.yuanYingCollision.mutatedTo].name
          : '阴阳和合';
        log('RING_SETTLE', `阴阳和合 · 逆变「${mutName}」`, {
          qiDelta: trace.collider.shenNianCollapse?.bonusCharge ?? 0,
          sourceRing: at.ring,
          effectName: trace.collider.shenNianCollapse ? `周天坍缩 · ${mutName}` : `阴阳和合 · ${mutName}`,
          configId: 'dao_resonance',
        });
      } else {
        const name =
          path.role === 'main'
            ? '主路蓄势'
            : path.role === 'jindan'
              ? '金丹弹射 ×0.5'
              : `分支蓄势 ×${path.share.toFixed(2)}`;
        log('RING_SETTLE', name, {
          qiDelta: pathCharge(path, suit, ignoreCounterPenalty),
          sourceRing: at.ring,
          effectName: name,
          configId: 'dao_gather',
        });
      }
    }
  }
  return logs;
}
