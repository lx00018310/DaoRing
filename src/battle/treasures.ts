// ============================================================
// 天材地宝双层组合引擎（宽组合：五行/流派标签羁绊 + 窄组合：特定本命炼化配方）
// 玩家与对手共享同一套结算逻辑
// ============================================================
import rawData from '../data/treasures.json';
import type { TreasureModifiers } from '../types';

export type TreasureTag = '剑' | '雷' | '金' | '木' | '阵';

export interface TreasureConfig {
  id: string;
  name: string;
  glyph: string;
  tags: TreasureTag[];
  rarity: 'common' | 'rare';
  price: number;
  description: string;
  modifiers: TreasureModifiers;
}

export interface TagSynergyThreshold {
  count: number;
  desc: string;
  modifiers: TreasureModifiers;
}

export interface TagSynergyConfig {
  tag: TreasureTag;
  name: string;
  thresholds: TagSynergyThreshold[];
}

export interface RecipeConfig {
  id: string;
  name: string;
  glyph: string;
  ingredients: [string, string];
  description: string;
  modifiers: TreasureModifiers;
}

export interface ActiveTagSynergy {
  tag: TreasureTag;
  name: string;
  count: number;
  activeThreshold: number;
  desc: string;
}

export interface TreasureEvaluation {
  treasures: TreasureConfig[];
  tagCounts: Record<TreasureTag, number>;
  activeSynergies: ActiveTagSynergy[];
  forgedRecipes: RecipeConfig[];
  modifiers: TreasureModifiers;
}

const DATA = rawData as {
  treasures: TreasureConfig[];
  tagSynergies: TagSynergyConfig[];
  recipes: RecipeConfig[];
};

const TREASURE_MAP = new Map<string, TreasureConfig>(DATA.treasures.map((t) => [t.id, t]));

export const ALL_TREASURES: readonly TreasureConfig[] = DATA.treasures;
export const ALL_TREASURE_IDS: readonly string[] = DATA.treasures.map((t) => t.id);
export const ALL_TAG_SYNERGIES: readonly TagSynergyConfig[] = DATA.tagSynergies;
export const ALL_RECIPES: readonly RecipeConfig[] = DATA.recipes;

export const TAG_COLORS: Record<TreasureTag, string> = {
  剑: '#76ffe4',
  雷: '#ff9c64',
  金: '#ffe27a',
  木: '#7ef29c',
  阵: '#c8a2ff',
};

export function getTreasureConfig(id: string): TreasureConfig {
  const cfg = TREASURE_MAP.get(id);
  if (!cfg) throw new Error(`Unknown treasure id: ${id}`);
  return cfg;
}

function mergeMods(target: TreasureModifiers, src: TreasureModifiers): void {
  if (src.initialBaseQiBonus) target.initialBaseQiBonus = (target.initialBaseQiBonus ?? 0) + src.initialBaseQiBonus;
  if (src.initialMultBonus) target.initialMultBonus = (target.initialMultBonus ?? 0) + src.initialMultBonus;
  if (src.releaseFactorBonus) target.releaseFactorBonus = (target.releaseFactorBonus ?? 0) + src.releaseFactorBonus;
  if (src.swordFactorBonus) target.swordFactorBonus = (target.swordFactorBonus ?? 0) + src.swordFactorBonus;
  if (src.burstFactorBonus) target.burstFactorBonus = (target.burstFactorBonus ?? 0) + src.burstFactorBonus;
  if (src.critChanceBonus) target.critChanceBonus = (target.critChanceBonus ?? 0) + src.critChanceBonus;
  if (src.critFactorBonus) target.critFactorBonus = (target.critFactorBonus ?? 0) + src.critFactorBonus;
  if (src.jumpChanceBonus) target.jumpChanceBonus = (target.jumpChanceBonus ?? 0) + src.jumpChanceBonus;
  if (src.jumpMultBonus) target.jumpMultBonus = (target.jumpMultBonus ?? 0) + src.jumpMultBonus;
  if (src.extraSplitChanceBonus) target.extraSplitChanceBonus = (target.extraSplitChanceBonus ?? 0) + src.extraSplitChanceBonus;
  if (src.drainRatioBonus) target.drainRatioBonus = (target.drainRatioBonus ?? 0) + src.drainRatioBonus;
  if (src.flatPowerMult) target.flatPowerMult = (target.flatPowerMult ?? 1) * src.flatPowerMult;
}

/** 结算一组天材地宝的单件属性 + 宽标签羁绊 + 窄炼化本命仙宝 */
export function evaluateTreasures(treasureIds: readonly string[]): TreasureEvaluation {
  const uniqueIds = [...new Set(treasureIds)].filter((id) => TREASURE_MAP.has(id));
  const treasures = uniqueIds.map((id) => getTreasureConfig(id));
  const idSet = new Set(uniqueIds);

  const modifiers: TreasureModifiers = { flatPowerMult: 1 };
  const tagCounts: Record<TreasureTag, number> = { 剑: 0, 雷: 0, 金: 0, 木: 0, 阵: 0 };

  for (const t of treasures) {
    mergeMods(modifiers, t.modifiers);
    for (const tag of t.tags) {
      tagCounts[tag] += 1;
    }
  }

  const activeSynergies: ActiveTagSynergy[] = [];
  for (const syn of ALL_TAG_SYNERGIES) {
    const cnt = tagCounts[syn.tag];
    let matched: TagSynergyThreshold | null = null;
    for (const th of syn.thresholds) {
      if (cnt >= th.count) matched = th;
    }
    if (matched) {
      mergeMods(modifiers, matched.modifiers);
      activeSynergies.push({
        tag: syn.tag,
        name: syn.name,
        count: cnt,
        activeThreshold: matched.count,
        desc: matched.desc,
      });
    }
  }

  const forgedRecipes: RecipeConfig[] = [];
  for (const rec of ALL_RECIPES) {
    if (rec.ingredients.every((ing) => idSet.has(ing))) {
      mergeMods(modifiers, rec.modifiers);
      forgedRecipes.push(rec);
    }
  }

  return { treasures, tagCounts, activeSynergies, forgedRecipes, modifiers };
}

/** 检测若获得候选天材地宝 candidateId，能否立刻触发尚未合成的本命仙宝配方 */
export function findCraftableRecipesForCandidate(
  ownedIds: readonly string[],
  candidateId: string,
): RecipeConfig[] {
  const owned = new Set(ownedIds);
  if (owned.has(candidateId)) return [];
  const nextSet = new Set([...owned, candidateId]);
  return ALL_RECIPES.filter(
    (rec) =>
      rec.ingredients.includes(candidateId) &&
      !rec.ingredients.every((ing) => owned.has(ing)) &&
      rec.ingredients.every((ing) => nextSet.has(ing)),
  );
}
