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
  | { kind: 'count'; suit: DaoSuit; count: number; category?: DaoRhyme['category'] }
  | { kind: 'pair'; from: DaoSuit; to: DaoSuit; gap?: number; diverse?: number; adjacent?: boolean }
  | { kind: 'echo'; configId: string; label: string };
type Effect =
  | { kind: 'sword' | 'burst'; factor: number }
  | { kind: 'gather' | 'mult' | 'guard'; amount: number };
type Growth = {
  metric: 'span' | 'variety' | 'rings' | 'endLevel' | 'sealLevel' | 'early' | 'suit' | 'releases' | 'amplifies' | 'transmits' | 'named';
  per: number;
  cap: number;
  suit?: DaoSuit;
  configId?: string;
  wholeRoute?: boolean;
};
export interface DaoArt {
  id: string;
  name: string;
  glyph: string;
  trigger: Trigger;
  effect: Effect;
  growth: Growth;
}

export const DAO_ARTS: readonly DaoArt[] = [
  { id: 'mountain-sword', name: '藏锋剑诀', glyph: '▲', trigger: { kind: 'count', suit: 'mountain', count: 3 }, effect: { kind: 'sword', factor: 1.70 }, growth: { metric: 'span', per: .08, cap: 12 } },
  { id: 'river-qi', name: '归川行气', glyph: '≋', trigger: { kind: 'count', suit: 'river', count: 2 }, effect: { kind: 'gather', amount: 32 }, growth: { metric: 'named', configId: 'dao_gather', per: .24, cap: 5 } },
  { id: 'star-mult', name: '引星术', glyph: '✦', trigger: { kind: 'count', suit: 'star', count: 3 }, effect: { kind: 'mult', amount: .84 }, growth: { metric: 'variety', per: .19, cap: 4 } },
  { id: 'moon-sword', name: '映月剑诀', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 3 }, effect: { kind: 'sword', factor: 1.64 }, growth: { metric: 'endLevel', per: .23, cap: 5 } },
  { id: 'river-mountain', name: '引川剑法', glyph: '≋▲', trigger: { kind: 'pair', from: 'river', to: 'mountain', adjacent: true }, effect: { kind: 'sword', factor: 1.64 }, growth: { metric: 'releases', per: .12, cap: 7, wholeRoute: true } },
  { id: 'star-moon', name: '星月照影', glyph: '✦☾', trigger: { kind: 'pair', from: 'star', to: 'moon', diverse: 3 }, effect: { kind: 'mult', amount: .86 }, growth: { metric: 'variety', per: .27, cap: 4 } },
  { id: 'mountain-river', name: '镇水诀', glyph: '▲≋', trigger: { kind: 'pair', from: 'mountain', to: 'river' }, effect: { kind: 'guard', amount: 20 }, growth: { metric: 'transmits', per: .20, cap: 7 } },
  { id: 'moon-star', name: '坠星雷', glyph: '☾✦', trigger: { kind: 'pair', from: 'moon', to: 'star' }, effect: { kind: 'burst', factor: 1.58 }, growth: { metric: 'releases', per: .18, cap: 6 } },
  { id: 'river-moon', name: '寒江凝气', glyph: '≋☾', trigger: { kind: 'pair', from: 'river', to: 'moon', adjacent: true }, effect: { kind: 'gather', amount: 35 }, growth: { metric: 'suit', suit: 'river', per: .16, cap: 7, wholeRoute: true } },
  { id: 'mountain-star', name: '叩山雷法', glyph: '▲✦', trigger: { kind: 'pair', from: 'mountain', to: 'star', gap: 3 }, effect: { kind: 'burst', factor: 1.72 }, growth: { metric: 'sealLevel', per: .15, cap: 9 } },
  { id: 'moon-river', name: '汲月入川', glyph: '☾≋', trigger: { kind: 'pair', from: 'moon', to: 'river' }, effect: { kind: 'gather', amount: 34 }, growth: { metric: 'suit', suit: 'star', per: .29, cap: 5 } },
  { id: 'star-mountain', name: '负星护身', glyph: '✦▲', trigger: { kind: 'pair', from: 'star', to: 'mountain' }, effect: { kind: 'guard', amount: 24 }, growth: { metric: 'rings', per: .36, cap: 4 } },
  { id: 'river-star', name: '澄川引星', glyph: '≋✦', trigger: { kind: 'pair', from: 'river', to: 'star', gap: 4 }, effect: { kind: 'mult', amount: .75 }, growth: { metric: 'amplifies', per: .13, cap: 7 } },
  { id: 'moon-guard', name: '照夜护体', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 2 }, effect: { kind: 'guard', amount: 17 }, growth: { metric: 'sealLevel', per: .19, cap: 10 } },
  { id: 'echo-gather', name: '回元术', glyph: '玉', trigger: { kind: 'echo', configId: 'dao_gather', label: '聚灵' }, effect: { kind: 'guard', amount: 32 }, growth: { metric: 'variety', per: .23, cap: 4 } },
  { id: 'echo-sword', name: '双锋剑诀', glyph: '双', trigger: { kind: 'echo', configId: 'dao_sword', label: '万剑' }, effect: { kind: 'sword', factor: 1.88 }, growth: { metric: 'named', configId: 'dao_sword', per: .19, cap: 6 } },
  { id: 'echo-crit', name: '照锋诀', glyph: '镜', trigger: { kind: 'echo', configId: 'dao_crit', label: '锋芒' }, effect: { kind: 'mult', amount: .90 }, growth: { metric: 'amplifies', per: .10, cap: 12, wholeRoute: true } },
  { id: 'echo-burst', name: '叠雷法', glyph: '鼓', trigger: { kind: 'echo', configId: 'dao_burst', label: '灵爆' }, effect: { kind: 'burst', factor: 1.78 }, growth: { metric: 'rings', per: .26, cap: 5 } },
  { id: 'first-sword', name: '青竹养元', glyph: '竹', trigger: { kind: 'count', suit: 'mountain', count: 1 }, effect: { kind: 'gather', amount: 17 }, growth: { metric: 'early', per: .10, cap: 8 } },
  { id: 'star-sword', name: '点星掠剑', glyph: '✦', trigger: { kind: 'count', suit: 'star', count: 1, category: 'RELEASE' }, effect: { kind: 'sword', factor: .65 }, growth: { metric: 'amplifies', per: .11, cap: 9, wholeRoute: true } },
  { id: 'river-guard', name: '渡川护身', glyph: '≋', trigger: { kind: 'count', suit: 'river', count: 1 }, effect: { kind: 'guard', amount: 13 }, growth: { metric: 'endLevel', per: .37, cap: 5 } },
  { id: 'moon-qi', name: '拾月心诀', glyph: '☾', trigger: { kind: 'count', suit: 'moon', count: 1 }, effect: { kind: 'gather', amount: 15 }, growth: { metric: 'named', configId: 'dao_gather', per: .22, cap: 6, wholeRoute: true } },
];
export const getDaoArt = (id: string): DaoArt => DAO_ARTS.find(art => art.id === id)!;
export const daoArtLimit = (realm: number): number => Math.min(4, 2 + Math.floor(realm / 2));

export function daoArtTrigger(art: DaoArt): string {
  const trigger = art.trigger;
  if (trigger.kind === 'count') return `经过第 ${trigger.count} 枚${SUITS[trigger.suit].name}纹${trigger.category === 'RELEASE' ? '释放道韵' : ''}`;
  if (trigger.kind === 'echo') return `在不同环经过两枚${trigger.label}`;
  const pair = `先${SUITS[trigger.from].name}后${SUITS[trigger.to].name}`;
  if (trigger.adjacent) return `相邻两眼${pair}`;
  if (trigger.diverse) return `${pair}且路线有 ${trigger.diverse} 种花色`;
  return trigger.gap ? `${pair}且中间跨过至少 ${trigger.gap} 枚道韵` : `顺行${pair}`;
}

function growthLabel(growth: Growth): string {
  const labels: Record<Growth['metric'], string> = {
    span: '连线跨过的道韵', variety: '连线内不同花色', rings: '跨过的环界',
    endLevel: '终点道韵阶位', sealLevel: '触发道韵总阶位', early: '本环触发眼之后的剩余眼',
    suit: `${growth.suit ? SUITS[growth.suit].name : ''}纹道韵`,
    releases: '释放道韵', amplifies: '增幅道韵', transmits: '传导道韵',
    named: growth.configId === 'dao_sword' ? '万剑' : '聚灵',
  };
  return `${growth.wholeRoute ? '起点至发动的' : ''}${labels[growth.metric]}`;
}

export function daoArtGrowth(art: DaoArt): string {
  return `每单位${growthLabel(art.growth)}增效 ${Math.round(100 * art.growth.per)}%，最多计 ${art.growth.cap}`;
}

export function daoArtEffect(art: DaoArt, stage: number, scale = 1): string {
  const effect = art.effect;
  if ('factor' in effect) return `追加${effect.kind === 'sword' ? '剑气' : '灵爆'}，威力 ×${(effect.factor * scale).toFixed(2)}`;
  if (effect.kind === 'guard') return `护盾 +${Math.round(guardAmount(effect.amount, stage) * scale)}`;
  return effect.kind === 'gather' ? `基础气 +${Math.round(gatherAmount(effect.amount, stage) * scale)}` : `倍率 +${(effect.amount * scale).toFixed(2)}`;
}

export function coreDescription(realm: number): string {
  return ({
    2: '每周天遇到第三枚山纹时，追加一记丹火斩（威力 ×0.85）',
    3: '每周天首次经过川纹聚灵时，元婴额外复现一半聚灵',
    4: '每周天第一门触发的双色连线道法，本次效果提高 55%',
  } as Record<number, string>)[realm] ?? '';
}

export interface RuneVisit { ring: number; slot: number; rune: DaoRhyme }
export interface DaoArtMatch { art: DaoArt; visits: RuneVisit[]; route: RuneVisit[]; scale: number; units: number }

const order = (visit: RuneVisit) => visit.ring * SLOTS_PER_RING + visit.slot;

function findMatch(trigger: Trigger, visits: readonly RuneVisit[]): RuneVisit[] | undefined {
  const current = visits.at(-1);
  if (!current) return;
  if (trigger.kind === 'count') {
    const counts = (v: RuneVisit) => v.rune.suit === trigger.suit &&
      (!trigger.category || v.rune.category === trigger.category);
    if (!counts(current)) return;
    const seen = visits.filter(counts);
    if (seen.length === trigger.count) return seen;
  } else if (trigger.kind === 'pair') {
    if (current.rune.suit !== trigger.to) return;
    const previous = visits.find((v, index) =>
      v !== current && v.rune.suit === trigger.from &&
      (!trigger.adjacent || order(current) - order(v) === 1) &&
      (!trigger.gap || visits.length - index - 2 >= trigger.gap) &&
      (!trigger.diverse || new Set(visits.slice(index).map(r => r.rune.suit)).size >= trigger.diverse));
    if (previous) return [previous, current];
  } else if (current.rune.configId === trigger.configId) {
    const prior = visits.find(v => v.ring !== current.ring && v.rune.configId === trigger.configId);
    if (prior) return [prior, current];
  }
}

function measure(art: DaoArt, seen: RuneVisit[], match: RuneVisit[]): DaoArtMatch {
  const first = match[0];
  const last = match.at(-1)!;
  const trace = art.growth.wholeRoute ? seen : seen.slice(seen.indexOf(first));
  const { metric, per, cap } = art.growth;
  let value: number;
  switch (metric) {
    case 'span': value = Math.max(0, trace.length - match.length); break;
    case 'variety': value = new Set(trace.map(v => v.rune.suit).filter(Boolean)).size; break;
    case 'rings': value = last.ring - first.ring; break;
    case 'endLevel': value = last.rune.level; break;
    case 'sealLevel': value = match.reduce((sum, v) => sum + v.rune.level, 0); break;
    case 'early': value = SLOTS_PER_RING - last.slot - 1; break;
    case 'suit': value = trace.filter(v => v.rune.suit === art.growth.suit).length; break;
    case 'named': value = trace.filter(v => v.rune.configId === art.growth.configId).length; break;
    case 'releases': value = trace.filter(v => v.rune.category === 'RELEASE').length; break;
    case 'amplifies': value = trace.filter(v => v.rune.category === 'AMPLIFY').length; break;
    case 'transmits': value = trace.filter(v => v.rune.category === 'CONDUCT').length; break;
  }
  const units = Math.min(value, cap);
  return { art, visits: match, route: trace, units, scale: 1 + units * per };
}

export function forecastDaoArts(board: readonly RingTrack[], ids: readonly string[]): DaoArtMatch[] {
  const visits: RuneVisit[] = [];
  const pending = new Set(ids.map(getDaoArt));
  const found: DaoArtMatch[] = [];
  for (const track of board) {
    for (const [slot, rune] of track.slots.entries()) {
      if (!rune) continue;
      visits.push({ ring: track.ringIdx, slot, rune });
      for (const art of pending) {
        const matches = findMatch(art.trigger, visits);
        if (!matches) continue;
        found.push(measure(art, visits, matches));
        pending.delete(art);
      }
    }
  }
  return found;
}

export function drawDaoArts(
  board: readonly RingTrack[], owned: readonly string[], rng: () => number, starter = false, offerSize = 3,
): string[] {
  const candidates = shuffled(DAO_ARTS.filter(art => !owned.includes(art.id) && (!starter || art.trigger.kind !== 'echo')), rng);
  const canTrigger = new Set(forecastDaoArts(board, candidates.map(art => art.id)).map(match => match.art.id));
  const available = candidates.filter(art => canTrigger.has(art.id));
  const picked = available.slice(0, starter ? offerSize : 1);
  return [...picked, ...candidates.filter(art => !picked.includes(art))].slice(0, offerSize).map(art => art.id);
}

export function daoArtShopPrice(stage: number, id: string): number {
  const art = getDaoArt(id);
  const complexity = art.trigger.kind === 'echo' ? 1.25 : art.trigger.kind === 'pair' ? 1.1 : 1;
  return Math.round(Math.max(18, stackedStageRule(stage).foePowerTarget * 0.055) * complexity);
}

export function stackedInitialPower(stage: number): { base: number; mult: number } {
  return { base: BOARD.initialBaseQi + stage * 5, mult: BOARD.initialMultiplier + stage * 0.14 };
}
const gatherAmount = (amount: number, stage: number) => Math.round(amount * (1 + stage * 0.07));
const guardAmount = (amount: number, stage: number) => Math.round(amount * (1 + stackedStageRule(stage).foePowerTarget / 2400));

/** 顺跑全部已开的环。花色匹配与预览只读取主光晕，余光保留普通道韵触发。 */
export function simulateStackedRings(
  board: RingTrack[], ids: readonly string[], stage: number, rng: () => number = Math.random,
): SimulationResult & { guard: number } {
  const { realmIndex } = stackedStageRule(stage);
  const { base, mult } = stackedInitialPower(stage);
  let guard = 0;
  let mountain = 0;
  let coreUsed = false;
  const matches = forecastDaoArts(board, ids);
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
      for (const { art, visits, scale } of matches) {
        const last = visits.at(-1)!;
        if (last.slot !== slotIdx || last.ring !== ringIdx) continue;
        let effect = art.effect;
        if (effect.kind === 'guard') effect = { ...effect, amount: guardAmount(effect.amount, stage) };
        if (effect.kind === 'gather') effect = { ...effect, amount: gatherAmount(effect.amount, stage) };
        const inspired = realmIndex === 4 && !coreUsed && art.trigger.kind === 'pair';
        if (inspired) coreUsed = true;
        apply(effect, inspired ? `神念·${art.name}` : art.name, scale * (inspired ? 1.55 : 1));
      }
    },
  });
  return { ...simulation, guard };
}

export function describeStackedDao(dao: DaoRhyme): string {
  const params = getLevelParams(dao.configId, dao.level);
  if (dao.configId === 'dao_jump') return `基础气 +${params.baseQiBonus ?? 0}，倍率 +${Math.min(1.25, (params.jumpMultFactor ?? 1) - 0.85).toFixed(2)}，继续顺行`;
  if (dao.configId === 'dao_reverse') return `逆流回气 +${6 + dao.level * 4}，继续顺行`;
  if (dao.configId === 'dao_chain') return '分出一道半速余光，独立经过并触发后续道韵';
  if (dao.category === 'RELEASE') return `${dao.name}蓄入齐射，光晕继续顺行`;
  return dao.description;
}
