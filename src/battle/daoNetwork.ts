// ============================================================
// DaoRing · 108 节点道运动态连接网络（纯逻辑，可独立单测）
// 将原本固定的线性顺环轨道重构为可跃迁、分光、共鸣、回溯的动态脉络网络。
// ============================================================
import type { DaoRhyme, DaoSuit, RingTrack } from '../types';
import type { SlotRef } from './timeline';
import { SLOTS_PER_RING } from './twelveStages';

export type DaoNodeRole = 'leap' | 'branch' | 'resonance' | 'echo' | 'gather' | 'crit' | 'release';

export type NetworkEdgeKind = 'step' | 'leap' | 'branch' | 'echo' | 'resonance';

export interface NetworkEdge {
  from: SlotRef;
  to: SlotRef;
  kind: NetworkEdgeKind;
  suit?: DaoSuit;
  label: string;
}

export interface TracedNode {
  ring: number;
  slot: number;
  index: number;
  rune: DaoRhyme;
  role: DaoNodeRole;
  /** 沿动态路径抵达本眼时的连续同纹长度（跃迁可跨过异纹直接接续同脉） */
  sameSuitStreak: number;
  /** 沿动态路径抵达本眼时的连续异纹交替长度（如 山→川→星→月 = 4） */
  crossSuitStreak: number;
  /** 本周天截至本眼的跨花色切换总次数 */
  suitSwitchesSoFar: number;
  /** 截至本眼的特定对偶花色过渡次数 */
  pairTransitionsSoFar: { mountainRiver: number; starMoon: number };
  /** 截至本眼实际触发的跃迁次数 */
  leapsSoFar: number;
  /** 截至本眼触发的分光支脉次数 */
  branchesSoFar: number;
  /** 截至本眼触发的共鸣枢纽次数 */
  resonancesSoFar: number;
  /** 截至本眼累计的共鸣同纹邻接边数 */
  resonanceLinksSoFar: number;
  /** 截至本眼触发的回溯/折返次数 */
  echoesSoFar: number;
  /** 截至本眼已经过的不重复花色数 (1..4) */
  distinctSuitsSeen: number;
  /** 截至本眼出现过的花色集合 */
  suitsSeen: DaoSuit[];
  /** 当前连续同纹路径 */
  sameSuitRoute: SlotRef[];
  /** 当前连续跨纹路径 */
  crossSuitRoute: SlotRef[];
}

export interface NetworkSummary {
  totalVisited: number;
  totalLeaps: number;
  totalBranches: number;
  totalResonances: number;
  totalResonanceLinks: number;
  totalEchoes: number;
  suitSwitches: number;
  distinctSuits: number;
  maxSameSuitStreak: number;
  maxCrossSuitStreak: number;
  pairTransitions: { mountainRiver: number; starMoon: number };
}

export interface DaoNetworkTrace {
  nodes: TracedNode[];
  nodeByIndex: Map<number, TracedNode>;
  edges: NetworkEdge[];
  /** 供引擎消费的跃迁映射：源节点线性索引 -> 目标槽位 */
  leapTargets: Map<number, SlotRef>;
  /** 供引擎消费的分光映射：源节点线性索引 -> 分光支脉起跳目标 */
  branchTargets: Map<number, SlotRef>;
  /** 每个共鸣节点的同纹邻接数 */
  resonanceNeighbors: Map<number, SlotRef[]>;
  summary: NetworkSummary;
}

export const networkIndex = ({ ring, slot }: SlotRef): number => ring * SLOTS_PER_RING + slot;

export function fromNetworkIndex(index: number): SlotRef {
  return { ring: Math.floor(index / SLOTS_PER_RING), slot: index % SLOTS_PER_RING };
}

export function classifyNodeRole(dao: DaoRhyme | null): DaoNodeRole {
  if (!dao) return 'gather';
  switch (dao.configId) {
    case 'dao_jump':
      return 'leap';
    case 'dao_chain':
      return 'branch';
    case 'dao_resonance':
      return 'resonance';
    case 'dao_reverse':
      return 'echo';
    case 'dao_crit':
      return 'crit';
    case 'dao_sword':
    case 'dao_burst':
      return 'release';
    default:
      return 'gather';
  }
}

export const NODE_ROLE_META: Record<DaoNodeRole, { label: string; short: string; color: string }> = {
  leap: { label: '跃迁桥', short: '跃', color: '#7de6ff' },
  branch: { label: '分光叉', short: '分', color: '#9bffb8' },
  resonance: { label: '共鸣枢', short: '鸣', color: '#ffd37a' },
  echo: { label: '回溯眼', short: '回', color: '#d8a6ff' },
  gather: { label: '聚灵眼', short: '聚', color: '#a8e6cf' },
  crit: { label: '锋芒眼', short: '锋', color: '#ffab91' },
  release: { label: '出招眼', short: '斩', color: '#ff8a80' },
};

function getRuneAt(board: readonly RingTrack[], ref: SlotRef): DaoRhyme | null {
  const track = board[ref.ring];
  if (!track || !track.unlocked) return null;
  return track.slots[ref.slot] ?? null;
}

function nextLinearRef(board: readonly RingTrack[], ref: SlotRef): SlotRef | null {
  const unlockedCount = board.filter(r => r.unlocked).length;
  const nextIdx = networkIndex(ref) + 1;
  if (nextIdx >= unlockedCount * SLOTS_PER_RING) return null;
  return fromNetworkIndex(nextIdx);
}

/**
 * 为「跃迁桥」节点寻找战略落点：
 * 1. 若存在更高解锁环，优先跃迁至下一环最近的同花色节点（跨环架桥接续同脉）
 * 2. 否则在前方 2~5 步内寻找最近的同花色节点（跳过中间异纹，接通纯脉）
 * 3. 若当前不在最高环且下一环无同花色，则跃迁至下一环同槽位（加速升维）
 */
export function findLeapTarget(
  board: readonly RingTrack[],
  from: SlotRef,
  suit: DaoSuit | undefined,
  visited: ReadonlySet<number>,
): SlotRef | null {
  const unlockedCount = board.filter(r => r.unlocked).length;
  const maxIdx = unlockedCount * SLOTS_PER_RING;
  const curIdx = networkIndex(from);

  // 优先跨环寻找下一环的同花色节点（按槽位距离最近）
  if (suit && from.ring + 1 < unlockedCount) {
    const nextRing = from.ring + 1;
    let bestSlot = -1;
    let bestDist = Infinity;
    for (let s = 0; s < SLOTS_PER_RING; s++) {
      const candidate = { ring: nextRing, slot: s };
      const cIdx = networkIndex(candidate);
      if (visited.has(cIdx)) continue;
      const rune = getRuneAt(board, candidate);
      if (rune?.suit === suit) {
        const dist = Math.min(Math.abs(s - from.slot), SLOTS_PER_RING - Math.abs(s - from.slot));
        if (dist < bestDist) {
          bestDist = dist;
          bestSlot = s;
        }
      }
    }
    if (bestSlot >= 0) return { ring: nextRing, slot: bestSlot };
  }

  // 次优：在前方 2..5 步内寻找同花色节点，跳过中间异纹节点
  if (suit) {
    for (let offset = 2; offset <= 5; offset++) {
      const idx = curIdx + offset;
      if (idx >= maxIdx || visited.has(idx)) continue;
      const candidate = fromNetworkIndex(idx);
      const rune = getRuneAt(board, candidate);
      if (rune?.suit === suit) return candidate;
    }
  }

  // 兜底：若存在下一环且下一环同槽位未访问，跨环跃迁
  if (from.ring + 1 < unlockedCount) {
    const direct = { ring: from.ring + 1, slot: from.slot };
    if (!visited.has(networkIndex(direct))) return direct;
  }

  return null;
}

/**
 * 为「分光叉」节点寻找支脉目标：
 * 优先分叉到前方 +2 或 +3 步的同花色/出招节点，否则分叉至 +2 步。
 */
export function findBranchTarget(board: readonly RingTrack[], from: SlotRef, suit?: DaoSuit): SlotRef | null {
  const unlockedCount = board.filter(r => r.unlocked).length;
  const maxIdx = unlockedCount * SLOTS_PER_RING;
  const curIdx = networkIndex(from);

  for (const offset of [2, 3, 4]) {
    const idx = curIdx + offset;
    if (idx >= maxIdx) break;
    const candidate = fromNetworkIndex(idx);
    const rune = getRuneAt(board, candidate);
    if (rune && (rune.suit === suit || rune.category === 'RELEASE')) return candidate;
  }
  if (curIdx + 2 < maxIdx) return fromNetworkIndex(curIdx + 2);
  if (curIdx + 1 < maxIdx) return fromNetworkIndex(curIdx + 1);
  return null;
}

/**
 * 计算「共鸣枢」节点的拓扑邻域（同环左右相邻 + 内外环同槽位）中的同花色节点。
 */
export function findResonanceNeighbors(board: readonly RingTrack[], center: SlotRef, suit?: DaoSuit): SlotRef[] {
  if (!suit) return [];
  const unlockedCount = board.filter(r => r.unlocked).length;
  const candidates: SlotRef[] = [
    { ring: center.ring, slot: (center.slot - 1 + SLOTS_PER_RING) % SLOTS_PER_RING },
    { ring: center.ring, slot: (center.slot + 1) % SLOTS_PER_RING },
  ];
  if (center.ring > 0) candidates.push({ ring: center.ring - 1, slot: center.slot });
  if (center.ring + 1 < unlockedCount) candidates.push({ ring: center.ring + 1, slot: center.slot });

  const matched: SlotRef[] = [];
  for (const ref of candidates) {
    const rune = getRuneAt(board, ref);
    if (rune?.suit === suit) matched.push(ref);
  }
  return matched;
}

/**
 * 确定性追踪 108 节点道运网络的实际动态传导路径。
 * 同时供道法协同评估、洗髓实时预览、引擎仿真与画布连线渲染共享。
 */
export function traceDaoNetwork(board: readonly RingTrack[]): DaoNetworkTrace {
  const unlockedCount = board.filter(r => r.unlocked).length;
  const maxIdx = unlockedCount * SLOTS_PER_RING;

  const nodes: TracedNode[] = [];
  const nodeByIndex = new Map<number, TracedNode>();
  const edges: NetworkEdge[] = [];
  const leapTargets = new Map<number, SlotRef>();
  const branchTargets = new Map<number, SlotRef>();
  const resonanceNeighbors = new Map<number, SlotRef[]>();

  if (maxIdx === 0) {
    return {
      nodes,
      nodeByIndex,
      edges,
      leapTargets,
      branchTargets,
      resonanceNeighbors,
      summary: {
        totalVisited: 0,
        totalLeaps: 0,
        totalBranches: 0,
        totalResonances: 0,
        totalResonanceLinks: 0,
        totalEchoes: 0,
        suitSwitches: 0,
        distinctSuits: 0,
        maxSameSuitStreak: 0,
        maxCrossSuitStreak: 0,
        pairTransitions: { mountainRiver: 0, starMoon: 0 },
      },
    };
  }

  const visited = new Set<number>();
  let cursor: SlotRef | null = { ring: 0, slot: 0 };

  let prevSuit: DaoSuit | undefined;
  let sameSuitRoute: SlotRef[] = [];
  let crossSuitRoute: SlotRef[] = [];
  let suitSwitches = 0;
  let mountainRiver = 0;
  let starMoon = 0;
  let leapsSoFar = 0;
  let branchesSoFar = 0;
  let resonancesSoFar = 0;
  let resonanceLinksSoFar = 0;
  let echoesSoFar = 0;
  const suitsSeenSet = new Set<DaoSuit>();
  let maxSameSuitStreak = 0;
  let maxCrossSuitStreak = 0;

  let guard = 0;
  while (cursor && guard < maxIdx + 2) {
    guard += 1;
    const curIdx = networkIndex(cursor);
    if (visited.has(curIdx)) {
      // 安全推进到下一个未访问节点，避免死循环
      let nextUnvisited: SlotRef | null = null;
      for (let idx = curIdx + 1; idx < maxIdx; idx++) {
        if (!visited.has(idx)) {
          nextUnvisited = fromNetworkIndex(idx);
          break;
        }
      }
      cursor = nextUnvisited;
      continue;
    }

    visited.add(curIdx);
    const rune = getRuneAt(board, cursor);
    const role = classifyNodeRole(rune);

    if (rune) {
      const suit = rune.suit;
      if (suit) {
        suitsSeenSet.add(suit);
        if (prevSuit === suit) {
          sameSuitRoute = [...sameSuitRoute, cursor];
          crossSuitRoute = [cursor];
        } else {
          if (prevSuit) {
            suitSwitches += 1;
            if ((prevSuit === 'mountain' && suit === 'river') || (prevSuit === 'river' && suit === 'mountain')) {
              mountainRiver += 1;
            }
            if ((prevSuit === 'star' && suit === 'moon') || (prevSuit === 'moon' && suit === 'star')) {
              starMoon += 1;
            }
            crossSuitRoute = [...crossSuitRoute, cursor];
          } else {
            crossSuitRoute = [cursor];
          }
          sameSuitRoute = [cursor];
        }
        prevSuit = suit;
      } else {
        sameSuitRoute = [];
        crossSuitRoute = [];
        prevSuit = undefined;
      }

      // 特殊网络节点触发
      if (role === 'branch') {
        const bTarget = findBranchTarget(board, cursor, suit);
        if (bTarget) {
          branchesSoFar += 1;
          branchTargets.set(curIdx, bTarget);
          edges.push({ from: cursor, to: bTarget, kind: 'branch', suit, label: '分光支脉' });
        }
      } else if (role === 'resonance') {
        const neighbors = findResonanceNeighbors(board, cursor, suit);
        resonancesSoFar += 1;
        resonanceLinksSoFar += neighbors.length;
        resonanceNeighbors.set(curIdx, neighbors);
        for (const nb of neighbors) {
          edges.push({ from: cursor, to: nb, kind: 'resonance', suit, label: '同纹共鸣' });
        }
      } else if (role === 'echo') {
        echoesSoFar += 1;
        if (nodes.length > 0) {
          const prevNode = nodes[nodes.length - 1];
          edges.push({
            from: cursor,
            to: { ring: prevNode.ring, slot: prevNode.slot },
            kind: 'echo',
            suit,
            label: '回溯重鸣',
          });
          // 回溯可延续同纹链 +1 深度（回响上一眼）
          if (suit && prevNode.rune.suit === suit) {
            sameSuitRoute = [...sameSuitRoute, { ring: prevNode.ring, slot: prevNode.slot }];
          }
        }
      }

      maxSameSuitStreak = Math.max(maxSameSuitStreak, sameSuitRoute.length);
      maxCrossSuitStreak = Math.max(maxCrossSuitStreak, crossSuitRoute.length);

      // 决定下一个落点：跃迁节点优先架桥跳转
      let nextCursor: SlotRef | null = null;
      if (role === 'leap') {
        const target = findLeapTarget(board, cursor, suit, visited);
        if (target) {
          leapsSoFar += 1;
          leapTargets.set(curIdx, target);
          edges.push({ from: cursor, to: target, kind: 'leap', suit, label: '跃迁架桥' });
          nextCursor = target;
        }
      }

      const traced: TracedNode = {
        ring: cursor.ring,
        slot: cursor.slot,
        index: curIdx,
        rune,
        role,
        sameSuitStreak: sameSuitRoute.length,
        crossSuitStreak: crossSuitRoute.length,
        suitSwitchesSoFar: suitSwitches,
        pairTransitionsSoFar: { mountainRiver, starMoon },
        leapsSoFar,
        branchesSoFar,
        resonancesSoFar,
        resonanceLinksSoFar,
        echoesSoFar,
        distinctSuitsSeen: suitsSeenSet.size,
        suitsSeen: [...suitsSeenSet],
        sameSuitRoute: [...sameSuitRoute],
        crossSuitRoute: [...crossSuitRoute],
      };
      nodes.push(traced);
      nodeByIndex.set(curIdx, traced);

      if (!nextCursor) {
        nextCursor = nextLinearRef(board, cursor);
        if (nextCursor) {
          edges.push({ from: cursor, to: nextCursor, kind: 'step', suit, label: '顺脉传导' });
        }
      }
      cursor = nextCursor;
    } else {
      // 空眼截断同脉与跨脉
      sameSuitRoute = [];
      crossSuitRoute = [];
      prevSuit = undefined;
      const nextCursor = nextLinearRef(board, cursor);
      if (nextCursor) {
        edges.push({ from: cursor, to: nextCursor, kind: 'step', label: '空眼顺传' });
      }
      cursor = nextCursor;
    }
  }

  return {
    nodes,
    nodeByIndex,
    edges,
    leapTargets,
    branchTargets,
    resonanceNeighbors,
    summary: {
      totalVisited: nodes.length,
      totalLeaps: leapsSoFar,
      totalBranches: branchesSoFar,
      totalResonances: resonancesSoFar,
      totalResonanceLinks: resonanceLinksSoFar,
      totalEchoes: echoesSoFar,
      suitSwitches,
      distinctSuits: suitsSeenSet.size,
      maxSameSuitStreak,
      maxCrossSuitStreak,
      pairTransitions: { mountainRiver, starMoon },
    },
  };
}
