import { createDao } from '../config';
import type { RingEffect, RingTrack } from '../types';
import { DAO_SUITS, shuffle } from './daoDeck';
import { traceDaoNetwork } from './daoNetwork';
import { getStageRule, SLOTS_PER_RING, type StageRule } from './twelveStages';

export const RING_LAYER_NAMES = [
  '炼气环', '筑基一环', '筑基二环', '金丹一环', '金丹二环', '金丹三环',
  '元婴一环', '元婴二环', '元婴三环', '化神一环', '化神二环', '化神三环',
];

type RuneDraw = { kind: 'gather' } | Exclude<RingEffect, { kind: 'gather' }>;

const pool: readonly RuneDraw[] = [
  ...Array.from({ length: 200 }, () => ({ kind: 'gather' } as const)),
  ...Array.from({ length: 40 }, (_, i) => ({ kind: 'focus', percent: i % 20 + 1 } as const)),
  ...Array.from({ length: 10 }, () => ({ kind: 'split' } as const)),
  ...Array.from({ length: 10 }, () => ({ kind: 'resonance' } as const)),
  ...Array.from({ length: 10 }, () => ({ kind: 'rewind' } as const)),
];

const runeStyles = {
  gather: { id: 'dao_gather', name: '聚灵' }, focus: { id: 'dao_crit', name: '锋芒' },
  split: { id: 'dao_chain', name: '分光' }, resonance: { id: 'dao_resonance', name: '共鸣' },
  rewind: { id: 'dao_reverse', name: '回溯' },
};

export function stackedStageRule(index: number): StageRule {
  const rule = getStageRule(index);
  const rings = rule.stageNumber;
  return {
    ...rule,
    lockedRings: 0,
    coreName: null,
    activeRingCount: rings,
    foePowerTarget: Math.round(680 * rings * (1 + 0.16 * (rings - 1))),
    turnCost: 0,
    condenseNotice: `新开${RING_LAYER_NAMES[rule.stageIndex]}`,
  };
}

export function createRunRings(rng: () => number): readonly RingTrack[] {
  const slotCount = RING_LAYER_NAMES.length * SLOTS_PER_RING;
  const eyes = Array.from({ length: slotCount }, () => ({
    amount: 1 + Math.floor(rng() * 99), suit: DAO_SUITS[Math.floor(rng() * DAO_SUITS.length)],
  }));
  const draws = shuffle(pool, rng).slice(0, slotCount);
  return Object.freeze(RING_LAYER_NAMES.map((_, ringIdx) => {
    const slots = Array.from({ length: SLOTS_PER_RING }, (_, slotIdx) => {
      const index = ringIdx * SLOTS_PER_RING + slotIdx;
      const { amount, suit } = eyes[index];
      const draw = draws[index];
      const { id, name } = runeStyles[draw.kind];
      const ringEffect: RingEffect = draw.kind === 'gather' ? { kind: 'gather', amount } : { ...draw };
      return Object.freeze({
        ...createDao(id, 1, `rune-${index}`), name, suit, ringEffect: Object.freeze(ringEffect),
      });
    });
    const ring = { ringIdx, maxSlots: SLOTS_PER_RING, unlocked: true, slots };
    Object.freeze(ring.slots);
    return Object.freeze(ring);
  }));
}

export function judgePhysique(board: readonly RingTrack[]) {
  const { charge } = traceDaoNetwork(board);
  const scores = DAO_SUITS.map(suit => ({ suit, score: charge[suit] })).sort((a, b) => b.score - a.score);
  const mean = scores.reduce((sum, { score }) => sum + score, 0) / scores.length;
  const variance = scores.reduce((sum, { score }) => sum + (score - mean) ** 2, 0) / scores.length;
  const deviation = Math.sqrt(variance);
  const strong = deviation > mean * 0.12 ? scores.filter(({ score }) => score > mean + deviation * 0.85) : [];
  const labels = ['普通4灵根', '天灵根', '双灵根', '三灵根'];
  return { label: labels[strong.length], strong, scores, variance };
}

export function activeRunRings(pool: readonly RingTrack[], count: number): RingTrack[] {
  return pool.slice(0, count);
}

export const stackedInitialPower = { base: 0, mult: 1 };

export function describeStackedDao(effect: RingEffect): string {
  switch (effect.kind) {
    case 'gather': return `聚灵 · 保留阵眼底值 ${effect.amount}`;
    case 'focus': return `锋芒 · 本路累计倍率 +${effect.percent}%`;
    case 'split': return '分光 · 从下一眼分出一条路线，结算乘 0.2';
    case 'resonance': return '共鸣 · 向前方最近的同纹眼分出一条路线，结算乘 0.2';
    case 'rewind': return '回溯 · 退回前一环的同位置，每条路线只触发一次该眼';
  }
}

export function stackedRuneLabel(effect: RingEffect): string {
  if (effect.kind === 'gather') return String(effect.amount);
  if (effect.kind === 'focus') return `锋+${effect.percent}%`;
  return runeStyles[effect.kind].name;
}
