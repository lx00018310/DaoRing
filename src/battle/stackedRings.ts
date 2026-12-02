import { BOARD, createDao, getLevelParams } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, DaoSuit, RingTrack, SimulationLogEntry, SimulationResult } from '../types';
import type { SlotRef } from './timeline';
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
  const firstGather = shuffled(catalog.filter(n => n.configId === 'dao_gather' && n.suit === releases[0].suit), rng)[0];
  const reserved = new Set([...releases, firstGather]);
  const bag = shuffled(catalog.filter(n => !reserved.has(n)), rng);
  return RING_LAYER_NAMES.map((_, ringIdx) => {
    const slots: DaoRhyme[] = [];
    const positions = shuffled(Array.from({ length: SLOTS_PER_RING }, (_, i) => i), rng);
    if (ringIdx === 0) {
      const gatherEye = Math.floor(rng() * (SLOTS_PER_RING - 1));
      const attackEye = gatherEye + 1;
      slots[gatherEye] = firstGather;
      slots[attackEye] = releases[ringIdx];
      positions.filter(pos => pos !== gatherEye && pos !== attackEye).forEach(pos => { slots[pos] = bag.shift()!; });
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

const releaseNames = { dao_sword: '万剑', dao_burst: '灵爆' } as const;
type ReleaseId = keyof typeof releaseNames;
const purityPerEye = 45;

export interface DaoArt {
  id: string;
  name: string;
  suit: DaoSuit;
  glyph: string;
  release: ReleaseId;
}

const artNames: Record<DaoSuit, Record<ReleaseId, string>> = {
  mountain: { dao_sword: '藏锋剑诀', dao_burst: '叩山雷法' },
  river: { dao_sword: '引川剑法', dao_burst: '惊涛诀' },
  star: { dao_sword: '点星掠剑', dao_burst: '坠星雷' },
  moon: { dao_sword: '映月剑诀', dao_burst: '落月诀' },
};

export const DAO_ARTS: readonly DaoArt[] = suits.flatMap(suit =>
  (Object.keys(releaseNames) as ReleaseId[]).map(release => ({
    id: `${suit}-${release}`, name: artNames[suit][release], suit, glyph: SUITS[suit].mark, release,
  })),
);
export const getDaoArt = (id: string): DaoArt => DAO_ARTS.find(art => art.id === id)!;
export const daoArtLimit = (realm: number): number => Math.min(4, 2 + Math.floor(realm / 2));

export function daoArtDescription(art: DaoArt): string {
  const suit = SUITS[art.suit].name;
  return `${suit}纹${releaseNames[art.release]}出招时，前方每连续一眼${suit}纹，这一击伤害 +${purityPerEye}%`;
}

export function coreDescription(realm: number): string {
  return ({
    2: '每周天遇到第三枚山纹时，追加一记丹火斩（威力 ×0.85）',
    3: '每周天首次经过川纹聚灵时，元婴额外复现一半聚灵',
    4: '每周天首次精纯出招时，神念将这一击的精纯加成提高 55%',
  } as Record<number, string>)[realm] ?? '';
}

export interface RuneVisit extends SlotRef { rune: DaoRhyme }
export interface DaoArtMatch {
  art: DaoArt;
  route: RuneVisit[];
  end: RuneVisit;
  bonus: number;
  inspired: boolean;
}

export const pathIndex = ({ ring, slot }: SlotRef): number => ring * SLOTS_PER_RING + slot;

/** 依主光晕顺序计数，同花色跨环不断开。空眼或其他花色会清空脉络。 */
export function forecastDaoArts(board: readonly RingTrack[], ids: readonly string[], realm = 0): DaoArtMatch[] {
  const equipped = ids.map(getDaoArt);
  if (!equipped.length) return [];
  const found: DaoArtMatch[] = [];
  let chain: RuneVisit[] = [];
  for (const track of board) {
    if (!track.unlocked) break;
    for (const [slot, rune] of track.slots.entries()) {
      if (!rune?.suit || rune.suit !== chain.at(-1)?.rune.suit) chain = [];
      if (!rune?.suit) continue;
      const end = { ring: track.ringIdx, slot, rune };
      chain.push(end);
      if (chain.length < 2 || rune.category !== 'RELEASE') continue;
      const art = equipped.find(art => art.suit === rune.suit && art.release === rune.configId);
      if (!art) continue;
      const inspired = realm === 4 && found.length === 0;
      const bonus = Math.round(purityPerEye * (chain.length - 1) * (inspired ? 1.55 : 1));
      found.push({ art, route: [...chain], end, bonus, inspired });
    }
  }
  return found;
}

export function compareDaoArtPaths(before: DaoArtMatch[], after: DaoArtMatch[], target: SlotRef) {
  const oldByEnd = new Map(before.map(match => [pathIndex(match.end), match]));
  const newByEnd = new Map(after.map(match => [pathIndex(match.end), match]));
  const terminalEyes = [...new Set([...oldByEnd.keys(), ...newByEnd.keys()])].sort((a, b) => a - b);
  const eye = pathIndex(target);
  return terminalEyes.flatMap(index => {
    const oldMatch = oldByEnd.get(index);
    const newMatch = newByEnd.get(index);
    const start = pathIndex((newMatch ?? oldMatch)!.route[0]);
    if (oldMatch && newMatch && oldMatch.art === newMatch.art && oldMatch.bonus === newMatch.bonus
      && pathIndex(oldMatch.route[0]) === start && (eye < start || eye > index)) return [];
    return [{ index, before: oldMatch, after: newMatch }];
  });
}

export function drawDaoArts(
  board: readonly RingTrack[], owned: readonly string[], rng: () => number, starter = false, offerSize = 3,
): string[] {
  const candidates = shuffled(DAO_ARTS.filter(art => !owned.includes(art.id)), rng);
  const canTrigger = new Set(forecastDaoArts(board, candidates.map(art => art.id)).map(match => match.art.id));
  const available = candidates.filter(art => canTrigger.has(art.id));
  const picked = available.slice(0, starter ? offerSize : 1);
  return [...picked, ...candidates.filter(art => !picked.includes(art))].slice(0, offerSize).map(art => art.id);
}

export function daoArtShopPrice(stage: number): number {
  return Math.round(Math.max(18, stackedStageRule(stage).foePowerTarget * 0.055));
}

export function stackedInitialPower(stage: number): { base: number; mult: number } {
  return { base: BOARD.initialBaseQi + stage * 5, mult: BOARD.initialMultiplier + stage * 0.14 };
}

/** 精纯只提高主光晕上对应的一次原生出招，余光仍可独立触发普通道韵。 */
export function simulateStackedRings(
  board: readonly RingTrack[], ids: readonly string[], stage: number, rng: () => number = Math.random,
): SimulationResult {
  const { realmIndex } = stackedStageRule(stage);
  const { base, mult } = stackedInitialPower(stage);
  let mountain = 0;
  let infantUsed = false;
  const matches = new Map(forecastDaoArts(board, ids, realmIndex).map(match => [pathIndex(match.end), match]));
  return simulateBoardTick(board, rng, {
    fullCycleMode: true, continuousRings: true,
    treasureMods: { initialBaseQiBonus: base - BOARD.initialBaseQi, initialMultBonus: mult - BOARD.initialMultiplier },
    mainReleaseBoost(pulse) {
      const match = matches.get(pathIndex({ ring: pulse.ringIdx, slot: pulse.slotIdx }));
      if (!match) return;
      return { multiplier: 1 + match.bonus / 100, label: `${match.inspired ? '神念·' : ''}精纯 +${match.bonus}%` };
    },
    onMainRune(pulse, rune, emit) {
      const fields: Partial<SimulationLogEntry> = { sourceRing: pulse.ringIdx, configId: rune.configId };
      if (realmIndex === 2 && rune.suit === 'mountain' && ++mountain === 3) {
        const qiDelta = Math.max(1, Math.floor(pulse.baseQi * pulse.multiplier * 0.85));
        emit('RELEASE', '金丹·丹火斩', { ...fields, configId: 'dao_sword', effectName: '金丹·丹火斩', qiDelta });
      } else if (realmIndex === 3 && !infantUsed && rune.suit === 'river' && rune.configId === 'dao_gather') {
        infantUsed = true;
        const baseQiDelta = Math.round((getLevelParams(rune.configId, rune.level).baseQiAdd ?? 20) / 2);
        pulse.baseQi += baseQiDelta;
        emit('AMPLIFY', '元婴·回川聚灵', { ...fields, effectName: '元婴·回川聚灵', baseQiDelta });
      }
    },
  });
}
export function describeStackedDao(dao: DaoRhyme): string {
  const params = getLevelParams(dao.configId, dao.level);
  if (dao.configId === 'dao_jump') return `基础气 +${params.baseQiBonus ?? 0}，倍率 +${Math.min(1.25, (params.jumpMultFactor ?? 1) - 0.85).toFixed(2)}，继续顺行`;
  if (dao.configId === 'dao_reverse') return `逆流回气 +${6 + dao.level * 4}，继续顺行`;
  if (dao.configId === 'dao_chain') return '分出一道半速余光，独立经过并触发后续道韵';
  if (dao.category === 'RELEASE') return `${dao.name}蓄入齐射，光晕继续顺行`;
  return dao.description;
}
