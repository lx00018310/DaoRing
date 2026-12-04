// ============================================================
// DaoRing · 48 张特色道法大卡池（30 基础攻守 + 18 顶尖流派发动机）
// 起手 12 张薄牌库 · 手牌 4 张 · 先手/后手确定性出 2 张 · 下回合补抽 2 张
// ============================================================
import type { DaoSuit } from '../types';
import type { DaoNetworkTrace } from './daoNetwork';

export const SUITS = {
  mountain: { name: '山', mark: '▲', color: '#ff9f1c', generates: 'star', counters: 'moon' },
  river: { name: '川', mark: '≋', color: '#00e676', generates: 'thunder', counters: 'flame' },
  star: { name: '星', mark: '✦', color: '#d946ef', generates: 'moon', counters: 'river' },
  moon: { name: '月', mark: '☾', color: '#00b4ff', generates: 'river', counters: 'thunder' },
  thunder: { name: '雷', mark: 'ϟ', color: '#ffe600', generates: 'flame', counters: 'mountain' },
  flame: { name: '焰', mark: '◆', color: '#ff2e4c', generates: 'mountain', counters: 'star' },
} as const satisfies Record<DaoSuit, { name: string; mark: string; color: string; generates: DaoSuit; counters: DaoSuit }>;

export const DAO_SUITS = Object.keys(SUITS) as DaoSuit[];

export type DaoArtRole = 'attack' | 'defense';
export type DaoArtTier = 'common' | 'apex';
export type DaoArtForm =
  | 'steady'
  | 'linked'
  | 'counter'
  | 'guard_reflect'
  | 'guard_channel'
  | 'apex_split_storm'
  | 'apex_mirror_shield'
  | 'apex_branch_surge'
  | 'apex_echo_ward'
  | 'apex_rewind_blade'
  | 'apex_rewind_shield'
  | 'apex_dragon_burst'
  | 'apex_taiji_guard'
  | 'apex_twin_blade'
  | 'apex_invert_matchup'
  | 'apex_six_unity'
  | 'apex_pure_vein'
  | 'apex_borrow_force'
  | 'apex_blood_burn'
  | 'apex_tribulation'
  | 'apex_phoenix_flare'
  | 'apex_abyss_guard'
  | 'apex_primordial_guard';

export interface DaoArt {
  id: string;
  name: string;
  suit: DaoSuit;
  role: DaoArtRole;
  tier: DaoArtTier;
  form: DaoArtForm;
  kind: 'sword' | 'burst';
  tag: string;
  desc: string;
}

const commonNames: Record<DaoSuit, readonly [string, string, string, string, string]> = {
  mountain: ['藏锋剑诀', '叠嶂镇岳印', '裂岩破阵式', '玄岩反震盾', '岳脉渡气阵'],
  river: ['引川剑法', '惊涛诀', '断浪式', '寒江镜水盾', '百川纳气诀'],
  star: ['点星掠剑', '坠星诀', '穿星指', '星穹反光阵', '引星渡灵盾'],
  moon: ['映月剑诀', '落月诀', '蚀月破光式', '寒月映雪盾', '月华蓄势阵'],
  thunder: ['引雷剑诀', '九霄连雷', '霹雳破法式', '紫电反噬甲', '雷池聚灵盾'],
  flame: ['流焰剑诀', '燎原诀', '离火破法式', '焚炎护心盾', '火脉渡气印'],
};

const COMMON_DAO_ARTS: readonly DaoArt[] = DAO_SUITS.flatMap(suit => {
  const [steady, linked, counter, reflect, channel] = commonNames[suit];
  return [
    {
      id: `${suit}_steady`, name: steady, suit, role: 'attack', tier: 'common', form: 'steady', kind: 'sword',
      tag: '稳势攻', desc: '威力 +15%，稳定输出吃满本脉蓄势',
    },
    {
      id: `${suit}_linked`, name: linked, suit, role: 'attack', tier: 'common', form: 'linked', kind: 'burst',
      tag: '连脉攻', desc: '同纹连脉每多 1 眼 +20%（上限 +60%）',
    },
    {
      id: `${suit}_counter`, name: counter, suit, role: 'attack', tier: 'common', form: 'counter', kind: 'sword',
      tag: '破法攻', desc: '基础 -10%，克制对手时爆发 +60%',
    },
    {
      id: `${suit}_guard_reflect`, name: reflect, suit, role: 'defense', tier: 'common', form: 'guard_reflect', kind: 'burst',
      tag: '反震守', desc: '108眼蓄势化盾；未击穿溢出盾反震敌方，每经回溯 +20% 反震',
    },
    {
      id: `${suit}_guard_channel`, name: channel, suit, role: 'defense', tier: 'common', form: 'guard_channel', kind: 'burst',
      tag: '渡气守', desc: '108眼蓄势化盾；将本手锋芒与分支渡给后手位，克制敌攻额外吸取 30%',
    },
  ] satisfies DaoArt[];
});

const APEX_DAO_ARTS: readonly DaoArt[] = [
  // 一、千波裂变流（分光 / 共鸣发动机）
  {
    id: 'apex_split_storm', name: '万剑归宗诀', suit: 'mountain', role: 'attack', tier: 'apex', form: 'apex_split_storm', kind: 'sword',
    tag: '顶尖·裂变攻', desc: '每分裂 1 道分支，主路额外再裂 1 道，且分支结算系数 +0.15',
  },
  {
    id: 'apex_mirror_shield', name: '九宫镜花阵', suit: 'river', role: 'defense', tier: 'apex', form: 'apex_mirror_shield', kind: 'burst',
    tag: '顶尖·镜盾守', desc: '蓄势化盾，且每道分支光波额外提供 12% 减伤并反震 30% 溢出护盾',
  },
  {
    id: 'apex_branch_surge', name: '群星共鸣印', suit: 'star', role: 'attack', tier: 'apex', form: 'apex_branch_surge', kind: 'burst',
    tag: '顶尖·共鸣攻', desc: '本手所有分光/共鸣分支结算系数从 ×0.20 飙升至 ×0.48',
  },
  {
    id: 'apex_echo_ward', name: '残影续波盾', suit: 'moon', role: 'defense', tier: 'apex', form: 'apex_echo_ward', kind: 'burst',
    tag: '顶尖·续波守', desc: '蓄势化盾，每触发 1 道分支向后手位渡入 +22% 威力加成',
  },

  // 二、逆流折返流（回溯发动机）
  {
    id: 'apex_rewind_blade', name: '太虚溯光斩', suit: 'flame', role: 'attack', tier: 'apex', form: 'apex_rewind_blade', kind: 'sword',
    tag: '顶尖·回溯攻', desc: '解除回溯单次限制（每路触发 2 次），每次回溯威力额外 +35%',
  },
  {
    id: 'apex_rewind_shield', name: '轮回不灭印', suit: 'mountain', role: 'defense', tier: 'apex', form: 'apex_rewind_shield', kind: 'burst',
    tag: '顶尖·轮回守', desc: '蓄势化盾；若护盾被击穿，触发强制回溯将损失护盾的 65% 反伤魔修',
  },

  // 三、先守后杀 / 双槽位核爆流
  {
    id: 'apex_dragon_burst', name: '蓄龙破天式', suit: 'thunder', role: 'attack', tier: 'apex', form: 'apex_dragon_burst', kind: 'burst',
    tag: '顶尖·后手核爆', desc: '放于后手位时吞吃先手位渡气与溢出盾 ×2.2 核爆（先手放则基础 ×0.75）',
  },
  {
    id: 'apex_taiji_guard', name: '太极化劲盾', suit: 'river', role: 'defense', tier: 'apex', form: 'apex_taiji_guard', kind: 'burst',
    tag: '顶尖·化劲守', desc: '蓄势化盾，将本手成功抵挡的魔修伤害 100% 转化为后手位额外威力',
  },
  {
    id: 'apex_twin_blade', name: '双星连珠剑', suit: 'star', role: 'attack', tier: 'apex', form: 'apex_twin_blade', kind: 'sword',
    tag: '顶尖·双攻连携', desc: '若先手位也是攻击道法，后手额外继承先手 45% 威力齐发',
  },

  // 四、六象逆克 / 灵根专属流
  {
    id: 'apex_invert_matchup', name: '颠倒阴阳剑', suit: 'moon', role: 'attack', tier: 'apex', form: 'apex_invert_matchup', kind: 'sword',
    tag: '顶尖·逆克攻', desc: '反转生克：被克变为强力克制 +80%，助敌变为反吸敌方 30% 攻击',
  },
  {
    id: 'apex_six_unity', name: '六合诛仙阵', suit: 'mountain', role: 'attack', tier: 'apex', form: 'apex_six_unity', kind: 'burst',
    tag: '顶尖·杂灵根核', desc: '取 108 眼六象蓄势中最低一项 ×7 爆发（四灵根/均衡阵盘神技）',
  },
  {
    id: 'apex_pure_vein', name: '单脉归一斩', suit: 'thunder', role: 'attack', tier: 'apex', form: 'apex_pure_vein', kind: 'sword',
    tag: '顶尖·天灵根核', desc: '清零本手 -0.5 相克聚灵扣减，同纹聚灵额外 +25%',
  },
  {
    id: 'apex_borrow_force', name: '借力打力阵', suit: 'moon', role: 'defense', tier: 'apex', form: 'apex_borrow_force', kind: 'burst',
    tag: '顶尖·借力守', desc: '克制敌攻时直接反弹 55% 敌攻，并赐予后手位 +25% 威力',
  },

  // 五、燃命孤注 / 极境破盾流
  {
    id: 'apex_blood_burn', name: '焚血燃道诀', suit: 'flame', role: 'attack', tier: 'apex', form: 'apex_blood_burn', kind: 'burst',
    tag: '顶尖·燃血破盾', desc: '自燃 12% 当前修为，本手 108 眼聚灵底值翻倍且无视敌方护盾',
  },
  {
    id: 'apex_tribulation', name: '破劫天雷剑', suit: 'thunder', role: 'attack', tier: 'apex', form: 'apex_tribulation', kind: 'sword',
    tag: '顶尖·破盾天雷', desc: '无视敌方护盾直伤本体，克制时额外 +70%',
  },
  {
    id: 'apex_phoenix_flare', name: '离火焚天印', suit: 'flame', role: 'attack', tier: 'apex', form: 'apex_phoenix_flare', kind: 'burst',
    tag: '顶尖·焚天连脉', desc: '本手威力 +35%，且每经过 1 个逆变眼或连脉眼额外 +25%',
  },
  {
    id: 'apex_abyss_guard', name: '沧溟镇海盾', suit: 'river', role: 'defense', tier: 'apex', form: 'apex_abyss_guard', kind: 'burst',
    tag: '顶尖·镇海双修', desc: '川脉化盾倍率 ×1.35，溢出护盾 50% 反震敌方且 50% 渡给后手',
  },
  {
    id: 'apex_primordial_guard', name: '混元无极盾', suit: 'star', role: 'defense', tier: 'apex', form: 'apex_primordial_guard', kind: 'burst',
    tag: '顶尖·无极全象', desc: '免疫被克减益，108 眼六象聚灵无扣减全额化盾并渡气后手',
  },
];

/** 48 张完整特色道法大卡池（30 基础 + 18 顶尖） */
export const DAO_ARTS: readonly DaoArt[] = [...COMMON_DAO_ARTS, ...APEX_DAO_ARTS];
export const COMMON_ARTS_POOL = COMMON_DAO_ARTS;
export const APEX_ARTS_POOL = APEX_DAO_ARTS;

export const ART_FORM_LABELS: Record<DaoArtForm, string> = Object.fromEntries(
  DAO_ARTS.map(a => [a.form, `${a.tag} · ${a.desc}`]),
) as Record<DaoArtForm, string>;

export function shuffle<T>(values: readonly T[], rng: () => number): T[] {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface DaoDeckState {
  /** 玩家构筑的完整牌库（起手 12 张薄牌库，可过关增删） */
  deck: DaoArt[];
  drawPile: DaoArt[];
  hand: DaoArt[];
  discardPile: DaoArt[];
}

/**
 * 从 48 张大卡池采样构建 12 张起手薄牌库：
 * 6 属性各取 1 攻 + 1 守，确保攻守均衡且贴合开局灵根。
 */
export function createDaoDeck(rng: () => number, preferredSuits: readonly DaoSuit[] = []): DaoDeckState {
  const starter: DaoArt[] = [];
  for (const suit of DAO_SUITS) {
    const atkPool = COMMON_DAO_ARTS.filter(a => a.suit === suit && a.role === 'attack');
    const defPool = COMMON_DAO_ARTS.filter(a => a.suit === suit && a.role === 'defense');
    starter.push(atkPool[Math.floor(rng() * atkPool.length)]);
    starter.push(defPool[Math.floor(rng() * defPool.length)]);
  }
  // 若开局测出突出灵根，将其中 1 张随机非主属性普通攻替换为 1 张主属性顶尖道法作为初始构筑种子
  if (preferredSuits.length > 0) {
    const mainSuit = preferredSuits[0];
    const apexCandidates = APEX_DAO_ARTS.filter(a => a.suit === mainSuit);
    if (apexCandidates.length > 0) {
      const seedApex = apexCandidates[Math.floor(rng() * apexCandidates.length)];
      const replaceIdx = starter.findIndex(a => a.suit === mainSuit && a.role === seedApex.role);
      if (replaceIdx >= 0) starter[replaceIdx] = seedApex;
    }
  }
  return { deck: starter, drawPile: shuffle(starter, rng), hand: [], discardPile: [] };
}

/** 抽满手牌至 size 张（用于每关开局抽 4 张） */
export function drawDaoHand(deck: DaoDeckState, size: number, rng: () => number): void {
  deck.discardPile.push(...deck.hand);
  deck.hand = [];
  refillDaoHand(deck, size, rng);
}

/** 保留未打出的手牌，补抽新牌至 targetSize（实现「手牌4张、打2张、下轮补2张」） */
export function refillDaoHand(deck: DaoDeckState, targetSize: number, rng: () => number): void {
  while (deck.hand.length < targetSize) {
    if (deck.drawPile.length === 0) {
      if (deck.discardPile.length === 0) break;
      deck.drawPile = shuffle(deck.discardPile, rng);
      deck.discardPile = [];
    }
    const next = deck.drawPile.shift();
    if (!next) break;
    deck.hand.push(next);
  }
}

/** 打出指定手牌进入弃牌堆，并立刻补抽同量新牌 */
export function consumeAndRefillHand(deck: DaoDeckState, played: readonly DaoArt[], targetSize: number, rng: () => number): void {
  const remaining = [...deck.hand];
  for (const card of played) {
    const idx = remaining.indexOf(card);
    if (idx >= 0) {
      remaining.splice(idx, 1);
      deck.discardPile.push(card);
    }
  }
  deck.hand = remaining;
  refillDaoHand(deck, targetSize, rng);
}

export function addArtToDeck(deck: DaoDeckState, art: DaoArt): void {
  deck.deck.push(art);
  deck.discardPile.push(art);
}

export function removeArtFromDeck(deck: DaoDeckState, art: DaoArt): boolean {
  if (deck.deck.length <= 6) return false;
  const idx = deck.deck.indexOf(art);
  if (idx < 0) return false;
  deck.deck.splice(idx, 1);
  for (const pile of [deck.drawPile, deck.hand, deck.discardPile]) {
    const pi = pile.indexOf(art);
    if (pi >= 0) { pile.splice(pi, 1); break; }
  }
  return true;
}

export function artPath(trace: DaoNetworkTrace, suit: DaoSuit) {
  return trace.sameSuitPaths[suit];
}

export function elementMatchup(art: DaoArt, opposingSuit: DaoSuit | null) {
  if (opposingSuit === null) return { label: '', bonus: 0, invertedAbsorb: false };
  // 颠倒阴阳剑：强行反转六象生克
  if (art.form === 'apex_invert_matchup') {
    if (SUITS[opposingSuit].counters === art.suit) return { label: '逆克', bonus: 80, invertedAbsorb: false };
    if (SUITS[art.suit].generates === opposingSuit) return { label: '逆吸', bonus: 30, invertedAbsorb: true };
    if (SUITS[art.suit].counters === opposingSuit) return { label: '克制', bonus: 30, invertedAbsorb: false };
    return { label: '', bonus: 0, invertedAbsorb: false };
  }
  if (SUITS[art.suit].counters === opposingSuit) {
    const bonus = art.form === 'counter' ? 60 : art.form === 'apex_tribulation' ? 70 : 30;
    return { label: '克制', bonus, invertedAbsorb: false };
  }
  if (SUITS[opposingSuit].counters === art.suit) {
    if (art.form === 'apex_primordial_guard') return { label: '无极免疫', bonus: 0, invertedAbsorb: false };
    return { label: '被克', bonus: -20, invertedAbsorb: false };
  }
  if (SUITS[opposingSuit].generates === art.suit) return { label: '受生', bonus: 15, invertedAbsorb: false };
  if (SUITS[art.suit].generates === opposingSuit) return { label: '助敌', bonus: 0, invertedAbsorb: false };
  return { label: '', bonus: 0, invertedAbsorb: false };
}

export function artBoardBonus(art: DaoArt, trace: DaoNetworkTrace): number {
  const extraEyes = Math.min(3, Math.max(0, artPath(trace, art.suit).length - 1));
  let formBonus = 0;
  switch (art.form) {
    case 'steady': formBonus = 15; break;
    case 'counter': formBonus = -10; break;
    case 'linked': formBonus = 15 * extraEyes; break;
    case 'apex_phoenix_flare': formBonus = 35 + extraEyes * 20; break;
    case 'apex_abyss_guard': formBonus = 35; break;
    case 'apex_pure_vein': formBonus = 25; break;
    case 'apex_rewind_blade': formBonus = Math.min(120, trace.rewindCount * 35); break;
    case 'apex_split_storm': formBonus = Math.min(100, Math.max(0, trace.paths.length - 1) * 14); break;
    default: formBonus = 0;
  }
  return 5 * extraEyes + formBonus;
}

export interface ArtPowerContext {
  slotIndex?: 0 | 1;
  carryBonusPct?: number;
  carryFlatPower?: number;
  prevSlotWasAttack?: boolean;
  prevSlotPower?: number;
}

export function daoArtPower(
  art: DaoArt,
  opposingSuit: DaoSuit | null,
  trace: DaoNetworkTrace,
  ctx?: ArtPowerContext,
): number {
  let baseCharge = trace.charge[art.suit];
  if (art.form === 'apex_six_unity') {
    const minSuit = Math.min(...DAO_SUITS.map(s => trace.charge[s]));
    baseCharge = Math.max(baseCharge, minSuit * 7);
  }
  if (art.form === 'apex_dragon_burst') {
    baseCharge = ctx?.slotIndex === 1 ? baseCharge * 0.65 : baseCharge * 0.75;
  }
  const bonus = artBoardBonus(art, trace) + elementMatchup(art, opposingSuit).bonus + (ctx?.carryBonusPct ?? 0);
  let power = Math.max(0, Math.round(baseCharge * (1 + bonus / 100)));

  if (ctx?.carryFlatPower) {
    const flatMult = art.form === 'apex_dragon_burst' && ctx.slotIndex === 1 ? 2.2 : 1.0;
    power += Math.round(ctx.carryFlatPower * flatMult);
  }
  if (art.form === 'apex_twin_blade' && ctx?.slotIndex === 1 && ctx.prevSlotWasAttack && ctx.prevSlotPower) {
    power += Math.round(ctx.prevSlotPower * 0.45);
  }
  return power;
}

/** 获取顶尖道法对应的 108 眼光波物理改写参数 */
export function getArtNetworkModifiers(art: DaoArt) {
  return {
    branchShareOverride:
      art.form === 'apex_branch_surge' ? 0.48
        : art.form === 'apex_split_storm' ? 0.35
          : undefined,
    extraSplitPerBranch: art.form === 'apex_split_storm',
    allowDoubleRewind: art.form === 'apex_rewind_blade',
    ignoreCounterPenalty: art.form === 'apex_pure_vein' || art.form === 'apex_primordial_guard',
    doubleGather: art.form === 'apex_blood_burn',
  };
}
