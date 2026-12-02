import { BOARD, createDao, getLevelParams } from '../config';
import type { DaoRhyme, DaoSuit, RingTrack, SimulationLogEntry, SimulationResult } from '../types';
import { getStageRule, SLOTS_PER_RING, type StageRule } from './twelveStages';

export const SUITS: Record<DaoSuit, { name: string; mark: string; color: string }> = {
  mountain: { name: '山', mark: '▲', color: '#e8bd7f' },
  river: { name: '川', mark: '≋', color: '#82e3c3' },
  star: { name: '星', mark: '✦', color: '#bcb2ff' },
  moon: { name: '月', mark: '☾', color: '#b4deff' },
};
const suits = Object.keys(SUITS) as DaoSuit[];

// 固定总账共 35 枚。不同花色可共享招式。同一枚在五层之间只分配一次。
const runeBook: readonly [string, number, readonly DaoSuit[]][] = [
  ['dao_gather', 1, suits], ['dao_gather', 2, suits],
  ['dao_crit', 1, suits], ['dao_crit', 2, ['star']],
  ['dao_chain', 1, suits],
  ['dao_jump', 1, suits],
  ['dao_reverse', 1, ['river', 'moon']],
  ['dao_resonance', 1, suits],
  ['dao_sword', 1, suits], ['dao_sword', 2, ['mountain']],
  ['dao_burst', 1, ['river', 'star', 'moon']],
];
const fills = [5, 6, 7, 8, 9];
export const REALM_LAYERS = ['炼气环', '筑基环', '金丹环', '元婴环', '化神环'];
const foeTargets = [155, 1120, 1630, 5300, 6900, 8050, 10300, 12500, 14200, 18100, 21500, 24300];
const turnCosts = [6, 8, 10, 13, 16, 19, 23, 27, 32, 38, 45, 55];
const stageTitles = ['炼气 · 开脉', '筑基 · 展环', '筑基 · 圆满', '金丹 · 初结', '金丹 · 蕴丹', '金丹 · 大成',
  '元婴 · 初生', '元婴 · 出窍', '元婴 · 圆满', '化神 · 初悟', '化神 · 通天', '化神 · 圆满'];

export function stackedStageRule(index: number): StageRule {
  const rule = getStageRule(index);
  const { stageIndex, realmIndex } = rule;
  const count = Math.min(3, realmIndex + 1);
  const breakthrough = stageIndex > 0 && getStageRule(stageIndex - 1).realmIndex !== realmIndex;
  return {
    ...rule, stageTitle: stageTitles[stageIndex], lockedRings: 0, unlockedRings: count, activeRingCount: count,
    foePowerTarget: foeTargets[stageIndex], turnCost: turnCosts[stageIndex],
    condenseNotice: breakthrough ? (realmIndex > 2
      ? `${REALM_LAYERS[realmIndex]}接入上层 · ${rule.coreName}入驻`
      : `新开${REALM_LAYERS[realmIndex]}${rule.coreName ? ` · ${rule.coreName}入驻` : ''}`) : null,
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
  const catalog = runeBook.flatMap(([configId, level, marks], row) =>
    marks.map(suit => ({ ...createDao(configId, level, `rune-${row}-${suit}`), suit })));
  const releases = shuffled(catalog.filter(n => n.category === 'RELEASE'), rng).slice(0, fills.length);
  const firstGather = shuffled(catalog.filter(n => n.configId === 'dao_gather' && n.level === 1), rng)[0];
  const reserved = new Set([...releases, firstGather]);
  const bag = shuffled(catalog.filter(n => !reserved.has(n)), rng);
  return fills.map((count, index) => {
    const slots: (DaoRhyme | null)[] = Array(SLOTS_PER_RING).fill(null);
    const free = shuffled(Array.from({ length: SLOTS_PER_RING }, (_, i) => i), rng);
    const attack = releases[index];
    if (index === 0) {
      const [gatherEye, attackEye] = free.slice(0, 2).sort((a, b) => a - b);
      slots[gatherEye] = firstGather;
      slots[attackEye] = attack;
      bag.splice(0, count - 2).forEach((dao, i) => { slots[free[i + 2]] = dao; });
    } else {
      slots[free[0]] = attack;
      bag.splice(0, count - 1).forEach((dao, i) => { slots[free[i + 1]] = dao; });
    }
    return { ringIdx: Math.min(index, 2), maxSlots: SLOTS_PER_RING, unlocked: true, slots };
  });
}

export function activeRunRings(pool: readonly RingTrack[], realm: number): RingTrack[] {
  return realm <= 2 ? pool.slice(0, realm + 1) : [pool[0], pool[1], pool[realm]];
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
    const prior = visits.find(v => v.slot === current.slot - 1 && v.rune.suit === trigger.from);
    if (prior && current.rune.suit === trigger.to) return [prior, current];
  } else if (current.rune.configId === trigger.configId) {
    const prior = visits.find(v => v.ring !== current.ring && v.rune.configId === trigger.configId);
    if (prior) return [prior, current];
  }
}

function visitsOn(board: readonly RingTrack[]): RuneVisit[] {
  const visits: RuneVisit[] = [];
  for (let slot = 0; slot < SLOTS_PER_RING; slot++) {
    for (const track of board) {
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

/** 九眼各走一次。释放、道具和内核共享同一账本。 */
export function simulateStackedRings(board: readonly RingTrack[], ids: readonly string[], stage: number): SimulationResult & { guard: number } {
  const { realmIndex } = stackedStageRule(stage);
  let { base, mult } = stackedInitialPower(stage);
  let total = 0;
  let releases = 0;
  let guard = 0;
  let split = 0;
  let amplified = 0;
  let coreUsed = false;
  let mountain = 0;
  const logs: SimulationLogEntry[] = [];
  const visits = visitsOn(board);
  const matches = forecastRingItems(board, ids);
  const write = (slot: number, action: string, detail: string, fields: Partial<SimulationLogEntry> = {}) => {
    logs.push({ seq: logs.length, pulseId: 'P0', ringIdx: 0, slotIdx: slot, action, detail, ...fields });
  };

  function apply(visit: RuneVisit, effect: Effect, name: string, bonus = 1, source = 'dao'): void {
    const { slot, ring, rune } = visit;
    const fields = {
      sourceRing: ring, configId: rune.configId, effectName: name,
      phaseOffset: ring * 0.24 + (source === 'dao' ? 0 : source === 'core' ? 0.06 : 0.13),
    };
    switch (effect.kind) {
      case 'sword':
      case 'burst': {
        const qiDelta = Math.max(1, Math.floor(base * mult * effect.factor * bonus));
        total += qiDelta;
        releases++;
        write(slot, 'RELEASE', name, { ...fields, configId: effect.kind === 'sword' ? 'dao_sword' : 'dao_burst', qiDelta });
        break;
      }
      case 'gather': {
        const baseQiDelta = Math.round(effect.amount * bonus);
        base += baseQiDelta;
        write(slot, 'AMPLIFY', name, { ...fields, baseQiDelta });
        break;
      }
      case 'mult': {
        const multiplierDelta = effect.amount * bonus;
        mult += multiplierDelta;
        write(slot, 'AMPLIFY', name, { ...fields, multiplierDelta });
        break;
      }
      case 'guard': {
        const guardDelta = Math.round(effect.amount * bonus);
        guard += guardDelta;
        write(slot, 'SYNERGY', name, { ...fields, guardDelta });
        break;
      }
    }
  }

  for (let slot = 0; slot < SLOTS_PER_RING; slot++) {
    for (const visit of visits.filter(v => v.slot === slot)) {
      const { rune, ring } = visit;
      const label = rune.suit ? `${SUITS[rune.suit].name}纹·${rune.name}` : rune.name;
      const params = getLevelParams(rune.configId, rune.level);
      switch (rune.configId) {
        case 'dao_gather': {
          const amount = gatherAmount(params.baseQiAdd ?? 20, stage);
          apply(visit, { kind: 'gather', amount }, label);
          if (realmIndex === 3 && !coreUsed && rune.suit === 'river') {
            coreUsed = true;
            apply(visit, { kind: 'gather', amount }, '元婴·回川聚灵', 0.5, 'core');
          }
          amplified++;
          break;
        }
        case 'dao_crit':
          apply(visit, { kind: 'mult', amount: params.multiplierAdd ?? 0.5 }, label);
          amplified++;
          break;
        case 'dao_jump':
          apply(visit, { kind: 'mult', amount: 0.35 + 0.12 * ring }, label);
          amplified++;
          break;
        case 'dao_resonance':
          apply(visit, { kind: 'mult', amount: 0.20 + 0.10 * Math.min(amplified, 6) }, label);
          amplified++;
          break;
        case 'dao_reverse':
          apply(visit, { kind: 'guard', amount: guardAmount(10, stage) }, label);
          break;
        case 'dao_chain':
          split = Math.min(2, split + 1);
          write(slot, 'SYNERGY', '分光蓄势', { sourceRing: ring, phaseOffset: ring * 0.24, effectName: '分光蓄势' });
          break;
        case 'dao_sword':
        case 'dao_burst': {
          const kind = rune.configId === 'dao_sword' ? 'sword' : 'burst';
          const factor = (params.releaseFactor ?? 1) + (kind === 'sword' ? 0.63 : 0.35);
          apply(visit, { kind, factor }, label);
          for (let n = 0; n < split; n++) apply(visit, { kind, factor: 0.4 }, '分光余击', 1, 'core');
          split = 0;
          break;
        }
      }

      if (rune.suit === 'mountain' && ++mountain === 3 && realmIndex === 2) {
        apply(visit, { kind: 'sword', factor: 0.85 }, '金丹·丹火斩', 1, 'core');
      }
      for (const match of matches) {
        const last = match.visits.at(-1)!;
        if (last.slot !== slot || last.ring !== ring) continue;
        const { item } = match;
        let effect = item.effect;
        if (effect.kind === 'guard') effect = { ...effect, amount: guardAmount(effect.amount, stage) };
        if (effect.kind === 'gather') effect = { ...effect, amount: gatherAmount(effect.amount, stage) };
        const inspired = realmIndex === 4 && !coreUsed && item.trigger.kind === 'pair';
        if (inspired) coreUsed = true;
        apply(visit, effect, inspired ? `神念·${item.name}` : item.name, inspired ? 1.55 : 1, 'item');
      }
    }
    write(slot, 'MOVE', '周天顺行', { fromRing: 0, fromSlot: slot, toRing: 0, toSlot: (slot + 1) % SLOTS_PER_RING });
  }
  write(0, 'EXPIRE', '周天归元');
  return { logs, guard, turnQiGenerated: total, totalSpawned: 1, expiredCount: 1, releasedCount: releases };
}

export function describeStackedDao(dao: DaoRhyme, stage: number, ring: number): string {
  const params = getLevelParams(dao.configId, dao.level);
  switch (dao.configId) {
    case 'dao_gather': return `基础气 +${gatherAmount(params.baseQiAdd ?? 20, stage)}`;
    case 'dao_crit': return `倍率 +${(params.multiplierAdd ?? 0.5).toFixed(2)}`;
    case 'dao_jump': return `本层升维，倍率 +${(0.35 + 0.12 * ring).toFixed(2)}`;
    case 'dao_resonance': return '此前每次道韵增幅都强化本次倍率加成，最多计六次';
    case 'dao_reverse': return `护盾 +${guardAmount(10, stage)}，抵消本轮反攻`;
    case 'dao_chain': return '给下次道韵释放蓄一道分光余击，本轮最多叠两道';
    case 'dao_sword': return `蓄一剑，威力 ×${((params.releaseFactor ?? 1) + 0.63).toFixed(2)}`;
    case 'dao_burst': return `蓄一道灵爆，威力 ×${((params.releaseFactor ?? 1) + 0.35).toFixed(2)}`;
    default: return dao.description;
  }
}
