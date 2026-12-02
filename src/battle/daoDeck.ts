// ============================================================
// DaoRing · 道法卡组构筑、抽牌循环、坊市精进与多流派协同引擎
// 支持：
// 1. 同脉纯色流（连续同花色路径加成，跃迁架桥可无缝延续）
// 2. 跨脉交错流（奖励跨越不同道运花色：四象交错、山水相济、星月同辉、万象织脉）
// 3. 拓扑枢纽流（奖励跃迁、分光、回溯等改变路径的道运节点）
// 4. 共鸣统御流（奖励共鸣邻接网络及同脉+跨脉双修）
// 5. 完整卡组循环（牌库 / 手牌 / 弃牌堆 / 运用槽 / 调息换牌 / 坊市买牌、刷新、精进、除牌）
// ============================================================
import type { DaoSuit, RingTrack } from '../types';
import { networkIndex, traceDaoNetwork, type DaoNetworkTrace, type TracedNode } from './daoNetwork';
import type { SlotRef } from './timeline';

export type DaoArtArchetype = 'pure' | 'cross' | 'topology' | 'resonance';
export type DaoArtRarity = 'common' | 'rare' | 'mythic';
export type ReleaseId = 'dao_sword' | 'dao_burst';

export interface DaoArtDef {
  id: string;
  name: string;
  archetype: DaoArtArchetype;
  tag: string;
  glyph: string;
  color: string;
  rarity: DaoArtRarity;
  suit?: DaoSuit;
  release?: ReleaseId;
  /** Lv1 与 Lv2(精进) 的核心增益百分比 */
  bonusPerUnit: [number, number];
  /** 额外描述函数 */
  describe: (level: 1 | 2) => string;
}

export interface DaoArtCard {
  uid: string;
  artId: string;
  level: 1 | 2;
}

export interface DaoDeckState {
  /** 本局拥有的完整道法卡组 */
  deck: DaoArtCard[];
  /** 当前关抽牌堆（存 uid） */
  drawPile: string[];
  /** 当前回合手牌（存 uid） */
  hand: string[];
  /** 当前关弃牌堆（存 uid） */
  discardPile: string[];
  /** 本回合从手牌中挑选「运用」的道法（存 uid，上限随境界 2~4） */
  active: string[];
  /** 本关剩余免费「调息换牌」次数 */
  mulligansLeft: number;
  /** 下回合额外抽牌数（由万象织脉经等跨脉道法触发） */
  extraDrawNextTurn: number;
}

export interface SynergyMatch {
  art: DaoArtDef;
  cardUid?: string;
  level: 1 | 2;
  route: SlotRef[];
  end: { ring: number; slot: number; rune: TracedNode['rune'] };
  bonus: number;
  inspired: boolean;
  reason: string;
  /** 额外触发的局内效果 */
  extraBaseQi?: number;
  extraMult?: number;
  extraDraw?: number;
  branchBoost?: number;
}

export interface MarketState {
  offers: string[];
  boughtIds: string[];
  rerollsUsed: number;
  upgradedUid: string | null;
  removedUid: string | null;
}

export const ARCHETYPE_LABELS: Record<DaoArtArchetype, { name: string; color: string }> = {
  pure: { name: '同脉', color: '#e8bd7f' },
  cross: { name: '跨脉', color: '#82e3c3' },
  topology: { name: '拓扑', color: '#7de6ff' },
  resonance: { name: '共鸣', color: '#d8a6ff' },
};

const releaseLabel: Record<ReleaseId, string> = {
  dao_sword: '万剑',
  dao_burst: '灵爆',
};

const suitLabel: Record<DaoSuit, string> = {
  mountain: '山',
  river: '川',
  star: '星',
  moon: '月',
};

const suitColor: Record<DaoSuit, string> = {
  mountain: '#e8bd7f',
  river: '#82e3c3',
  star: '#bcb2ff',
  moon: '#b4deff',
};

const suitMark: Record<DaoSuit, string> = {
  mountain: '▲',
  river: '≋',
  star: '✦',
  moon: '☾',
};

function makePureArt(
  id: string,
  name: string,
  suit: DaoSuit,
  release: ReleaseId,
  extraText: string,
): DaoArtDef {
  return {
    id,
    name,
    archetype: 'pure',
    tag: `${suitLabel[suit]}·同脉`,
    glyph: suitMark[suit],
    color: suitColor[suit],
    rarity: 'common',
    suit,
    release,
    bonusPerUnit: [45, 68],
    describe: (lv) => {
      const pct = lv === 2 ? 68 : 45;
      return `${suitLabel[suit]}纹${releaseLabel[release]}出招时，沿动态路径前置每连续 1 眼${suitLabel[suit]}纹（跃迁可接续），伤害 +${pct}%${extraText}`;
    },
  };
}

export const DAO_ART_CATALOG: readonly DaoArtDef[] = [
  // 1. 同脉纯色流（8 门，兼容原版 ID）
  makePureArt('mountain-dao_sword', '藏锋剑诀', 'mountain', 'dao_sword', '；连结 ≥4 眼额外 +20 基础气'),
  makePureArt('mountain-dao_burst', '叩山雷法', 'mountain', 'dao_burst', '；连结 ≥4 眼倍率 +0.6'),
  makePureArt('river-dao_sword', '引川剑法', 'river', 'dao_sword', '；连结 ≥4 眼额外 +25 基础气'),
  makePureArt('river-dao_burst', '惊涛诀', 'river', 'dao_burst', '；连结 ≥4 眼倍率 +0.7'),
  makePureArt('star-dao_sword', '点星掠剑', 'star', 'dao_sword', '；连结 ≥4 眼额外 +20 基础气'),
  makePureArt('star-dao_burst', '坠星雷', 'star', 'dao_burst', '；连结 ≥4 眼倍率 +0.6'),
  makePureArt('moon-dao_sword', '映月剑诀', 'moon', 'dao_sword', '；连结 ≥4 眼额外 +20 基础气'),
  makePureArt('moon-dao_burst', '落月诀', 'moon', 'dao_burst', '；连结 ≥4 眼倍率 +0.6'),

  // 2. 跨脉交错流（4 门：奖励穿越不同道运花色）
  {
    id: 'cross-four_elements',
    name: '四象交错诀',
    archetype: 'cross',
    tag: '跨脉·四象',
    glyph: '❖',
    color: '#7ef2d4',
    rarity: 'rare',
    bonusPerUnit: [35, 52],
    describe: (lv) =>
      `任意出招前每连续跨越 1 次不同花色，伤害 +${lv === 2 ? 52 : 35}%；若已集齐山川星月四象，额外 +${lv === 2 ? 90 : 65}%`,
  },
  {
    id: 'cross-mountain_river',
    name: '山水相济剑',
    archetype: 'cross',
    tag: '跨脉·山水',
    glyph: '⛰',
    color: '#9ee8b5',
    rarity: 'common',
    bonusPerUnit: [28, 42],
    describe: (lv) =>
      `路径中每发生 1 次「山↔川」交替，所有出招伤害 +${lv === 2 ? 42 : 28}%、基础气 +${lv === 2 ? 14 : 8}`,
  },
  {
    id: 'cross-star_moon',
    name: '星月同辉诀',
    archetype: 'cross',
    tag: '跨脉·星月',
    glyph: '✧',
    color: '#c8c0ff',
    rarity: 'common',
    bonusPerUnit: [30, 46],
    describe: (lv) =>
      `路径中每发生 1 次「星↔月」交替，所有出招伤害 +${lv === 2 ? 46 : 30}%、倍率 +${lv === 2 ? '0.45' : '0.30'}`,
  },
  {
    id: 'cross-rainbow_weave',
    name: '万象织脉经',
    archetype: 'cross',
    tag: '跨脉·抽牌',
    glyph: '◈',
    color: '#76f7c8',
    rarity: 'rare',
    bonusPerUnit: [16, 24],
    describe: (lv) =>
      `路径中每次跨花色切换均使出招伤害 +${lv === 2 ? 24 : 16}%；切换 ≥4 次时下回合额外抽 1 张道法`,
  },

  // 3. 拓扑枢纽流（3 门：奖励跃迁、分光、回溯改变路径）
  {
    id: 'topo-leap_thunder',
    name: '凌虚跃迁诀',
    archetype: 'topology',
    tag: '拓扑·跃迁',
    glyph: '⚡',
    color: '#7de6ff',
    rarity: 'rare',
    bonusPerUnit: [42, 62],
    describe: (lv) =>
      `本周天每触发 1 次「跃迁桥」跨眼/跨环连线，后续出招伤害 +${lv === 2 ? 62 : 42}%，并额外 +${lv === 2 ? 25 : 15} 基础气`,
  },
  {
    id: 'topo-split_lotus',
    name: '分光剑莲阵',
    archetype: 'topology',
    tag: '拓扑·分光',
    glyph: '✿',
    color: '#9bffb8',
    rarity: 'rare',
    bonusPerUnit: [36, 54],
    describe: (lv) =>
      `本周天每触发 1 道「分光叉」支脉，主脉与全部余光出招伤害均 +${lv === 2 ? 54 : 36}%`,
  },
  {
    id: 'topo-echo_spiral',
    name: '回溯重溟诀',
    archetype: 'topology',
    tag: '拓扑·回溯',
    glyph: '↺',
    color: '#d8a6ff',
    rarity: 'common',
    bonusPerUnit: [45, 68],
    describe: (lv) =>
      `经过「回溯眼」后，后续出招伤害 +${lv === 2 ? 68 : 45}%（可叠加）并额外 +${lv === 2 ? 32 : 20} 基础气`,
  },

  // 4. 共鸣与统御流（3 门：奖励共鸣网络与双修构筑）
  {
    id: 'res-heaven_bell',
    name: '周天共鸣钟',
    archetype: 'resonance',
    tag: '共鸣·邻域',
    glyph: '🔔',
    color: '#ffd37a',
    rarity: 'rare',
    bonusPerUnit: [28, 42],
    describe: (lv) =>
      `每激活 1 条「共鸣枢」同纹邻接连线，后续出招伤害 +${lv === 2 ? 42 : 28}%；邻接 ≥3 条时倍率 +${lv === 2 ? '1.1' : '0.7'}`,
  },
  {
    id: 'res-star_river_bridge',
    name: '天河贯星诀',
    archetype: 'resonance',
    tag: '统御·连携',
    glyph: '☍',
    color: '#8ceaff',
    rarity: 'mythic',
    bonusPerUnit: [75, 115],
    describe: (lv) =>
      `同一周天同时包含「跃迁/分光」与「跨花色切换 ≥3」时，全阵出招伤害 +${lv === 2 ? 115 : 75}%`,
  },
  {
    id: 'res-supreme_cycle',
    name: '混元周天经',
    archetype: 'resonance',
    tag: '统御·双修',
    glyph: '☯',
    color: '#ffe49e',
    rarity: 'mythic',
    bonusPerUnit: [65, 100],
    describe: (lv) =>
      `同一路径同时存在「同脉 ≥2」与「跨脉切换 ≥2」时，全阵出招伤害 +${lv === 2 ? 100 : 65}%、基础气 +${lv === 2 ? 45 : 28}`,
  },
];

const catalogMap = new Map(DAO_ART_CATALOG.map(a => [a.id, a]));

export function getDaoArtDef(id: string): DaoArtDef {
  return catalogMap.get(id) ?? DAO_ART_CATALOG[0];
}

let cardUidSeq = 1;
export function createDaoArtCard(artId: string, level: 1 | 2 = 1): DaoArtCard {
  cardUidSeq += 1;
  return { uid: `card_${cardUidSeq}_${artId}`, artId, level };
}

function shuffleArr<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 评估一组激活道法（支持卡组实例 DaoArtCard 或纯 ID）在当前 108 节点动态网络中的全部协同匹配。
 */
export function evaluateDaoDeckSynergies(
  board: readonly RingTrack[],
  activeCards: readonly (DaoArtCard | string)[],
  realm = 0,
  precomputedTrace?: DaoNetworkTrace,
): { trace: DaoNetworkTrace; matches: SynergyMatch[]; totalExtraDraw: number; totalBranchBoost: number } {
  const trace = precomputedTrace ?? traceDaoNetwork(board);
  if (!activeCards.length || !trace.nodes.length) {
    return { trace, matches: [], totalExtraDraw: 0, totalBranchBoost: 0 };
  }

  const normalized: { uid?: string; art: DaoArtDef; level: 1 | 2 }[] = activeCards.map(entry =>
    typeof entry === 'string'
      ? { art: getDaoArtDef(entry), level: 1 }
      : { uid: entry.uid, art: getDaoArtDef(entry.artId), level: entry.level },
  );

  const matches: SynergyMatch[] = [];
  let totalExtraDraw = 0;
  let totalBranchBoost = 0;
  let inspiredUsed = false;

  const releaseNodes = trace.nodes.filter(n => n.role === 'release');

  for (const node of releaseNodes) {
    const end = { ring: node.ring, slot: node.slot, rune: node.rune };
    for (const item of normalized) {
      const { art, level, uid } = item;
      const unit = art.bonusPerUnit[level - 1];
      let bonus = 0;
      let route: SlotRef[] = [{ ring: node.ring, slot: node.slot }];
      let reason = '';
      let extraBaseQi = 0;
      let extraMult = 0;
      let extraDraw = 0;
      let branchBoost = 0;

      if (art.archetype === 'pure') {
        if (node.rune.suit === art.suit && node.rune.configId === art.release && node.sameSuitStreak >= 2) {
          bonus = unit * (node.sameSuitStreak - 1);
          route = node.sameSuitRoute;
          reason = `${art.tag} ×${node.sameSuitStreak}眼`;
          if (node.sameSuitStreak >= 4) {
            if (art.release === 'dao_sword') extraBaseQi = art.suit === 'river' ? 25 : 20;
            else extraMult = art.suit === 'river' ? 0.7 : 0.6;
          }
        }
      } else if (art.id === 'cross-four_elements') {
        if (node.crossSuitStreak >= 2) {
          const effSteps = Math.min(4, node.crossSuitStreak - 1);
          bonus = unit * effSteps;
          route = node.crossSuitRoute;
          reason = `跨脉 ${node.crossSuitStreak} 色`;
          if (node.distinctSuitsSeen >= 4) {
            bonus += level === 2 ? 75 : 50;
            reason += '·四象齐聚';
          }
        }
      } else if (art.id === 'cross-mountain_river') {
        const pairs = node.pairTransitionsSoFar.mountainRiver;
        if (pairs >= 1) {
          const effPairs = Math.min(5, pairs);
          bonus = unit * effPairs;
          extraBaseQi = (level === 2 ? 14 : 8) * effPairs;
          route = trace.nodes
            .filter(n => n.index <= node.index && (n.rune.suit === 'mountain' || n.rune.suit === 'river'))
            .map(n => ({ ring: n.ring, slot: n.slot }));
          if (!route.some(r => networkIndex(r) === node.index)) route.push({ ring: node.ring, slot: node.slot });
          reason = `山水交替 ×${pairs}`;
        }
      } else if (art.id === 'cross-star_moon') {
        const pairs = node.pairTransitionsSoFar.starMoon;
        if (pairs >= 1) {
          const effPairs = Math.min(5, pairs);
          bonus = unit * effPairs;
          extraMult = Number(((level === 2 ? 0.4 : 0.25) * effPairs).toFixed(2));
          route = trace.nodes
            .filter(n => n.index <= node.index && (n.rune.suit === 'star' || n.rune.suit === 'moon'))
            .map(n => ({ ring: n.ring, slot: n.slot }));
          if (!route.some(r => networkIndex(r) === node.index)) route.push({ ring: node.ring, slot: node.slot });
          reason = `星月交替 ×${pairs}`;
        }
      } else if (art.id === 'cross-rainbow_weave') {
        if (node.suitSwitchesSoFar >= 2) {
          const effSwitches = Math.min(8, node.suitSwitchesSoFar);
          bonus = unit * effSwitches;
          route = node.crossSuitRoute.length >= 2 ? node.crossSuitRoute : [{ ring: node.ring, slot: node.slot }];
          reason = `织脉切换 ×${node.suitSwitchesSoFar}`;
          if (node.suitSwitchesSoFar >= 4) extraDraw = 1;
        }
      } else if (art.id === 'topo-leap_thunder') {
        if (node.leapsSoFar >= 1) {
          const effLeaps = Math.min(4, node.leapsSoFar);
          bonus = unit * effLeaps;
          extraBaseQi = (level === 2 ? 22 : 14) * effLeaps;
          route = trace.nodes
            .filter(n => n.index <= node.index && n.role === 'leap')
            .map(n => ({ ring: n.ring, slot: n.slot }));
          route.push({ ring: node.ring, slot: node.slot });
          reason = `跃迁架桥 ×${node.leapsSoFar}`;
        }
      } else if (art.id === 'topo-split_lotus') {
        if (node.branchesSoFar >= 1) {
          const effBranches = Math.min(4, node.branchesSoFar);
          bonus = unit * effBranches;
          branchBoost = bonus;
          route = trace.nodes
            .filter(n => n.index <= node.index && n.role === 'branch')
            .map(n => ({ ring: n.ring, slot: n.slot }));
          route.push({ ring: node.ring, slot: node.slot });
          reason = `分光支脉 ×${node.branchesSoFar}`;
        }
      } else if (art.id === 'topo-echo_spiral') {
        if (node.echoesSoFar >= 1) {
          const effEchoes = Math.min(3, node.echoesSoFar);
          bonus = unit * effEchoes;
          extraBaseQi = (level === 2 ? 28 : 18) * effEchoes;
          route = trace.nodes
            .filter(n => n.index <= node.index && n.role === 'echo')
            .map(n => ({ ring: n.ring, slot: n.slot }));
          route.push({ ring: node.ring, slot: node.slot });
          reason = `回溯重鸣 ×${node.echoesSoFar}`;
        }
      } else if (art.id === 'res-heaven_bell') {
        if (node.resonancesSoFar >= 1) {
          const links = Math.max(1, Math.min(6, node.resonanceLinksSoFar));
          bonus = unit * links;
          if (node.resonanceLinksSoFar >= 3) extraMult = level === 2 ? 1.0 : 0.65;
          route = trace.nodes
            .filter(n => n.index <= node.index && n.role === 'resonance')
            .map(n => ({ ring: n.ring, slot: n.slot }));
          route.push({ ring: node.ring, slot: node.slot });
          reason = `共鸣连线 ×${links}`;
        }
      } else if (art.id === 'res-star_river_bridge') {
        if (node.leapsSoFar + node.branchesSoFar >= 1 && node.suitSwitchesSoFar >= 3) {
          bonus = unit;
          route = trace.nodes
            .filter(n => n.index <= node.index && (n.role === 'leap' || n.role === 'branch'))
            .map(n => ({ ring: n.ring, slot: n.slot }));
          route.push({ ring: node.ring, slot: node.slot });
          reason = `拓扑+跨脉×${node.suitSwitchesSoFar}`;
        }
      } else if (art.id === 'res-supreme_cycle') {
        if (trace.summary.maxSameSuitStreak >= 2 && node.suitSwitchesSoFar >= 2) {
          bonus = unit;
          extraBaseQi = level === 2 ? 45 : 28;
          route = node.sameSuitRoute.length >= 2 ? node.sameSuitRoute : node.crossSuitRoute;
          reason = '同脉+跨脉双修';
        }
      }

      if (bonus > 0) {
        const inspired = realm === 4 && !inspiredUsed;
        if (inspired) {
          inspiredUsed = true;
          bonus = Math.round(bonus * 1.55);
        }
        if (extraDraw > 0) totalExtraDraw = Math.max(totalExtraDraw, extraDraw);
        if (branchBoost > 0) totalBranchBoost = Math.max(totalBranchBoost, branchBoost);
        matches.push({
          art,
          cardUid: uid,
          level,
          route,
          end,
          bonus,
          inspired,
          reason,
          extraBaseQi: extraBaseQi || undefined,
          extraMult: extraMult || undefined,
          extraDraw: extraDraw || undefined,
          branchBoost: branchBoost || undefined,
        });
      }
    }
  }

  return { trace, matches, totalExtraDraw, totalBranchBoost };
}

/**
 * 构建开局 6 张定制道法卡组：确保至少包含 1 张与第 1 环契合的同脉道法 + 跨脉/拓扑/共鸣流派种子。
 */
export function createStarterDeck(board: readonly RingTrack[], rng: () => number): DaoDeckState {
  const trace = traceDaoNetwork(board);
  const pureArts = DAO_ART_CATALOG.filter(a => a.archetype === 'pure');
  const matchingPure = pureArts.filter(a => evaluateDaoDeckSynergies(board, [a.id], 0, trace).matches.length > 0);
  const firstPure = matchingPure[0] ?? pureArts[Math.floor(rng() * pureArts.length)];

  const crossPool = shuffleArr(
    DAO_ART_CATALOG.filter(a => a.archetype === 'cross' && a.rarity !== 'mythic'),
    rng,
  );
  const topoPool = shuffleArr(
    DAO_ART_CATALOG.filter(a => a.archetype === 'topology'),
    rng,
  );
  const otherPure = shuffleArr(
    pureArts.filter(a => a.id !== firstPure.id),
    rng,
  );

  const starterIds = [
    firstPure.id,
    crossPool[0].id,
    crossPool[1].id,
    topoPool[0].id,
    'res-heaven_bell',
    otherPure[0].id,
  ];
  const deck = starterIds.map(id => createDaoArtCard(id, 1));
  return {
    deck,
    drawPile: [],
    hand: [],
    discardPile: [],
    active: [],
    mulligansLeft: 1,
    extraDrawNextTurn: 0,
  };
}

export function getCardByUid(deckState: DaoDeckState, uid: string): DaoArtCard | undefined {
  return deckState.deck.find(c => c.uid === uid);
}

/** 自动从手牌中挑选当前棋盘协同增益最高的若干张作为默认运用（玩家可随时手动点击切换） */
export function autoSelectBestActive(
  deckState: DaoDeckState,
  limit: number,
  board: readonly RingTrack[],
  realm: number,
): string[] {
  const trace = traceDaoNetwork(board);
  const scored = deckState.hand.map(uid => {
    const card = getCardByUid(deckState, uid);
    if (!card) return { uid, score: -1 };
    const { matches } = evaluateDaoDeckSynergies(board, [card], realm, trace);
    const score = matches.reduce((sum, m) => sum + m.bonus, 0);
    return { uid, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.min(limit, scored.length)).map(s => s.uid);
}

function drawFromPiles(deckState: DaoDeckState, count: number, rng: () => number): void {
  for (let i = 0; i < count; i++) {
    if (deckState.drawPile.length === 0) {
      if (deckState.discardPile.length === 0) break;
      deckState.drawPile = shuffleArr(deckState.discardPile, rng);
      deckState.discardPile = [];
    }
    const nextUid = deckState.drawPile.shift();
    if (nextUid) deckState.hand.push(nextUid);
  }
}

/** 新关卡开始：重洗全卡组并抽取起手手牌，重置调息换牌次数 */
export function startStageDeck(
  deckState: DaoDeckState,
  handSize: number,
  limit: number,
  board: readonly RingTrack[],
  realm: number,
  rng: () => number,
): void {
  deckState.drawPile = shuffleArr(deckState.deck.map(c => c.uid), rng);
  deckState.hand = [];
  deckState.discardPile = [];
  deckState.active = [];
  deckState.mulligansLeft = 1;
  deckState.extraDrawNextTurn = 0;
  drawFromPiles(deckState, handSize, rng);
  deckState.active = autoSelectBestActive(deckState, limit, board, realm);
}

/** 回合结束后：当前手牌进入弃牌堆，抽取下一回合手牌（含跨脉额外抽牌） */
export function cycleTurnHand(
  deckState: DaoDeckState,
  baseHandSize: number,
  limit: number,
  board: readonly RingTrack[],
  realm: number,
  rng: () => number,
): void {
  deckState.discardPile.push(...deckState.hand);
  deckState.hand = [];
  deckState.active = [];
  const count = Math.min(deckState.deck.length, baseHandSize + deckState.extraDrawNextTurn);
  deckState.extraDrawNextTurn = 0;
  drawFromPiles(deckState, count, rng);
  deckState.active = autoSelectBestActive(deckState, limit, board, realm);
}

/** 调息换牌：弃置当前手牌并重抽同等数量 */
export function mulliganDeckHand(
  deckState: DaoDeckState,
  baseHandSize: number,
  limit: number,
  board: readonly RingTrack[],
  realm: number,
  rng: () => number,
): boolean {
  if (deckState.mulligansLeft <= 0 || deckState.deck.length <= deckState.hand.length) return false;
  deckState.mulligansLeft -= 1;
  deckState.discardPile.push(...deckState.hand);
  deckState.hand = [];
  deckState.active = [];
  drawFromPiles(deckState, baseHandSize, rng);
  deckState.active = autoSelectBestActive(deckState, limit, board, realm);
  return true;
}

export function toggleDeckActiveCard(deckState: DaoDeckState, uid: string, limit: number): boolean {
  if (!deckState.hand.includes(uid)) return false;
  if (deckState.active.includes(uid)) {
    deckState.active = deckState.active.filter(id => id !== uid);
    return true;
  }
  if (deckState.active.length >= limit) return false;
  deckState.active.push(uid);
  return true;
}

export function addCardToDeck(deckState: DaoDeckState, artId: string, level: 1 | 2 = 1): DaoArtCard {
  const card = createDaoArtCard(artId, level);
  deckState.deck.push(card);
  return card;
}

export function upgradeCardInDeck(deckState: DaoDeckState, uid: string): DaoArtCard | null {
  const card = getCardByUid(deckState, uid);
  if (!card || card.level >= 2) return null;
  card.level = 2;
  return card;
}

export function removeCardFromDeck(deckState: DaoDeckState, uid: string): boolean {
  if (deckState.deck.length <= 3) return false;
  const idx = deckState.deck.findIndex(c => c.uid === uid);
  if (idx < 0) return false;
  deckState.deck.splice(idx, 1);
  deckState.drawPile = deckState.drawPile.filter(id => id !== uid);
  deckState.hand = deckState.hand.filter(id => id !== uid);
  deckState.discardPile = deckState.discardPile.filter(id => id !== uid);
  deckState.active = deckState.active.filter(id => id !== uid);
  return true;
}

/** 坊市商品抽取：优先混搭 1 张同脉 + 1 张跨脉 + 1 张拓扑/共鸣，确保策略多样性 */
export function rollMarketOffers(
  board: readonly RingTrack[],
  ownedArtIds: readonly string[],
  rng: () => number,
  offerSize = 3,
): string[] {
  const trace = traceDaoNetwork(board);
  const ownedSet = new Set(ownedArtIds);
  const pool = shuffleArr(DAO_ART_CATALOG, rng);

  const pickBest = (predicate: (a: DaoArtDef) => boolean, picked: Set<string>): string | null => {
    const candidates = pool.filter(a => predicate(a) && !picked.has(a.id));
    if (!candidates.length) return null;
    // 优先未拥有且在新阵盘可触发的道法
    const freshTrigger = candidates.find(
      a => !ownedSet.has(a.id) && evaluateDaoDeckSynergies(board, [a.id], 0, trace).matches.length > 0,
    );
    if (freshTrigger) return freshTrigger.id;
    const fresh = candidates.find(a => !ownedSet.has(a.id));
    return (fresh ?? candidates[0]).id;
  };

  const picked = new Set<string>();
  const p1 = pickBest(a => a.archetype === 'pure', picked);
  if (p1) picked.add(p1);
  const p2 = pickBest(a => a.archetype === 'cross', picked);
  if (p2) picked.add(p2);
  const p3 = pickBest(a => a.archetype === 'topology' || a.archetype === 'resonance', picked);
  if (p3) picked.add(p3);

  for (const a of pool) {
    if (picked.size >= offerSize) break;
    if (!picked.has(a.id)) picked.add(a.id);
  }
  return [...picked].slice(0, offerSize);
}

export function marketCardPrice(stage: number, rarity: DaoArtRarity, baseShopPrice: number): number {
  const rarityMult = rarity === 'mythic' ? 1.45 : rarity === 'rare' ? 1.15 : 1.0;
  return Math.round(Math.max(18, baseShopPrice * rarityMult * (1 + stage * 0.02)));
}

export function marketRerollPrice(baseShopPrice: number, rerollsUsed: number): number {
  return Math.round(Math.max(8, baseShopPrice * (0.28 + rerollsUsed * 0.16)));
}

export function marketUpgradePrice(baseShopPrice: number): number {
  return Math.round(Math.max(22, baseShopPrice * 1.1));
}

export function marketRemovePrice(baseShopPrice: number): number {
  return Math.round(Math.max(14, baseShopPrice * 0.65));
}
