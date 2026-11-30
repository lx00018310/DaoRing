// ============================================================
// 主角道韵意象与招式配置（Phase 0 从 daoArts.ts 迁移命名素材，Phase 2 驱动主角演出）
// ============================================================

export type RhymeType = 'sword' | 'mist' | 'thunder' | 'split' | 'reverse' | 'edge';

export interface RhymeMeta {
  type: RhymeType;
  name: string;
  shortName: string;
  glyph: string;
  rgb: string;
  hex: string;
  flavor: string;
}

export const RHYME_META: Record<RhymeType, RhymeMeta> = {
  sword: { type: 'sword', name: '剑韵', shortName: '剑', glyph: '剑', rgb: '112,248,218', hex: '#76f8dc', flavor: '青锋凌空，擅长连斩与引雷' },
  mist: { type: 'mist', name: '云韵', shortName: '云', glyph: '云', rgb: '188,236,246', hex: '#bcecf6', flavor: '云雾起势，铺场聚气，滋养后招' },
  thunder: { type: 'thunder', name: '雷韵', shortName: '雷', glyph: '雷', rgb: '255,156,88', hex: '#ff9e5c', flavor: '天劫暴烈，吃满蓄势一击破障' },
  split: { type: 'split', name: '分韵', shortName: '分', glyph: '分', rgb: '104,234,255', hex: '#6eeaff', flavor: '一化万千，令后招分光重影' },
  reverse: { type: 'reverse', name: '逆韵', shortName: '逆', glyph: '逆', rgb: '198,154,255', hex: '#c89eff', flavor: '岁月倒流，令前招气机回溯重演' },
  edge: { type: 'edge', name: '锋韵', shortName: '锋', glyph: '锋', rgb: '255,216,112', hex: '#ffd972', flavor: '破妄极境，大幅抬升倍率与会心' },
};

export interface HeroArtNaming {
  id: string;
  name: string;
  shortName: string;
  glyph: string;
  summary: string;
  comboTip: string;
}

/** 迁移自原 daoArts.ts 的修仙国漫招式命名素材 */
export const HERO_ART_NAMINGS: readonly HeroArtNaming[] = [
  { id: 'art_life_death', name: '生死轮回意境', shortName: '生死意境', glyph: '轮', summary: '展开水墨生死轮，吞纳前招全部气机一击定乾坤', comboTip: '放于连招末尾收官，吃满所有云雾、剑痕与倍率' },
  { id: 'art_heaven_tribulation', name: '九霄天劫雷海', shortName: '天劫雷海', glyph: '劫', summary: '紫金雷海覆顶，多道天雷连劈并附带极境暴击', comboTip: '接在剑法或云雾之后，引雷破障爆发极高' },
  { id: 'art_myriad_swords', name: '万剑归宗·分光', shortName: '万剑归宗', glyph: '宗', summary: '九柄虚影青剑悬空齐发，叠满剑痕为雷法引路', comboTip: '先放云雾再出此招，穿雾剑雨暴增；后接雷法可引雷' },
  { id: 'art_five_elements_mist', name: '颠倒五行迷阵', shortName: '颠倒五行', glyph: '迷', summary: '云雾倒卷成阵，铺开迷雾并回溯前招气机', comboTip: '紧跟高伤剑法或雷法后出手，有机会双倍重演前招' },
  { id: 'art_crimson_thunder', name: '极境赤雷印', shortName: '极境赤雷', glyph: '极', summary: '凝炼极境赤雷，专精收官破障一击', comboTip: '放于连招末位触发极境收官，接剑法后更易引雷暴击' },
  { id: 'art_bamboo_sword_array', name: '青竹蜂云剑阵', shortName: '青竹剑阵', glyph: '阵', summary: '青金飞剑分光成阵，兼顾多段剑气与留痕引雷', comboTip: '接在云雾后触发雾中藏剑，后接雷法触发剑引天雷' },
  { id: 'art_taixu_cloud', name: '太虚云海诀', shortName: '太虚云海', glyph: '海', summary: '云海漫卷全场，起手聚气并为后续所有道法增威', comboTip: '最适合作为起手式，给后续剑、雷道法铺开灵雾' },
];

export interface HeroArtStyle {
  skill: string;
  rgb: string;
  accent: string;
}

/** 主角各道韵对应的修仙招式名与配色（对称于 foes.ts 的 FOE_CUTIN_STYLE） */
export const HERO_ART_STYLE: Record<string, HeroArtStyle> = {
  dao_sword: { skill: '青竹蜂云剑阵', rgb: '112,248,218', accent: '#76f8dc' },
  dao_burst: { skill: '极境赤雷印', rgb: '255,134,78', accent: '#ff8a50' },
  dao_chain: { skill: '万剑归宗·分光', rgb: '104,234,255', accent: '#6eeaff' },
  dao_jump: { skill: '九霄御风升维', rgb: '255,216,112', accent: '#ffd972' },
  dao_reverse: { skill: '颠倒五行迷阵', rgb: '198,154,255', accent: '#c89eff' },
  dao_crit: { skill: '破妄剑意', rgb: '255,216,112', accent: '#ffd972' },
  dao_gather: { skill: '太虚云海诀', rgb: '188,236,246', accent: '#bcecf6' },
  dao_resonance: { skill: '生死轮回意境', rgb: '132,255,232', accent: '#84ffe8' },
};

export function getHeroArtStyle(configId: string): HeroArtStyle {
  return HERO_ART_STYLE[configId] ?? HERO_ART_STYLE.dao_sword;
}
