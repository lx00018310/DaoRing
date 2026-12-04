// ============================================================
// DaoRing · 隐晦卜卦演算与魔修牌库红→蓝光谱排序
// 严格遵循三锚点评分：
//   - 平均每个组合都能斩杀对手（且我方存活） -> 100
//   - 平均每个组合不亏不赚 -> 50
//   - 平均每个组合都被对手斩杀 -> 0
// 前台隐晦展示：易卦五档（大吉~大凶）+ 写法 B 顺逆两极短句，不直接暴露精确数字。
// ============================================================
import { daoArtPower, getArtNetworkModifiers, type DaoArt } from './daoDeck';
import { traceDaoNetwork, type DaoNetworkTrace } from './daoNetwork';
import { resolveDualSlotExchange } from './opponent';
import type { MutatedKind, RingTrack } from '../types';

export type HexagramTier = '大吉' | '小吉' | '平卦' | '小凶' | '大凶';

export interface DivinationReport {
  /** 内部平均分 [0..100]，仅供测试校验与档位映射，不在前台直接显示数字 */
  avgScore: number;
  hexagram: HexagramTier;
  subtitle: string;
  /** 写法 B：顺逆两极短句 */
  bestPolarity: string;
  worstPolarity: string;
  comboCount: number;
}

export interface RankedFoeCard {
  art: DaoArt;
  power: number;
  /** 0 (最红/最高攻) -> 1 (最蓝/最厚守) */
  heatRatio: number;
  color: string;
  played: boolean;
}

function lerpHex(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * clamped);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * clamped);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * clamped);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 0 = 深红(极攻) -> 0.5 = 琥珀/青 -> 1 = 深蓝(极守) */
export function spectrumColor(ratio: number): string {
  const r = Math.max(0, Math.min(1, ratio));
  if (r < 0.35) return lerpHex([255, 46, 76], [255, 168, 56], r / 0.35);
  if (r < 0.65) return lerpHex([255, 168, 56], [56, 210, 210], (r - 0.35) / 0.3);
  return lerpHex([56, 210, 210], [48, 128, 255], (r - 0.65) / 0.35);
}

/**
 * 将魔修整副 12 张牌库按「攻击力从高到低 → 防御力从低到高」排序，并赋予红到蓝渐变色。
 */
export function rankFoeDeckSpectrum(
  deck: readonly DaoArt[],
  discardPile: readonly DaoArt[],
  foeTrace: DaoNetworkTrace,
): RankedFoeCard[] {
  const discardCounts = new Map<string, number>();
  for (const c of discardPile) {
    discardCounts.set(c.id, (discardCounts.get(c.id) ?? 0) + 1);
  }

  const withMetrics = deck.map(art => {
    const power = daoArtPower(art, null, foeTrace);
    // 攻牌排序键为 +power，守牌为 -power（实现高攻最前红，厚守最后蓝）
    const sortKey = art.role === 'attack' ? power : -power;
    const usedCount = discardCounts.get(art.id) ?? 0;
    let played = false;
    if (usedCount > 0) {
      played = true;
      discardCounts.set(art.id, usedCount - 1);
    }
    return { art, power, sortKey, played };
  });

  withMetrics.sort((a, b) => b.sortKey - a.sortKey);
  const n = Math.max(1, withMetrics.length - 1);
  return withMetrics.map((item, idx) => {
    const heatRatio = withMetrics.length <= 1 ? 0 : idx / n;
    return {
      art: item.art,
      power: item.power,
      heatRatio,
      color: spectrumColor(heatRatio),
      played: item.played,
    };
  });
}

/**
 * 单组合评分函数（严格对齐 100 / 50 / 0 三锚点）：
 * - 我方斩杀对手且我方存活 -> 100
 * - 同归于尽 -> 15（规则判定陨落）
 * - 我方被斩杀 -> 0
 * - 双方存活 -> 50 + 45 * tanh((myShare - foeShare) * 2.4)，不亏不赚时严格 = 50
 */
export function scoreDuelOutcome(
  dmgToFoe: number,
  dmgToPlayer: number,
  playerCult: number,
  foeCult: number,
): number {
  const foeDefeated = dmgToFoe >= foeCult;
  const playerFallen = dmgToPlayer >= playerCult;
  if (foeDefeated && !playerFallen) return 100;
  if (playerFallen && !foeDefeated) return 0;
  if (foeDefeated && playerFallen) return 15;

  const myShare = dmgToFoe / Math.max(1, foeCult);
  const foeShare = dmgToPlayer / Math.max(1, playerCult);
  const adv = myShare - foeShare;
  return Number((50 + 45 * Math.tanh(adv * 2.4)).toFixed(2));
}

function summarizePolarity(
  dmgToFoe: number,
  dmgToPlayer: number,
  shielded: number,
  reflected: number,
  playerCult: number,
  foeCult: number,
  isBest: boolean,
): string {
  if (dmgToFoe >= foeCult && dmgToPlayer < playerCult) return '一举斩魔';
  if (dmgToPlayer >= playerCult) return '恐遭绝杀';
  const myShare = dmgToFoe / Math.max(1, foeCult);
  const foeShare = dmgToPlayer / Math.max(1, playerCult);
  if (isBest) {
    if (myShare >= 0.45 && foeShare <= 0.1) return '破阵重创';
    if (reflected > 0 && foeShare <= 0.08) return '化盾反震';
    if (shielded > 0 && foeShare <= 0.1) return '稳守蓄势';
    if (myShare > foeShare + 0.08) return '占优压制';
    return '勉力周旋';
  }
  if (foeShare >= 0.45) return '重创险境';
  if (dmgToFoe === 0 && foeShare > 0.15) return '撞盾受挫';
  if (foeShare > myShare + 0.08) return '略处下风';
  return '微损换血';
}

/**
 * 卜卦演算：拿我方已选 (slot1, slot2) 对魔修所有剩余未发牌的有序 2 张组合 (foe1, foe2) 进行推演。
 */
export function castDivination(
  slot1: DaoArt,
  slot2: DaoArt,
  board: readonly RingTrack[],
  mutatedNodes: ReadonlyMap<number, MutatedKind>,
  stageIndex: number,
  stageColliderUsed: boolean,
  yuanYingSlot: number,
  playerCult: number,
  foeRemainingDeck: readonly DaoArt[],
  foeTrace: DaoNetworkTrace,
  foeCult: number,
): DivinationReport {
  const col1 = !stageColliderUsed && slot1.role === 'attack';
  const col2 = !stageColliderUsed && !col1 && slot2.role === 'attack';

  const trace1 = traceDaoNetwork(board, {
    mutatedNodes,
    modifiers: getArtNetworkModifiers(slot1),
    collider: col1 ? { stageIndex, yuanYingSlot, active: true } : undefined,
  });
  const trace2 = traceDaoNetwork(board, {
    mutatedNodes,
    modifiers: getArtNetworkModifiers(slot2),
    collider: col2 ? { stageIndex, yuanYingSlot, active: true } : undefined,
  });

  // 枚举魔修剩余未发牌全部有序组合 P(n, 2)
  const pool = foeRemainingDeck.length >= 2 ? foeRemainingDeck : [foeRemainingDeck[0], foeRemainingDeck[0]].filter(Boolean);
  const outcomes: {
    score: number;
    dmgToFoe: number;
    dmgToPlayer: number;
    shielded: number;
    reflected: number;
  }[] = [];

  for (let i = 0; i < pool.length; i++) {
    for (let j = 0; j < pool.length; j++) {
      if (pool.length >= 2 && i === j) continue;
      const foe1 = pool[i];
      const foe2 = pool[j];
      const p1 = daoArtPower(slot1, foe1.suit, trace1, { slotIndex: 0 });
      const f1 = daoArtPower(foe1, slot1.suit, foeTrace);
      const ex1 = resolveDualSlotExchange(slot1, foe1, p1, f1, trace1, playerCult);

      const p2 = daoArtPower(slot2, foe2.suit, trace2, {
        slotIndex: 1,
        carryBonusPct: ex1.carryOut.bonusPct,
        carryFlatPower: ex1.carryOut.flatPower,
        prevSlotWasAttack: slot1.role === 'attack',
        prevSlotPower: p1,
      });
      const f2 = daoArtPower(foe2, slot2.suit, foeTrace);
      const ex2 = resolveDualSlotExchange(
        slot2,
        foe2,
        p2,
        f2,
        trace2,
        Math.max(0, playerCult - ex1.damageToPlayer - ex1.selfBurn),
      );

      const dmgToFoe = ex1.damageToFoe + ex2.damageToFoe;
      const dmgToPlayer = ex1.damageToPlayer + ex1.selfBurn + ex2.damageToPlayer + ex2.selfBurn;
      const score = scoreDuelOutcome(dmgToFoe, dmgToPlayer, playerCult, foeCult);
      outcomes.push({
        score,
        dmgToFoe,
        dmgToPlayer,
        shielded: ex1.shieldGenerated + ex2.shieldGenerated,
        reflected: ex1.reflectedDamage + ex2.reflectedDamage,
      });
    }
  }

  const count = Math.max(1, outcomes.length);
  const avgScore = outcomes.reduce((s, o) => s + o.score, 0) / count;
  const sorted = [...outcomes].sort((a, b) => a.score - b.score);
  const worstSample = sorted[Math.floor(sorted.length * 0.1)] ?? sorted[0];
  const bestSample = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))] ?? sorted[sorted.length - 1];

  let hexagram: HexagramTier = '平卦';
  let subtitle = '胜负一线';
  if (avgScore >= 76) { hexagram = '大吉'; subtitle = '势如破竹'; }
  else if (avgScore >= 58) { hexagram = '小吉'; subtitle = '略占先机'; }
  else if (avgScore >= 42) { hexagram = '平卦'; subtitle = '胜负一线'; }
  else if (avgScore >= 24) { hexagram = '小凶'; subtitle = '暗藏杀机'; }
  else { hexagram = '大凶'; subtitle = '危如累卵'; }

  return {
    avgScore: Number(avgScore.toFixed(2)),
    hexagram,
    subtitle,
    bestPolarity: summarizePolarity(
      bestSample.dmgToFoe, bestSample.dmgToPlayer, bestSample.shielded, bestSample.reflected, playerCult, foeCult, true,
    ),
    worstPolarity: summarizePolarity(
      worstSample.dmgToFoe, worstSample.dmgToPlayer, worstSample.shielded, worstSample.reflected, playerCult, foeCult, false,
    ),
    comboCount: count,
  };
}
