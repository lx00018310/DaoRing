import { BOARD, createDao, getLevelParams } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, DaoSuit, RingTrack, SimulationLogEntry, SimulationResult } from '../types';
import { getStageRule, SLOTS_PER_RING, type StageRule } from './twelveStages';

export const SUITS: Record<DaoSuit, { name: string; mark: string; color: string }> = {
  mountain: { name: '山', mark: '▲', color: '#e8bd7f' },
  river: { name: '川', mark: '≋', color: '#82e3c3' },
  star: { name: '星', mark: '✦', color: '#bcb2ff' },
  moon: { name: '月', mark: '☾', color: '#b4deff' },
};
const suits = Object.keys(SUITS) as DaoSuit[];

// 预设库按固定数量展开为 108 枚，每枚拥有自己的编号、花色和阶位。
const runeBook = [
  ['dao_gather', [1, 1, 2, 2]], ['dao_crit', [1, 1, 2, 2]],
  ['dao_chain', [1, 1, 2]], ['dao_jump', [1, 1, 2]],
  ['dao_reverse', [1, 2]], ['dao_resonance', [1, 1, 2]],
  ['dao_sword', [1, 1, 2, 2]], ['dao_burst', [1, 1, 2, 2]],
] as const;
export const RING_LAYER_NAMES = [
  '炼气环', '筑基一环', '筑基二环', '金丹一环', '金丹二环', '金丹三环',
  '元婴一环', '元婴二环', '元婴三环', '化神一环', '化神二环', '化神三环',
];
const foeTargets = [830, 5600, 15800, 36700, 80500, 149000, 270000, 425000, 620000, 870000, 1280000, 1800000];

export function stackedStageRule(index: number): StageRule {
  const rule = getStageRule(index);
  const newRing = RING_LAYER_NAMES[rule.stageIndex];
  const enteringRealm = rule.stageIndex > 0 && getStageRule(rule.stageIndex - 1).realmIndex !== rule.realmIndex;
  return {
    ...rule, lockedRings: 0, activeRingCount: rule.stageNumber,
    foePowerTarget: foeTargets[rule.stageIndex],
    turnCost: Math.max(rule.turnCost, Math.round(foeTargets[rule.stageIndex] * 0.004)),
    condenseNotice: `新开${newRing}${enteringRealm && rule.coreName ? ` · ${rule.coreName}入驻` : ''}`,
  };
}

function shuffled<T>(values: readonly T[], rng: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function createRunRings(rng: () => number): RingTrack[] {
  const catalog = runeBook.flatMap(([configId, levels]) =>
    suits.flatMap(suit => levels.map((level, copy) => ({
      ...createDao(configId, level, `rune-${configId}-${suit}-${copy}`), suit,
    }))));
  const releases = shuffled(catalog.filter(n => n.category === 'RELEASE'), rng).slice(0, RING_LAYER_NAMES.length);
  const firstGather = shuffled(catalog.filter(n => n.configId === 'dao_gather'), rng)[0];
  const reserved = new Set([...releases, firstGather]);
  const bag = shuffled(catalog.filter(n => !reserved.has(n)), rng);
  return RING_LAYER_NAMES.map((_, ringIdx) => {
    const slots: DaoRhyme[] = [];
    const positions = shuffled(Array.from({ length: SLOTS_PER_RING }, (_, i) => i), rng);
    if (ringIdx === 0) {
      const [gatherEye, attackEye] = positions.slice(0, 2).sort((a, b) => a - b);
      slots[gatherEye] = firstGather;
      slots[attackEye] = releases[ringIdx];
      bag.splice(0, SLOTS_PER_RING - 2).forEach((dao, i) => { slots[positions[i + 2]] = dao; });
    } else {
      slots[positions[0]] = releases[ringIdx];
      bag.splice(0, SLOTS_PER_RING - 1).forEach((dao, i) => { slots[positions[i + 1]] = dao; });
    }
    return { ringIdx, maxSlots: SLOTS_PER_RING, unlocked: true, slots };
  });
}

export function activeRunRings(pool: readonly RingTrack[], count: number): RingTrack[] {
  return pool.slice(0, count);
}

export interface WashOffer {
  id: string;
  dao: DaoRhyme;
}

export function drawWashOffers(stage: number, rng: () => number): WashOffer[] {
  const candidates = runeBook.flatMap(([configId]) => suits.map(suit => ({ configId, suit })));
  return shuffled(candidates, rng).slice(0, 3).map(({ configId, suit }, i) => {
    const id = `wash-${stage}-${i}`;
    const level = Math.min(5, 1 + Math.floor((stage + 1) / 3) + Number(rng() < 0.25));
    return { id, dao: { ...createDao(configId, level, id), suit } };
  });
}

type Trigger =
  | { kind: 'count'; suit: DaoSuit; count: number }
  | { kind: 'pair'; from: DaoSuit; to: DaoSuit }
  | { kind: 'echo'; configId: string; label: string };
type Effect =
  | { kind: 'sword' | 'burst'; factor: number }
  | { kind: 'gather' | 'mult' | 'guard'; amount: number };
interface RingItem {
  id: string;
  name: string;
  glyph: string;
  trigger: Trigger;
  effect: Effect;
}

export const RING_ITEMS: readonly RingItem[] = [
  { id: 'mountain-sword', name: '藏锋剑匣', glyph: '▲', trigger: { kind: 'count', suit: 'mountain', count: 3 }, effect: { kind: 'sword', factor: 2.10 } },
  { id: 'river-qi', name: '归川葫芦', glyph: '≋', trigger: { kind: 'count', suit: 'river', count: 2 }, effect: { kind: 'gather', amount: 34 } },
  { id: 'star-mult', name: '引星罗盘', glyph: '✦', trigger: { kind: 'count', suit: 'star', count: 3 }, effect: { kind: 'mult', amount: 1.08 } },
  { id: 'moon-sword', name: '映月剑匣', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 3 }, effect: { kind: 'sword', factor: 2.03 } },
  { id: 'river-mountain', name: '引川剑符', glyph: '≋▲', trigger: { kind: 'pair', from: 'river', to: 'mountain' }, effect: { kind: 'sword', factor: 1.90 } },
  { id: 'star-moon', name: '星月灯', glyph: '✦☾', trigger: { kind: 'pair', from: 'star', to: 'moon' }, effect: { kind: 'mult', amount: 0.92 } },
  { id: 'mountain-river', name: '镇水印', glyph: '▲≋', trigger: { kind: 'pair', from: 'mountain', to: 'river' }, effect: { kind: 'guard', amount: 22 } },
  { id: 'moon-star', name: '坠星珠', glyph: '☾✦', trigger: { kind: 'pair', from: 'moon', to: 'star' }, effect: { kind: 'burst', factor: 1.94 } },
  { id: 'river-moon', name: '寒江鉴', glyph: '≋☾', trigger: { kind: 'pair', from: 'river', to: 'moon' }, effect: { kind: 'gather', amount: 40 } },
  { id: 'mountain-star', name: '叩山雷槌', glyph: '▲✦', trigger: { kind: 'pair', from: 'mountain', to: 'star' }, effect: { kind: 'burst', factor: 1.94 } },
  { id: 'moon-river', name: '汲月壶', glyph: '☾≋', trigger: { kind: 'pair', from: 'moon', to: 'river' }, effect: { kind: 'gather', amount: 40 } },
  { id: 'star-mountain', name: '负星甲', glyph: '✦▲', trigger: { kind: 'pair', from: 'star', to: 'mountain' }, effect: { kind: 'guard', amount: 24 } },
  { id: 'river-star', name: '澄川星盘', glyph: '≋✦', trigger: { kind: 'pair', from: 'river', to: 'star' }, effect: { kind: 'mult', amount: 0.96 } },
  { id: 'moon-guard', name: '照夜佩', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 2 }, effect: { kind: 'guard', amount: 16 } },
  { id: 'echo-gather', name: '回元玉', glyph: '玉', trigger: { kind: 'echo', configId: 'dao_gather', label: '聚灵' }, effect: { kind: 'guard', amount: 32 } },
  { id: 'echo-sword', name: '双锋鞘', glyph: '双', trigger: { kind: 'echo', configId: 'dao_sword', label: '万剑' }, effect: { kind: 'sword', factor: 2.32 } },
  { id: 'echo-crit', name: '照锋镜', glyph: '镜', trigger: { kind: 'echo', configId: 'dao_crit', label: '锋芒' }, effect: { kind: 'mult', amount: 1.36 } },
  { id: 'echo-burst', name: '叠雷鼓', glyph: '鼓', trigger: { kind: 'echo', configId: 'dao_burst', label: '灵爆' }, effect: { kind: 'burst', factor: 2.32 } },
  { id: 'first-sword', name: '青竹剑符', glyph: '竹', trigger: { kind: 'count', suit: 'mountain', count: 1 }, effect: { kind: 'gather', amount: 19 } },
  { id: 'star-sword', name: '点星剑穗', glyph: '✦', trigger: { kind: 'count', suit: 'star', count: 1 }, effect: { kind: 'sword', factor: 0.7 } },
  { id: 'river-guard', name: '渡川符', glyph: '≋', trigger: { kind: 'count', suit: 'river', count: 1 }, effect: { kind: 'guard', amount: 11 } },
  { id: 'moon-qi', name: '拾月盏', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 1 }, effect: { kind: 'gather', amount: 19 } },
];
export const getRingItem = (id: string): RingItem => RING_ITEMS.find(item => item.id === id)!;
export const equipmentLimit = (realm: number): number => Math.min(4, 2 + Math.floor(realm / 2));

export function ringItemTrigger(item: RingItem): string {
  const trigger = item.trigger;
  if (trigger.kind === 'count') return `经过第 ${trigger.count} 枚${SUITS[trigger.suit].name}纹`;
  if (trigger.kind === 'pair') return `相邻两眼先${SUITS[trigger.from].name}后${SUITS[trigger.to].name}`;
  return `在不同环经过两枚${trigger.label}`;
}

export function ringItemEffect(item: RingItem, stage: number): string {
  const effect = item.effect;
  if ('factor' in effect) return `追加${effect.kind === 'sword' ? '剑气' : '灵爆'}，威力 ×${effect.factor.toFixed(2)}`;
  if (effect.kind === 'guard') return `护盾 +${guardAmount(effect.amount, stage)}，抵消本轮反攻`;
  return effect.kind === 'gather' ? `基础气 +${gatherAmount(effect.amount, stage)}` : `倍率 +${effect.amount.toFixed(2)}`;
}

export function coreDescription(realm: number): string {
  return ({
    2: '每周天遇到第三枚山纹时，追加一记丹火斩（威力 ×0.85）',
    3: '每周天首次经过川纹聚灵时，元婴额外复现一半聚灵',
    4: '每周天第一件触发的相邻花色道具，本次效果提高 55%',
  } as Record<number, string>)[realm] ?? '';
}

interface RuneVisit { ring: number; slot: number; rune: DaoRhyme }
interface RingItemMatch { item: RingItem; visits: RuneVisit[] }

function findMatch(trigger: Trigger, visits: readonly RuneVisit[]): RuneVisit[] | undefined {
  const current = visits.at(-1);
  if (!current) return;
  if (trigger.kind === 'count') {
    const seen = visits.filter(v => v.rune.suit === trigger.suit);
    if (current.rune.suit === trigger.suit && seen.length === trigger.count) return seen;
  } else if (trigger.kind === 'pair') {
    const before = current.ring * SLOTS_PER_RING + current.slot - 1;
    const prior = visits.find(v => v.ring * SLOTS_PER_RING + v.slot === before && v.rune.suit === trigger.from);
    if (prior && current.rune.suit === trigger.to) return [prior, current];
  } else if (current.rune.configId === trigger.configId) {
    const prior = visits.find(v => v.ring !== current.ring && v.rune.configId === trigger.configId);
    if (prior) return [prior, current];
  }
}

function visitsOn(board: readonly RingTrack[]): RuneVisit[] {
  const visits: RuneVisit[] = [];
  for (const track of board) {
    for (let slot = 0; slot < track.slots.length; slot++) {
      const rune = track.slots[slot];
      if (rune) visits.push({ ring: track.ringIdx, slot, rune });
    }
  }
  return visits;
}

export function forecastRingItems(board: readonly RingTrack[], ids: readonly string[]): RingItemMatch[] {
  const visits: RuneVisit[] = [];
  const pending = new Set(ids.map(getRingItem));
  const found: RingItemMatch[] = [];
  for (const visit of visitsOn(board)) {
    visits.push(visit);
    for (const item of pending) {
      const matches = findMatch(item.trigger, visits);
      if (!matches) continue;
      found.push({ item, visits: matches });
      pending.delete(item);
    }
  }
  return found;
}

export function drawRingItems(
  board: readonly RingTrack[], owned: readonly string[], rng: () => number, starter = false, offerSize = 3,
): string[] {
  const candidates = shuffled(RING_ITEMS.filter(item => !owned.includes(item.id) && (!starter || item.trigger.kind !== 'echo')), rng);
  const canTrigger = new Set(forecastRingItems(board, candidates.map(item => item.id)).map(match => match.item.id));
  const available = candidates.filter(item => canTrigger.has(item.id));
  const picked = available.slice(0, starter ? offerSize : 1);
  return [...picked, ...candidates.filter(item => !picked.includes(item))].slice(0, offerSize).map(item => item.id);
}

export function stackedInitialPower(stage: number): { base: number; mult: number } {
  return { base: BOARD.initialBaseQi + stage * 5, mult: BOARD.initialMultiplier + stage * 0.14 };
}
const gatherAmount = (amount: number, stage: number) => Math.round(amount * (1 + stage * 0.07));
const guardAmount = (amount: number, stage: number) => Math.round(amount * (1 + stage * 0.23));

/** 顺跑全部已开的环。花色匹配与预览只读取主光晕，余光保留普通道韵触发。 */
export function simulateStackedRings(
  board: RingTrack[], ids: readonly string[], stage: number, rng: () => number = Math.random,
): SimulationResult & { guard: number } {
  const { realmIndex } = stackedStageRule(stage);
  const { base, mult } = stackedInitialPower(stage);
  let guard = 0;
  let mountain = 0;
  let coreUsed = false;
  const matches = forecastRingItems(board, ids);
  const simulation = simulateBoardTick(board, rng, {
    fullCycleMode: true, continuousRings: true,
    treasureMods: { initialBaseQiBonus: base - BOARD.initialBaseQi, initialMultBonus: mult - BOARD.initialMultiplier },
    onMainRune(pulse, rune, emit) {
      const { ringIdx, slotIdx } = pulse;
      const apply = (effect: Effect, name: string, bonus = 1) => {
        const fields: Partial<SimulationLogEntry> = { sourceRing: ringIdx, effectName: name, configId: rune.configId };
        switch (effect.kind) {
          case 'sword':
          case 'burst': {
            const qiDelta = Math.max(1, Math.floor(pulse.baseQi * pulse.multiplier * effect.factor * bonus));
            emit('RELEASE', name, { ...fields, configId: effect.kind === 'sword' ? 'dao_sword' : 'dao_burst', qiDelta });
            break;
          }
          case 'gather': {
            const baseQiDelta = Math.round(effect.amount * bonus);
            pulse.baseQi += baseQiDelta;
            emit('AMPLIFY', name, { ...fields, baseQiDelta });
            break;
          }
          case 'mult': {
            const multiplierDelta = effect.amount * bonus;
            pulse.multiplier += multiplierDelta;
            emit('AMPLIFY', name, { ...fields, multiplierDelta });
            break;
          }
          case 'guard': {
            const guardDelta = Math.round(effect.amount * bonus);
            guard += guardDelta;
            emit('SYNERGY', name, { ...fields, guardDelta });
            break;
          }
        }
      };

      if (rune.suit === 'mountain' && ++mountain === 3 && realmIndex === 2) {
        apply({ kind: 'sword', factor: 0.85 }, '金丹·丹火斩');
      } else if (realmIndex === 3 && !coreUsed && rune.suit === 'river' && rune.configId === 'dao_gather') {
        coreUsed = true;
        apply({ kind: 'gather', amount: getLevelParams(rune.configId, rune.level).baseQiAdd ?? 20 }, '元婴·回川聚灵', 0.5);
      }
      for (const { item, visits } of matches) {
        const last = visits.at(-1)!;
        if (last.slot !== slotIdx || last.ring !== ringIdx) continue;
        let effect = item.effect;
        if (effect.kind === 'guard') effect = { ...effect, amount: guardAmount(effect.amount, stage) };
        if (effect.kind === 'gather') effect = { ...effect, amount: gatherAmount(effect.amount, stage) };
        const inspired = realmIndex === 4 && !coreUsed && item.trigger.kind === 'pair';
        if (inspired) coreUsed = true;
        apply(effect, inspired ? `神念·${item.name}` : item.name, inspired ? 1.55 : 1);
      }
    },
  });
  return { ...simulation, guard };
}

export function describeStackedDao(dao: DaoRhyme): string {
  const params = getLevelParams(dao.configId, dao.level);
  if (dao.configId === 'dao_jump') return `基础气 +${params.baseQiBonus ?? 0}，倍率 +${Math.min(1.25, (params.jumpMultFactor ?? 1) - 0.85).toFixed(2)}，继续顺行`;
  if (dao.configId === 'dao_reverse') return `逆流回气 +${6 + dao.level * 4}，继续顺行`;
  if (dao.configId === 'dao_chain') return '主光晕分出可独立触发道韵的余光';
  if (dao.category === 'RELEASE') return `${dao.name}蓄入齐射，光晕继续顺行`;
  return dao.description;
}
