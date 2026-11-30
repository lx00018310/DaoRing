// ============================================================
// 仙侠浮空道法 · 道韵与道法配置数据
// 设计原则：
//   1. 道韵（Rhyme）是牌库里的修仙底蕴，每回合抽取多枚，自动凝练成身前道法；
//   2. 境界每突破一层（炼气→筑基→金丹→元婴→化神），解封新道法、抽牌数与连招上限；
//   3. 休整期支持同种同阶 5 合 1 升阶（威力暴涨 vs 牌库稀释/占比下降的真实抉择）。
// ============================================================

export type RhymeType = 'sword' | 'mist' | 'thunder' | 'split' | 'reverse' | 'edge';

export type ArtVisualKind = 'swords' | 'mist' | 'thunder' | 'split' | 'reverse' | 'edge' | 'formation' | 'domain';

export type ArtRole = 'OPEN' | 'AMPLIFY' | 'STRIKE' | 'FINISH';

export interface RhymeMeta {
  type: RhymeType;
  name: string;
  shortName: string;
  glyph: string;
  rgb: string;
  hex: string;
  artFile: string;
  flavor: string;
}

export const RHYME_ORDER: readonly RhymeType[] = ['sword', 'mist', 'thunder', 'split', 'reverse', 'edge'];

export const RHYME_META: Record<RhymeType, RhymeMeta> = {
  sword: {
    type: 'sword',
    name: '剑韵',
    shortName: '剑',
    glyph: '剑',
    rgb: '112,248,218',
    hex: '#76f8dc',
    artFile: 'assets/daos/dao_sword.png',
    flavor: '青锋凌空，擅长连斩与引雷',
  },
  mist: {
    type: 'mist',
    name: '云韵',
    shortName: '云',
    glyph: '云',
    rgb: '188,236,246',
    hex: '#bcecf6',
    artFile: 'assets/daos/dao_gather.png',
    flavor: '云雾起势，铺场聚气，滋养后招',
  },
  thunder: {
    type: 'thunder',
    name: '雷韵',
    shortName: '雷',
    glyph: '雷',
    rgb: '255,156,88',
    hex: '#ff9e5c',
    artFile: 'assets/daos/dao_burst.png',
    flavor: '天劫暴烈，吃满蓄势一击破障',
  },
  split: {
    type: 'split',
    name: '分韵',
    shortName: '分',
    glyph: '分',
    rgb: '104,234,255',
    hex: '#6eeaff',
    artFile: 'assets/daos/dao_chain.png',
    flavor: '一化万千，令后招分光重影',
  },
  reverse: {
    type: 'reverse',
    name: '逆韵',
    shortName: '逆',
    glyph: '逆',
    rgb: '198,154,255',
    hex: '#c89eff',
    artFile: 'assets/daos/dao_reverse.png',
    flavor: '岁月倒流，令前招气机回溯重演',
  },
  edge: {
    type: 'edge',
    name: '锋韵',
    shortName: '锋',
    glyph: '锋',
    rgb: '255,216,112',
    hex: '#ffd972',
    artFile: 'assets/daos/dao_crit.png',
    flavor: '破妄极境，大幅抬升倍率与会心',
  },
};

export const ROMAN_TIER = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'] as const;

/** 同种同阶 5 合 1 后的单枚道韵威力倍率：收益极高，但牌库张数骤减 4 张，形成真实抉择 */
export const TIER_POWER_MULT: readonly number[] = [1, 1.0, 2.7, 6.8, 16.0, 36.0];

export const FUSION_REQUIRED_COUNT = 5;
export const MAX_RHYME_TIER = 5;

export interface RealmRule {
  realm: number;
  name: string;
  drawCount: number;
  maxCombo: number;
  maxQi: number;
  baseTurnCost: number;
  /** 本大境界 3 小关（初/中/大圆满）的破障阈值 */
  thresholds: readonly [number, number, number];
  unlockHeadline: string;
}

export const REALM_RULES: readonly RealmRule[] = [
  {
    realm: 0,
    name: '炼气期',
    drawCount: 6,
    maxCombo: 3,
    maxQi: 100,
    baseTurnCost: 14,
    thresholds: [110, 185, 290],
    unlockHeadline: '初窥道途 · 身前可连 3 招，解封青竹剑阵、太虚云海、极境赤雷',
  },
  {
    realm: 1,
    name: '筑基期',
    drawCount: 7,
    maxCombo: 4,
    maxQi: 150,
    baseTurnCost: 22,
    thresholds: [460, 720, 1100],
    unlockHeadline: '筑基道成 · 每回合抽 7 韵、可连 4 招，解封「颠倒五行迷阵」',
  },
  {
    realm: 2,
    name: '金丹期',
    drawCount: 8,
    maxCombo: 4,
    maxQi: 220,
    baseTurnCost: 34,
    thresholds: [1750, 2700, 4100],
    unlockHeadline: '金丹大成 · 每回合抽 8 韵，解封「万剑归宗·分光」',
  },
  {
    realm: 3,
    name: '元婴期',
    drawCount: 9,
    maxCombo: 5,
    maxQi: 320,
    baseTurnCost: 48,
    thresholds: [6600, 10200, 15500],
    unlockHeadline: '元婴出窍 · 每回合抽 9 韵、可连 5 招，解封「九霄天劫雷海」',
  },
  {
    realm: 4,
    name: '化神期',
    drawCount: 10,
    maxCombo: 5,
    maxQi: 460,
    baseTurnCost: 66,
    thresholds: [24000, 38000, 60000],
    unlockHeadline: '化神意境 · 每回合抽 10 韵，解封「生死轮回意境」',
  },
];

export const SUB_STAGE_NAMES = ['初期', '中期', '大圆满'] as const;

export interface DaoArtRecipe {
  id: string;
  name: string;
  shortName: string;
  glyph: string;
  minRealm: number;
  /** 合成优先级，越高越先匹配 */
  priority: number;
  /** 所需道韵配方；基础单韵道法为空数组（由归并逻辑生成） */
  ingredients: readonly RhymeType[];
  role: ArtRole;
  visual: ArtVisualKind;
  rgb: string;
  hex: string;
  baseQi: number;
  multAdd: number;
  multScale: number;
  /** 视觉与规则tag，用于连招顺位化学反应 */
  tags: readonly string[];
  /** 随机天机触发概率（0~1） */
  procChance: number;
  procDesc: string;
  summary: string;
  comboTip: string;
}

/** 组合道法配方（按 priority 降序自动凝练） */
export const COMBO_RECIPES: readonly DaoArtRecipe[] = [
  {
    id: 'art_life_death',
    name: '生死轮回意境',
    shortName: '生死意境',
    glyph: '轮',
    minRealm: 4,
    priority: 100,
    ingredients: ['reverse', 'edge', 'mist'],
    role: 'FINISH',
    visual: 'domain',
    rgb: '232,238,248',
    hex: '#e8eef8',
    baseQi: 165,
    multAdd: 1.6,
    multScale: 2.0,
    tags: ['domain', 'reverse', 'finish'],
    procChance: 0.45,
    procDesc: '45% 概率触发「生死逆转」，令本轮总产气再翻 1.5 倍',
    summary: '展开水墨生死轮，吞纳前招全部气机一击定乾坤',
    comboTip: '放于连招末尾收官，吃满所有云雾、剑痕与倍率',
  },
  {
    id: 'art_heaven_tribulation',
    name: '九霄天劫雷海',
    shortName: '天劫雷海',
    glyph: '劫',
    minRealm: 3,
    priority: 92,
    ingredients: ['thunder', 'split', 'edge'],
    role: 'FINISH',
    visual: 'thunder',
    rgb: '255,196,92',
    hex: '#ffc45c',
    baseQi: 140,
    multAdd: 1.2,
    multScale: 1.75,
    tags: ['thunder', 'split', 'finish'],
    procChance: 0.4,
    procDesc: '40% 概率额外降下两道天劫紫雷',
    summary: '紫金雷海覆顶，多道天雷连劈并附带极境暴击',
    comboTip: '接在剑法或云雾之后，引雷破障爆发极高',
  },
  {
    id: 'art_myriad_swords',
    name: '万剑归宗·分光',
    shortName: '万剑归宗',
    glyph: '宗',
    minRealm: 2,
    priority: 85,
    ingredients: ['sword', 'sword', 'split'],
    role: 'STRIKE',
    visual: 'swords',
    rgb: '108,255,222',
    hex: '#6cffde',
    baseQi: 118,
    multAdd: 0.8,
    multScale: 1.45,
    tags: ['sword', 'split'],
    procChance: 0.38,
    procDesc: '38% 概率剑气二次分光，剑雨翻倍',
    summary: '九柄虚影青剑悬空齐发，叠满剑痕为雷法引路',
    comboTip: '先放云雾再出此招，穿雾剑雨暴增；后接雷法可引雷',
  },
  {
    id: 'art_five_elements_mist',
    name: '颠倒五行迷阵',
    shortName: '颠倒五行',
    glyph: '迷',
    minRealm: 1,
    priority: 76,
    ingredients: ['mist', 'reverse'],
    role: 'AMPLIFY',
    visual: 'formation',
    rgb: '186,164,255',
    hex: '#baa4ff',
    baseQi: 64,
    multAdd: 0.75,
    multScale: 1.25,
    tags: ['mist', 'reverse', 'formation'],
    procChance: 0.42,
    procDesc: '42% 概率触发「岁月回溯」，令上一道法完整重演',
    summary: '云雾倒卷成阵，铺开迷雾并回溯前招气机',
    comboTip: '紧跟高伤剑法或雷法后出手，有机会双倍重演前招',
  },
  {
    id: 'art_crimson_thunder',
    name: '极境赤雷印',
    shortName: '极境赤雷',
    glyph: '极',
    minRealm: 0,
    priority: 70,
    ingredients: ['thunder', 'edge'],
    role: 'FINISH',
    visual: 'thunder',
    rgb: '255,112,72',
    hex: '#ff7048',
    baseQi: 84,
    multAdd: 0.85,
    multScale: 1.45,
    tags: ['thunder', 'edge', 'finish'],
    procChance: 0.32,
    procDesc: '32% 概率触发极境暴击，本招产气 ×1.75',
    summary: '凝炼极境赤雷，专精收官破障一击',
    comboTip: '放于连招末位触发「极境收官」，接剑法后更易引雷暴击',
  },
  {
    id: 'art_bamboo_sword_array',
    name: '青竹蜂云剑阵',
    shortName: '青竹剑阵',
    glyph: '阵',
    minRealm: 0,
    priority: 68,
    ingredients: ['sword', 'split'],
    role: 'STRIKE',
    visual: 'swords',
    rgb: '98,248,214',
    hex: '#62f8d6',
    baseQi: 72,
    multAdd: 0.55,
    multScale: 1.25,
    tags: ['sword', 'split'],
    procChance: 0.35,
    procDesc: '35% 概率青竹剑光再生一波分光齐射',
    summary: '青金飞剑分光成阵，兼顾多段剑气与留痕引雷',
    comboTip: '接在云雾后触发「雾中藏剑」，后接雷法触发「剑引天雷」',
  },
  {
    id: 'art_taixu_cloud',
    name: '太虚云海诀',
    shortName: '太虚云海',
    glyph: '海',
    minRealm: 0,
    priority: 64,
    ingredients: ['mist', 'mist'],
    role: 'OPEN',
    visual: 'mist',
    rgb: '186,238,248',
    hex: '#baeef8',
    baseQi: 68,
    multAdd: 0.6,
    multScale: 1.2,
    tags: ['mist', 'open'],
    procChance: 0.3,
    procDesc: '30% 概率灵雾化泉，额外回复 12 点真气',
    summary: '云海漫卷全场，起手聚气并为后续所有道法增威',
    comboTip: '最适合作为第壹招起手，给后续剑、雷道法铺开灵雾',
  },
];

/** 基础单韵道法（剩余未被组合配方消耗的同种道韵自动归并而成） */
export const BASIC_ARTS: Record<RhymeType, Omit<DaoArtRecipe, 'ingredients' | 'minRealm' | 'priority'>> = {
  sword: {
    id: 'basic_sword',
    name: '御剑诀',
    shortName: '御剑诀',
    glyph: '剑',
    role: 'STRIKE',
    visual: 'swords',
    rgb: '112,248,218',
    hex: '#76f8dc',
    baseQi: 44,
    multAdd: 0.25,
    multScale: 1.0,
    tags: ['sword'],
    procChance: 0.25,
    procDesc: '25% 概率追加一记剑芒',
    summary: '御使灵剑直斩魔修，并留下剑痕引雷',
    comboTip: '起手积攒剑意，或接在云雾后穿雾斩击',
  },
  mist: {
    id: 'basic_mist',
    name: '吐纳聚云',
    shortName: '吐纳聚云',
    glyph: '云',
    role: 'OPEN',
    visual: 'mist',
    rgb: '188,236,246',
    hex: '#bcecf6',
    baseQi: 42,
    multAdd: 0.35,
    multScale: 1.0,
    tags: ['mist', 'open'],
    procChance: 0.25,
    procDesc: '25% 概率灵气反哺，回复 8 点真气',
    summary: '引动身周轻雾聚灵，为后招蓄势增幅',
    comboTip: '宜放第壹招起手，为后续攻伐铺开灵雾',
  },
  thunder: {
    id: 'basic_thunder',
    name: '引雷符',
    shortName: '引雷符',
    glyph: '雷',
    role: 'FINISH',
    visual: 'thunder',
    rgb: '255,156,88',
    hex: '#ff9e5c',
    baseQi: 52,
    multAdd: 0.3,
    multScale: 1.2,
    tags: ['thunder', 'finish'],
    procChance: 0.25,
    procDesc: '25% 概率惊雷震荡，倍率额外 +0.4',
    summary: '召落紫电轰击敌阵，吃满前置倍率',
    comboTip: '放于剑法或锋芒之后收官爆发',
  },
  split: {
    id: 'basic_split',
    name: '分光灵镜',
    shortName: '分光镜',
    glyph: '分',
    role: 'AMPLIFY',
    visual: 'split',
    rgb: '104,234,255',
    hex: '#6eeaff',
    baseQi: 26,
    multAdd: 0.3,
    multScale: 1.0,
    tags: ['split'],
    procChance: 0.3,
    procDesc: '30% 概率使下招连发时倍率再 +0.4',
    summary: '折射气机，令紧随其后的下一道法额外连发一次',
    comboTip: '放于剑阵或雷法正前方，触发「分光叠浪」',
  },
  reverse: {
    id: 'basic_reverse',
    name: '岁月回溯',
    shortName: '回溯诀',
    glyph: '逆',
    role: 'AMPLIFY',
    visual: 'reverse',
    rgb: '198,154,255',
    hex: '#c89eff',
    baseQi: 28,
    multAdd: 0.35,
    multScale: 1.0,
    tags: ['reverse'],
    procChance: 0.32,
    procDesc: '32% 概率回溯威力不衰减（100% 重演）',
    summary: '倒转一息光阴，将上一道施放的道法再度重演',
    comboTip: '紧接主力道法之后施放，形成回溯连击',
  },
  edge: {
    id: 'basic_edge',
    name: '破妄锋芒',
    shortName: '破妄锋芒',
    glyph: '锋',
    role: 'AMPLIFY',
    visual: 'edge',
    rgb: '255,216,112',
    hex: '#ffd972',
    baseQi: 30,
    multAdd: 0.75,
    multScale: 1.15,
    tags: ['edge'],
    procChance: 0.35,
    procDesc: '35% 概率破妄入微，下招必定会心',
    summary: '凝神破妄，大幅抬升连招倍率与会心威能',
    comboTip: '置于中段承上启下，把底气放大后交给收官雷法',
  },
};

export function getRealmRule(realm: number): RealmRule {
  return REALM_RULES[Math.max(0, Math.min(REALM_RULES.length - 1, realm))];
}
