// ============================================================
// DaoRing · 十二环 108 节点道运网络 + 道法卡组战斗桥接层
// ============================================================
import { BOARD, createDao, getLevelParams } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, DaoSuit, RingTrack, SimulationLogEntry, SimulationResult } from '../types';
import {
  DAO_ART_CATALOG,
  evaluateDaoDeckSynergies,
  getDaoArtDef,
  rollMarketOffers,
  type DaoArtCard,
  type DaoArtDef,
  type SynergyMatch,
} from './daoDeck';
import {
  classifyNodeRole,
  NODE_ROLE_META,
  networkIndex,
  traceDaoNetwork,
  type DaoNetworkTrace,
} from './daoNetwork';
import type { SlotRef } from './timeline';
import { getStageRule, SLOTS_PER_RING, type StageRule } from './twelveStages';

export const SUITS: Record<DaoSuit, { name: string; mark: string; color: string }> = {
  mountain: { name: '山', mark: '▲', color: '#e8bd7f' },
  river: { name: '川', mark: '≋', color: '#82e3c3' },
  star: { name: '星', mark: '✦', color: '#bcb2ff' },
  moon: { name: '月', mark: '☾', color: '#b4deff' },
};
const suits = Object.keys(SUITS) as DaoSuit[];

// 预设库按固定数量展开为 108 枚节点，每枚拥有编号、四象花色（山川星月）、节点类型（跃迁/分光/共鸣/回溯/聚灵/锋芒/出招）与阶位。
const runeBook = [
  ['dao_gather', [1, 1, 2, 2]],
  ['dao_crit', [1, 1, 2, 2]],
  ['dao_chain', [1, 1, 2]],
  ['dao_jump', [1, 1, 2]],
  ['dao_reverse', [1, 2]],
  ['dao_resonance', [1, 1, 2]],
  ['dao_sword', [1, 1, 2, 2]],
  ['dao_burst', [1, 1, 2, 2]],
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
    ...rule,
    lockedRings: 0,
    activeRingCount: rule.stageNumber,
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
    suits.flatMap(suit =>
      levels.map((level, copy) => ({
        ...createDao(configId, level, `rune-${configId}-${suit}-${copy}`),
        suit,
      })),
    ),
  );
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
      positions
        .filter(pos => pos !== gatherEye && pos !== attackEye)
        .forEach(pos => {
          slots[pos] = bag.shift()!;
        });
    } else {
      slots[positions[0]] = releases[ringIdx];
      bag.splice(0, SLOTS_PER_RING - 1).forEach((dao, i) => {
        slots[positions[i + 1]] = dao;
      });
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
  roleLabel: string;
}

/**
 * 洗髓重塑抽选：保证 3 枚候选中至少包含 1 枚路径拓扑节点（跃迁/分光/共鸣/回溯）
 * 与 1 枚不同花色的强力增幅/出招节点，让每次洗髓都是策略性改线决策。
 */
export function drawWashOffers(stage: number, rng: () => number): WashOffer[] {
  const level = () => Math.min(5, 1 + Math.floor((stage + 1) / 3) + Number(rng() < 0.28));
  const topoIds = ['dao_jump', 'dao_chain', 'dao_resonance', 'dao_reverse'] as const;
  const coreIds = ['dao_gather', 'dao_crit', 'dao_sword', 'dao_burst'] as const;

  const picked: { configId: string; suit: DaoSuit }[] = [];
  const shuffledSuits = shuffled(suits, rng);

  // 1. 必出 1 枚拓扑改线节点
  const t1 = topoIds[Math.floor(rng() * topoIds.length)];
  picked.push({ configId: t1, suit: shuffledSuits[0] });

  // 2. 必出 1 枚核心增幅/出招节点
  const c1 = coreIds[Math.floor(rng() * coreIds.length)];
  picked.push({ configId: c1, suit: shuffledSuits[1] });

  // 3. 第 3 枚从全池中抽取（偏向另一花色）
  const allIds = runeBook.map(([id]) => id);
  const thirdId = allIds[Math.floor(rng() * allIds.length)];
  picked.push({ configId: thirdId, suit: shuffledSuits[2] });

  return picked.map(({ configId, suit }, i) => {
    const id = `wash-${stage}-${i}`;
    const dao: DaoRhyme = { ...createDao(configId, level(), id), suit };
    const role = classifyNodeRole(dao);
    return { id, dao, roleLabel: NODE_ROLE_META[role].label };
  });
}

// 保持对外导出兼容（供 render / hud / opponent / tests 使用）
export type DaoArt = DaoArtDef;
export const DAO_ARTS: readonly DaoArt[] = DAO_ART_CATALOG;
export const getDaoArt = (id: string): DaoArt => getDaoArtDef(id);
export const daoArtLimit = (realm: number): number => Math.min(4, 2 + Math.floor(realm / 2));

export function daoArtDescription(art: DaoArt, level: 1 | 2 = 1): string {
  return art.describe(level);
}

export function coreDescription(realm: number): string {
  return ({
    2: '每周天经过第三枚山纹时，追加一记丹火斩（威力 ×0.85）',
    3: '每周天首次经过川纹聚灵时，元婴额外复现一半聚灵',
    4: '每周天首次道法协同出招时，神念将这一击的协同加成提高 55%',
  } as Record<number, string>)[realm] ?? '';
}

export type DaoArtMatch = SynergyMatch;
export const pathIndex = networkIndex;

/** 评估一组道法（ID 或卡组实例）在动态 108 节点网络中的全部协同匹配 */
export function forecastDaoArts(
  board: readonly RingTrack[],
  items: readonly (DaoArtCard | string)[],
  realm = 0,
): DaoArtMatch[] {
  return evaluateDaoDeckSynergies(board, items, realm).matches;
}

export function traceBoardNetwork(board: readonly RingTrack[]): DaoNetworkTrace {
  return traceDaoNetwork(board);
}

export function compareDaoArtPaths(before: DaoArtMatch[], after: DaoArtMatch[], target: SlotRef) {
  const keyOf = (m: DaoArtMatch) => `${pathIndex(m.end)}::${m.cardUid ?? m.art.id}`;
  const oldByKey = new Map(before.map(m => [keyOf(m), m]));
  const newByKey = new Map(after.map(m => [keyOf(m), m]));
  const allKeys = [...new Set([...oldByKey.keys(), ...newByKey.keys()])];

  const eye = pathIndex(target);
  return allKeys
    .flatMap(key => {
      const oldMatch = oldByKey.get(key);
      const newMatch = newByKey.get(key);
      const refMatch = (newMatch ?? oldMatch)!;
      const index = pathIndex(refMatch.end);
      if (
        oldMatch &&
        newMatch &&
        oldMatch.art.id === newMatch.art.id &&
        oldMatch.bonus === newMatch.bonus &&
        oldMatch.reason === newMatch.reason &&
        !oldMatch.route.some(r => pathIndex(r) === eye) &&
        !newMatch.route.some(r => pathIndex(r) === eye)
      ) {
        return [];
      }
      return [{ index, before: oldMatch, after: newMatch }];
    })
    .sort((a, b) => a.index - b.index);
}

export function drawDaoArts(
  board: readonly RingTrack[],
  owned: readonly string[],
  rng: () => number,
  starter = false,
  offerSize = 3,
): string[] {
  if (starter) {
    // 开局参悟：确保第一张就能立即在当前阵盘触发，其余混搭跨脉/拓扑
    const offers = rollMarketOffers(board, owned, rng, offerSize);
    const triggering = offers.filter(id => forecastDaoArts(board, [id]).length > 0);
    if (triggering.length > 0) {
      return [triggering[0], ...offers.filter(id => id !== triggering[0])].slice(0, offerSize);
    }
    const anyTrigger = DAO_ARTS.find(a => !owned.includes(a.id) && forecastDaoArts(board, [a.id]).length > 0);
    return anyTrigger
      ? [anyTrigger.id, ...offers.filter(id => id !== anyTrigger.id)].slice(0, offerSize)
      : offers;
  }
  return rollMarketOffers(board, owned, rng, offerSize);
}

export function daoArtShopPrice(stage: number): number {
  return Math.round(Math.max(18, stackedStageRule(stage).foePowerTarget * 0.055));
}

export function stackedInitialPower(stage: number): { base: number; mult: number } {
  return { base: BOARD.initialBaseQi + stage * 5, mult: BOARD.initialMultiplier + stage * 0.14 };
}

export interface StackedSimulationResult extends SimulationResult {
  trace: DaoNetworkTrace;
  matches: DaoArtMatch[];
  extraDrawEarned: number;
}

/**
 * 108 节点动态道运网络 + 道法卡组协同战斗仿真。
 * 主光晕沿动态网络跃迁/顺行，分光余光独立分支，共鸣枢读取邻域同纹连线，
 * 同一出招可叠加多门激活道法的协同倍率、基础气与倍率加成。
 */
export function simulateStackedRings(
  board: readonly RingTrack[],
  items: readonly (DaoArtCard | string)[],
  stage: number,
  rng: () => number = Math.random,
): StackedSimulationResult {
  const { realmIndex } = stackedStageRule(stage);
  const { base, mult } = stackedInitialPower(stage);
  const { trace, matches, totalExtraDraw, totalBranchBoost } = evaluateDaoDeckSynergies(board, items, realmIndex);

  // 按出招阵眼聚合所有命中的道法协同
  const boostsByEye = new Map<
    number,
    { totalBonus: number; baseQiAdd: number; multAdd: number; labels: string[]; inspired: boolean }
  >();
  for (const m of matches) {
    const idx = pathIndex(m.end);
    const cur = boostsByEye.get(idx) ?? { totalBonus: 0, baseQiAdd: 0, multAdd: 0, labels: [], inspired: false };
    cur.totalBonus += m.bonus;
    cur.baseQiAdd += m.extraBaseQi ?? 0;
    cur.multAdd += m.extraMult ?? 0;
    cur.inspired = cur.inspired || m.inspired;
    cur.labels.push(`${m.art.name}+${m.bonus}%`);
    boostsByEye.set(idx, cur);
  }

  const resonanceCounts = new Map<number, number>();
  for (const [idx, neighbors] of trace.resonanceNeighbors.entries()) {
    resonanceCounts.set(idx, neighbors.length);
  }

  let mountain = 0;
  let infantUsed = false;

  const sim = simulateBoardTick(board, rng, {
    fullCycleMode: true,
    continuousRings: true,
    networkLeapTargets: trace.leapTargets,
    networkBranchTargets: trace.branchTargets,
    networkResonanceCounts: resonanceCounts,
    treasureMods: {
      initialBaseQiBonus: base - BOARD.initialBaseQi,
      initialMultBonus: mult - BOARD.initialMultiplier,
    },
    mainReleaseBoost(pulse) {
      const agg = boostsByEye.get(pathIndex({ ring: pulse.ringIdx, slot: pulse.slotIdx }));
      if (!agg) return;
      const prefix = agg.inspired ? '神念·' : '';
      const label =
        agg.labels.length === 1
          ? `${prefix}精纯 +${agg.totalBonus}%`
          : `${prefix}多法协同 +${agg.totalBonus}%`;
      return {
        multiplier: 1 + agg.totalBonus / 100,
        label,
        baseQiAdd: agg.baseQiAdd || undefined,
        multAdd: agg.multAdd || undefined,
      };
    },
    branchReleaseBoost:
      totalBranchBoost > 0
        ? () => ({
            multiplier: 1 + totalBranchBoost / 100,
            label: `分光剑莲 +${totalBranchBoost}%`,
          })
        : undefined,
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

  return { ...sim, trace, matches, extraDrawEarned: totalExtraDraw };
}

export function describeStackedDao(dao: DaoRhyme): string {
  const params = getLevelParams(dao.configId, dao.level);
  const role = NODE_ROLE_META[classifyNodeRole(dao)].label;
  if (dao.configId === 'dao_jump') {
    return `【${role}】跨环/跨眼跃迁至最近同花色节点（跳过异纹接续同脉），基础气 +${params.baseQiBonus ?? 0}，倍率 +${Math.min(1.25, (params.jumpMultFactor ?? 1) - 0.85).toFixed(2)}`;
  }
  if (dao.configId === 'dao_chain') {
    return `【${role}】分出一道支脉余光直指前方关键阵眼，独立触发沿途道韵并激活分光类道法`;
  }
  if (dao.configId === 'dao_resonance') {
    return `【${role}】扫描同环左右与内外环邻接的同花色节点形成共鸣网，每条连线提升倍率`;
  }
  if (dao.configId === 'dao_reverse') {
    return `【${role}】回溯重鸣上一眼道韵（同花色可延伸同脉深度），气 +${10 + dao.level * 5}、倍率 +${(0.18 + dao.level * 0.08).toFixed(2)}`;
  }
  if (dao.category === 'RELEASE') return `【${role}】${dao.name}蓄入齐射，沿动态脉络触发全部匹配道法协同`;
  return `【${role}】${dao.description}`;
}
