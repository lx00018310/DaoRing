import type { DaoSuit, RingEffect, RingTrack, SimulationLogEntry } from '../types';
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
  next?: SlotRef;
  rewind?: boolean;
  split?: { id: number; to: SlotRef };
}

type ElementValues = Record<DaoSuit, number>;

const emptyElements = (): ElementValues => ({ mountain: 0, river: 0, star: 0, moon: 0, thunder: 0, flame: 0 });
const slotRef = (index: number): SlotRef => ({ ring: Math.floor(index / SLOTS_PER_RING), slot: index % SLOTS_PER_RING });

interface RingPath {
  id: number;
  steps: RingStep[];
  values: ElementValues;
  focus: number;
}

export interface DaoNetworkTrace {
  edges: NetworkEdge[];
  paths: RingPath[];
  charge: ElementValues;
  sameSuitPaths: Record<DaoSuit, SlotRef[]>;
}

function elementWeight(suit: DaoSuit, artSuit: DaoSuit): number {
  if (suit === artSuit) return 2;
  return SUITS[suit].counters === artSuit ? -0.5 : 0.5;
}

function pathCharge(path: RingPath, suit: DaoSuit): number {
  const base = DAO_SUITS.reduce((total, type) => total + path.values[type] * elementWeight(type, suit), 0);
  const share = path.id === 0 ? 1 : 0.2;
  return base * (100 + path.focus) * share / 100;
}

export function traceDaoNetwork(board: readonly RingTrack[]): DaoNetworkTrace {
  const cells = board.filter(ring => ring.unlocked).flatMap(ring => ring.slots);
  const destinations = new Map<number, number>();
  const edges: NetworkEdge[] = [];

  // 低到高按环号、眼号排列。从后向前记下各属性最近的后继。
  const nextBySuit = new Map<DaoSuit, number>();
  for (let i = cells.length - 1; i >= 0; i--) {
    const cell = cells[i];
    if (!cell?.suit || !cell.ringEffect) continue;
    const kind = cell.ringEffect.kind;
    const to = kind === 'split' ? i + 1 : kind === 'resonance' ? nextBySuit.get(cell.suit)
      : kind === 'rewind' ? i - SLOTS_PER_RING : undefined;
    if (to !== undefined && to >= 0 && to < cells.length) {
      destinations.set(i, to);
      const edgeKind = kind === 'rewind' ? 'echo' : kind === 'split' ? 'branch' : 'resonance';
      edges.push({ from: slotRef(i), to: slotRef(to), kind: edgeKind });
    }
    nextBySuit.set(cell.suit, i);
  }

  const paths: RingPath[] = [{ id: 0, steps: [], values: emptyElements(), focus: 0 }];
  const queue = [{ at: 0, activated: new Set<number>() }];
  const sameSuitPaths: Record<DaoSuit, SlotRef[]> = { mountain: [], river: [], star: [], moon: [], thunder: [], flame: [] };
  for (const [id, start] of queue.entries()) {
    const path = paths[id];
    const activated = start.activated;
    let previousSuit: DaoSuit | undefined;
    let sameSuit: SlotRef[] = [];
    for (let i = start.at; i < cells.length;) {
      const cell = cells[i];
      const effect = cell?.ringEffect;
      const at = slotRef(i);
      const step: RingStep = { at, suit: cell?.suit, effect };
      let next = i + 1;
      if (cell?.suit && effect) {
        if (effect.kind === 'gather') path.values[cell.suit] += effect.amount;
        if (effect.kind === 'focus') path.focus += effect.percent;
        const dest = destinations.get(i);
        if (dest !== undefined && !activated.has(i)) {
          if (effect.kind === 'rewind') {
            activated.add(i);
            next = dest;
            step.rewind = true;
          } else if (id === 0) {
            // 每条路线的回溯眼只发动一次。分支继承已累积的数值。
            activated.add(i);
            const branch = paths.length;
            step.split = { id: branch, to: slotRef(dest) };
            paths.push({ id: branch, steps: [], values: { ...path.values }, focus: path.focus });
            queue.push({ at: dest, activated: new Set(activated) });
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

  const charge = emptyElements();
  for (const suit of DAO_SUITS) {
    const raw = paths.reduce((sum, path) => sum + pathCharge(path, suit), 0);
    charge[suit] = Math.max(0, Math.round(raw * 10000) / 10000);
  }
  return { edges, paths, charge, sameSuitPaths };
}

export function buildRingLogs(trace: DaoNetworkTrace, suit: DaoSuit): SimulationLogEntry[] {
  const logs: SimulationLogEntry[] = [];
  for (const path of trace.paths) {
    for (const step of path.steps) {
      const { at, effect, next } = step;
      const log = (action: string, detail: string, fields: Partial<SimulationLogEntry> = {}) => {
        logs.push({ seq: logs.length, pulseId: `P${path.id}`, ringIdx: at.ring, slotIdx: at.slot, action, detail, ...fields });
      };
      if (effect?.kind === 'gather' && step.suit) {
        const value = effect.amount * elementWeight(step.suit, suit);
        log('RING_CHARGE', '聚灵', { baseQiDelta: value, sourceRing: at.ring, effectName: '聚灵', configId: 'dao_gather' });
      } else if (effect?.kind === 'focus') {
        log('RING_CHARGE', '锋芒', { multiplierDelta: effect.percent / 100, sourceRing: at.ring, effectName: '锋芒', configId: 'dao_crit' });
      }
      if (step.split) {
        const name = effect?.kind === 'resonance' ? '共鸣分支' : '分光';
        log('CHAIN_SPLIT', name, {
          spawnedPulseIds: [`P${step.split.id}`], spawnedRings: [step.split.to.ring], spawnedSlots: [step.split.to.slot],
          sourceRing: at.ring, effectName: name, configId: effect?.kind === 'resonance' ? 'dao_resonance' : 'dao_chain',
        });
      }
      if (next) {
        const reverse = step.rewind;
        const action = reverse ? 'REVERSE_FLOW' : next.ring === at.ring ? 'MOVE' : 'AUTO_ASCEND';
        log(action, reverse ? '回溯' : '顺行', {
          fromRing: at.ring, fromSlot: at.slot, toRing: next.ring, toSlot: next.slot,
          ...(reverse && { sourceRing: at.ring, effectName: '回溯', configId: 'dao_reverse' }),
        });
      } else {
        const name = path.id === 0 ? '主路蓄势' : '分支蓄势 ×0.2';
        log('RING_SETTLE', name, { qiDelta: pathCharge(path, suit), sourceRing: at.ring, effectName: name, configId: 'dao_gather' });
      }
    }
  }
  return logs;
}
