// ============================================================
// 仙侠浮空道法 · 核心引擎（纯逻辑，零 DOM 依赖，可独立单测）
// 闭环：道韵牌库抽牌 → 自动凝练悬空道法 → 玩家手动点选顺位连招 →
//       气机共鸣 + 随机天机爆发 → 战后洞府休整（拾韵 + 手动五合一升阶）
// ============================================================
import {
  BASIC_ARTS,
  COMBO_RECIPES,
  FUSION_REQUIRED_COUNT,
  MAX_RHYME_TIER,
  REALM_RULES,
  RHYME_META,
  RHYME_ORDER,
  SUB_STAGE_NAMES,
  TIER_POWER_MULT,
  getRealmRule,
  type ArtRole,
  type ArtVisualKind,
  type RhymeType,
} from './daoArts';
import { getFoeConfig, type FoeConfig } from './foes';

export type Rng = () => number;

export interface RhymeItem {
  uid: string;
  type: RhymeType;
  tier: number;
}

export interface FloatingDaoArt {
  uid: string;
  recipeId: string;
  name: string;
  shortName: string;
  glyph: string;
  role: ArtRole;
  visual: ArtVisualKind;
  rgb: string;
  hex: string;
  tags: readonly string[];
  isComboArt: boolean;
  sourceRhymes: RhymeItem[];
  stackCount: number;
  maxTier: number;
  powerFactor: number;
  baseQi: number;
  multAdd: number;
  multScale: number;
  procChance: number;
  procDesc: string;
  summary: string;
  comboTip: string;
}

export interface ResonanceNotice {
  id: string;
  name: string;
  desc: string;
  color: string;
}

export interface ComboPreview {
  arts: FloatingDaoArt[];
  estimatedBaseQi: number;
  estimatedMult: number;
  estimatedDamage: number;
  qiCost: number;
  resonances: ResonanceNotice[];
  canLikelyBreak: boolean;
}

export interface ComboStepLog {
  stepIndex: number;
  art: FloatingDaoArt;
  isEcho: boolean;
  addedBaseQi: number;
  runningBaseQi: number;
  runningMult: number;
  stepDamage: number;
  cumulativeDamage: number;
  resonances: ResonanceNotice[];
  randomProc: string | null;
  qiRestored: number;
  isCrit: boolean;
  crossedThreshold: boolean;
}

export interface CastOutcome {
  steps: ComboStepLog[];
  finalBaseQi: number;
  finalMult: number;
  totalDamage: number;
  threshold: number;
  qiSpent: number;
  qiRestored: number;
  broken: boolean;
  foeCounterDamage: number;
  /** 破障后是否进入大境界突破 */
  willBreakthrough: boolean;
  foeBefore: FoeConfig;
  stageNameBefore: string;
}

export interface LootPack {
  id: string;
  title: string;
  flavor: string;
  rhymes: { type: RhymeType; tier: number; count: number }[];
  qiHeal: number;
}

export interface FusionCandidate {
  type: RhymeType;
  tier: number;
  nextTier: number;
  count: number;
  deckTotalBefore: number;
  deckTotalAfter: number;
  shareBefore: number;
  shareAfter: number;
  powerBefore: number;
  powerAfter: number;
}

export type BattlePhase = 'FIGHT' | 'REST' | 'VICTORY' | 'DEFEAT';

let uidSeq = 1;
export function nextUid(prefix: string): string {
  uidSeq += 1;
  return `${prefix}_${uidSeq}`;
}

export function createStarterDeck(): RhymeItem[] {
  const counts: Record<RhymeType, number> = {
    sword: 4,
    mist: 4,
    thunder: 3,
    split: 2,
    reverse: 1,
    edge: 1,
  };
  const deck: RhymeItem[] = [];
  for (const type of RHYME_ORDER) {
    for (let i = 0; i < counts[type]; i++) {
      deck.push({ uid: nextUid(`r_${type}`), type, tier: 1 });
    }
  }
  return deck;
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 计算一组道韵的平均/叠加品阶战力倍率 */
function calcPowerFactor(rhymes: RhymeItem[]): { powerFactor: number; maxTier: number } {
  if (rhymes.length === 0) return { powerFactor: 1, maxTier: 1 };
  let sum = 0;
  let maxTier = 1;
  for (const r of rhymes) {
    const t = Math.max(1, Math.min(MAX_RHYME_TIER, r.tier));
    sum += TIER_POWER_MULT[t];
    if (t > maxTier) maxTier = t;
  }
  // 组合配方按参与道韵的均值品阶放大，同时高阶单韵也能拉高整体品阶感
  return { powerFactor: sum / rhymes.length, maxTier };
}

/**
 * 核心机制：将本回合抽到的多枚道韵「自动凝练」为悬浮在主角身前的道法意象。
 * 规则：
 *   1. 按优先级匹配当前境界已解封的高阶组合道法（每种组合配方本回合最多凝成 2 道，避免全盘重复）；
 *   2. 优先消耗高阶道韵来凝结高阶道法，让休整期五合一收益最大化；
 *   3. 剩余未消耗的道韵按种类自动归并成基础道法（同类多枚叠加提升基础气与倍率）。
 */
export function synthesizeDaoArts(drawnRhymes: RhymeItem[], realm: number): FloatingDaoArt[] {
  // 高阶优先排序，保证升级后的道韵优先进入强力组合道法
  const pool = [...drawnRhymes].sort((a, b) => b.tier - a.tier);
  const arts: FloatingDaoArt[] = [];

  const unlockedRecipes = [...COMBO_RECIPES]
    .filter((r) => r.minRealm <= realm)
    .sort((a, b) => b.priority - a.priority);

  for (const recipe of unlockedRecipes) {
    let forgedCount = 0;
    while (forgedCount < 2) {
      const pickedIndices: number[] = [];
      const usedSet = new Set<number>();
      let ok = true;
      for (const reqType of recipe.ingredients) {
        const idx = pool.findIndex((item, i) => !usedSet.has(i) && item.type === reqType);
        if (idx < 0) {
          ok = false;
          break;
        }
        usedSet.add(idx);
        pickedIndices.push(idx);
      }
      if (!ok) break;

      const consumed = pickedIndices.map((i) => pool[i]);
      // 从 pool 中移除已消耗的道韵（倒序删防止索引偏移）
      for (const idx of [...pickedIndices].sort((a, b) => b - a)) {
        pool.splice(idx, 1);
      }
      const { powerFactor, maxTier } = calcPowerFactor(consumed);
      arts.push({
        uid: nextUid('art'),
        recipeId: recipe.id,
        name: recipe.name,
        shortName: recipe.shortName,
        glyph: recipe.glyph,
        role: recipe.role,
        visual: recipe.visual,
        rgb: recipe.rgb,
        hex: recipe.hex,
        tags: recipe.tags,
        isComboArt: true,
        sourceRhymes: consumed,
        stackCount: consumed.length,
        maxTier,
        powerFactor,
        baseQi: Math.round(recipe.baseQi * powerFactor),
        multAdd: Number((recipe.multAdd * (1 + (powerFactor - 1) * 0.42)).toFixed(2)),
        multScale: recipe.multScale,
        procChance: Math.min(0.85, recipe.procChance + (maxTier - 1) * 0.06),
        procDesc: recipe.procDesc,
        summary: recipe.summary,
        comboTip: recipe.comboTip,
      });
      forgedCount += 1;
    }
  }

  // 剩余道韵按种类归并成基础道法
  for (const type of RHYME_ORDER) {
    const group = pool.filter((r) => r.type === type);
    if (group.length === 0) continue;
    const base = BASIC_ARTS[type];
    const { powerFactor, maxTier } = calcPowerFactor(group);
    // 多枚同种余韵叠加：每多 1 枚增加 42% 威能
    const stackBonus = 1 + (group.length - 1) * 0.42;
    arts.push({
      uid: nextUid('art'),
      recipeId: base.id,
      name: group.length > 1 ? `${base.name}·${group.length}重` : base.name,
      shortName: base.shortName,
      glyph: base.glyph,
      role: base.role,
      visual: base.visual,
      rgb: base.rgb,
      hex: base.hex,
      tags: base.tags,
      isComboArt: false,
      sourceRhymes: group,
      stackCount: group.length,
      maxTier,
      powerFactor: powerFactor * stackBonus,
      baseQi: Math.round(base.baseQi * powerFactor * stackBonus),
      multAdd: Number((base.multAdd * stackBonus * (1 + (powerFactor - 1) * 0.35)).toFixed(2)),
      multScale: base.multScale,
      procChance: Math.min(0.75, base.procChance + (group.length - 1) * 0.08 + (maxTier - 1) * 0.05),
      procDesc: base.procDesc,
      summary: base.summary,
      comboTip: base.comboTip,
    });
  }

  // 排序：高阶组合道法靠中/显眼，整体按起手→增幅→攻伐→收官排布，方便阅读与布势
  const roleWeight: Record<ArtRole, number> = { OPEN: 0, AMPLIFY: 1, STRIKE: 2, FINISH: 3 };
  return arts.sort((a, b) => roleWeight[a.role] - roleWeight[b.role] || Number(b.isComboArt) - Number(a.isComboArt));
}

function hasTag(art: FloatingDaoArt, tag: string): boolean {
  return art.tags.includes(tag);
}

/** 预览当前手动选定顺位的连招期望（不含随机暴击/回溯高光，用于实时神识推演） */
export function previewCombo(
  selectedArts: FloatingDaoArt[],
  qiCost: number,
  threshold: number,
): ComboPreview {
  if (selectedArts.length === 0) {
    return {
      arts: [],
      estimatedBaseQi: 0,
      estimatedMult: 1,
      estimatedDamage: 0,
      qiCost,
      resonances: [],
      canLikelyBreak: false,
    };
  }

  const sim = simulateComboInternal(selectedArts, threshold, () => 0.99);
  const uniqueResonances: ResonanceNotice[] = [];
  const seen = new Set<string>();
  for (const step of sim.steps) {
    for (const r of step.resonances) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        uniqueResonances.push(r);
      }
    }
  }

  return {
    arts: selectedArts,
    estimatedBaseQi: Math.round(sim.finalBaseQi),
    estimatedMult: Number(sim.finalMult.toFixed(2)),
    estimatedDamage: Math.round(sim.totalDamage),
    qiCost,
    resonances: uniqueResonances,
    canLikelyBreak: sim.totalDamage >= threshold,
  };
}

interface InternalSimResult {
  steps: ComboStepLog[];
  finalBaseQi: number;
  finalMult: number;
  totalDamage: number;
  qiRestored: number;
}

/**
 * 核心连招结算：严格按玩家点击顺位逐招触发，产生顺位化学反应与随机天机爆发。
 */
function simulateComboInternal(
  selectedArts: FloatingDaoArt[],
  threshold: number,
  rng: Rng,
): InternalSimResult {
  let runningBaseQi = 0;
  let runningMult = 1.0;
  let totalDamage = 0;
  let qiRestored = 0;

  // 场域状态（由前置顺位道法铺设，被后置顺位道法引爆/借势）
  let mistField = false;
  let swordMarks = 0;
  let splitNext = false;
  let edgeFocus = false;
  let prevArt: FloatingDaoArt | null = null;
  let prevStepDamage = 0;
  const rolesSeen = new Set<ArtRole>();
  const steps: ComboStepLog[] = [];
  let alreadyCrossed = false;

  for (let i = 0; i < selectedArts.length; i++) {
    const art = selectedArts[i];
    const isLast = i === selectedArts.length - 1;
    rolesSeen.add(art.role);

    const resonances: ResonanceNotice[] = [];
    let stepBase = art.baseQi;
    let stepMultAdd = art.multAdd;
    let stepMultFactor = art.multScale;
    let stepDamageScale = 1.0;
    let isCrit = false;
    let randomProc: string | null = null;
    let stepRestore = 0;

    // 1. 起手式加成（第壹招为云雾/聚气类时，气机尤为绵长）
    if (i === 0 && hasTag(art, 'open')) {
      stepBase = Math.round(stepBase * 1.25);
      stepMultAdd += 0.2;
      resonances.push({
        id: 'res_open_mist',
        name: '云起生势',
        desc: '云雾起手，底气 +25%、倍率 +0.2',
        color: '#baeef8',
      });
    }

    // 2. 雾中藏剑（先云雾 → 后剑法）
    if (mistField && hasTag(art, 'sword')) {
      stepBase = Math.round(stepBase * 1.65);
      stepMultAdd += 0.45;
      resonances.push({
        id: 'res_mist_sword',
        name: '雾中藏剑',
        desc: '飞剑穿雾分光，基础气 ×1.65、倍率 +0.45',
        color: '#76f8dc',
      });
    }

    // 3. 剑引天雷（先剑法 → 后雷法）
    if (swordMarks > 0 && hasTag(art, 'thunder')) {
      stepMultAdd += 0.65 + swordMarks * 0.25;
      stepMultFactor *= 1.22;
      resonances.push({
        id: 'res_sword_thunder',
        name: '剑引天雷',
        desc: `引动 ${swordMarks} 道剑痕招雷，倍率暴涨`,
        color: '#ff9e5c',
      });
    }

    // 4. 分光叠浪（前招为分光镜，后招直接双发）
    if (splitNext) {
      stepDamageScale *= 1.55;
      splitNext = false;
      resonances.push({
        id: 'res_split_wave',
        name: '分光叠浪',
        desc: '承接分光折射，本招化影连发 ×1.55',
        color: '#6eeaff',
      });
    }

    // 5. 破妄极境（前招为锋芒/破妄，后招攻伐/终结技倍率放大）
    if (edgeFocus && (art.role === 'STRIKE' || art.role === 'FINISH')) {
      stepMultFactor *= 1.35;
      isCrit = true;
      edgeFocus = false;
      resonances.push({
        id: 'res_edge_crit',
        name: '破妄极境',
        desc: '破妄入微，本招必定会心且倍率 ×1.35',
        color: '#ffd972',
      });
    }

    // 6. 极境收官（连招 >= 3 且末位为收官终结技）
    if (isLast && selectedArts.length >= 3 && art.role === 'FINISH') {
      stepMultFactor *= 1.35;
      resonances.push({
        id: 'res_finish_burst',
        name: '极境收官',
        desc: '末位吞纳全盘蓄势，终结倍率 ×1.35',
        color: '#ff7048',
      });
    }

    // 7. 三才贯通（末位结算时已串联 >= 3 种不同职能道法）
    if (isLast && rolesSeen.size >= 3) {
      stepMultAdd += 0.6;
      resonances.push({
        id: 'res_three_harmony',
        name: '三才贯通',
        desc: '起手、增幅、破阵气机圆融，倍率 +0.6',
        color: '#ffe296',
      });
    }

    // 8. 随机天机爆发判定
    const roll = rng();
    if (roll < art.procChance) {
      if (art.recipeId === 'art_life_death') {
        stepDamageScale *= 1.5;
        randomProc = '天机 · 生死逆转（威能 ×1.5）';
      } else if (art.recipeId === 'art_heaven_tribulation') {
        stepBase = Math.round(stepBase * 1.45);
        isCrit = true;
        randomProc = '天机 · 紫雷连降（基础气 ×1.45）';
      } else if (art.recipeId === 'art_myriad_swords' || art.recipeId === 'art_bamboo_sword_array') {
        stepDamageScale *= 1.4;
        randomProc = '天机 · 剑气二次分光（×1.4）';
      } else if (hasTag(art, 'mist')) {
        stepRestore = art.isComboArt ? 12 : 8;
        randomProc = `天机 · 灵雾化泉（回真气 +${stepRestore}）`;
      } else if (hasTag(art, 'thunder')) {
        stepMultFactor *= 1.35;
        isCrit = true;
        randomProc = '天机 · 极境劫雷会心（×1.35）';
      } else if (hasTag(art, 'sword')) {
        stepBase = Math.round(stepBase * 1.35);
        randomProc = '天机 · 追加青锋剑芒';
      } else if (hasTag(art, 'split')) {
        stepMultAdd += 0.45;
        randomProc = '天机 · 镜光增幅（倍率 +0.45）';
      } else if (hasTag(art, 'edge')) {
        stepMultAdd += 0.55;
        isCrit = true;
        randomProc = '天机 · 破妄顿悟（倍率 +0.55）';
      } else if (hasTag(art, 'reverse')) {
        stepMultAdd += 0.4;
        randomProc = '天机 · 光阴无损回溯';
      }
    }

    runningBaseQi += stepBase;
    runningMult = Number(((runningMult + stepMultAdd) * stepMultFactor).toFixed(3));
    qiRestored += stepRestore;

    // 本招产气贡献：收官技吃全盘累计底气 × 当前倍率，普通招按递增蓄势叠加输出
    const weight = art.role === 'FINISH' ? 1.0 : art.role === 'STRIKE' ? 0.68 : 0.38;
    const stepDamage = Math.max(1, Math.round(runningBaseQi * runningMult * weight * stepDamageScale));
    totalDamage += stepDamage;
    const crossedNow = !alreadyCrossed && totalDamage >= threshold;
    if (crossedNow) alreadyCrossed = true;

    steps.push({
      stepIndex: steps.length,
      art,
      isEcho: false,
      addedBaseQi: stepBase,
      runningBaseQi,
      runningMult,
      stepDamage,
      cumulativeDamage: totalDamage,
      resonances,
      randomProc,
      qiRestored: stepRestore,
      isCrit,
      crossedThreshold: crossedNow,
    });

    // 9. 岁月回溯（若本招含 reverse 且前面有招式，立即追加一次前招回溯重演！）
    if (hasTag(art, 'reverse') && prevArt && prevStepDamage > 0) {
      const echoRatio = randomProc?.includes('无损') ? 1.0 : art.isComboArt ? 0.9 : 0.78;
      const echoDamage = Math.max(1, Math.round(prevStepDamage * echoRatio));
      totalDamage += echoDamage;
      const echoCrossed = !alreadyCrossed && totalDamage >= threshold;
      if (echoCrossed) alreadyCrossed = true;
      steps.push({
        stepIndex: steps.length,
        art: prevArt,
        isEcho: true,
        addedBaseQi: 0,
        runningBaseQi,
        runningMult,
        stepDamage: echoDamage,
        cumulativeDamage: totalDamage,
        resonances: [
          {
            id: 'res_time_echo',
            name: '岁月回溯',
            desc: `倒转光阴，重演「${prevArt.shortName}」（${Math.round(echoRatio * 100)}%）`,
            color: '#c89eff',
          },
        ],
        randomProc: null,
        qiRestored: 0,
        isCrit: false,
        crossedThreshold: echoCrossed,
      });
    }

    // 更新场域状态给下一招
    if (hasTag(art, 'mist')) mistField = true;
    if (hasTag(art, 'sword')) swordMarks += art.isComboArt ? 2 : 1;
    if (art.recipeId === 'basic_split') splitNext = true;
    if (hasTag(art, 'edge')) edgeFocus = true;
    prevArt = art;
    prevStepDamage = stepDamage;
  }

  return {
    steps,
    finalBaseQi: runningBaseQi,
    finalMult: runningMult,
    totalDamage,
    qiRestored,
  };
}

/** 战后休整期：生成 3 组风格各异的道韵补给礼包 */
export function generateLootPacks(realm: number, rng: Rng): LootPack[] {
  const tierBonusChance = realm >= 2 ? 0.35 : realm >= 1 ? 0.15 : 0;
  const pickTier = (): number => (rng() < tierBonusChance ? Math.min(MAX_RHYME_TIER, 2) : 1);

  const templates: { title: string; flavor: string; types: RhymeType[]; qiHeal: number }[] = [
    { title: '青竹剑匣', flavor: '主修剑阵分光，快节奏连斩', types: ['sword', 'sword', 'split'], qiHeal: 24 },
    { title: '太虚云囊', flavor: '厚积云雾聚灵，稳健回溯', types: ['mist', 'mist', 'reverse'], qiHeal: 36 },
    { title: '劫雷玉简', flavor: '极境赤雷锋芒，暴力收官破障', types: ['thunder', 'thunder', 'edge'], qiHeal: 22 },
    { title: '剑雷双绝', flavor: '剑引天雷路线，爆发与铺场兼顾', types: ['sword', 'thunder', 'edge'], qiHeal: 26 },
    { title: '万象灵韵', flavor: '五行兼修，易出高阶组合道法', types: ['mist', 'split', 'reverse'], qiHeal: 30 },
  ];

  const picked = shuffle(templates, rng).slice(0, 3);
  return picked.map((tpl, idx) => {
    const map = new Map<string, { type: RhymeType; tier: number; count: number }>();
    for (const type of tpl.types) {
      const tier = pickTier();
      const key = `${type}@${tier}`;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { type, tier, count: 1 });
    }
    return {
      id: nextUid(`loot_${idx}`),
      title: tpl.title,
      flavor: tpl.flavor,
      rhymes: [...map.values()],
      qiHeal: Math.round(tpl.qiHeal * (1 + realm * 0.35)),
    };
  });
}

/** 斗法主会话：管理五境界 15 战、道韵牌库、自动凝法、手动连招、战后休整与五合一升阶 */
export class DaoArtSession {
  public realm = 0;
  public subStage = 0;
  public qi: number;
  public maxQi: number;
  public turnInStage = 0;
  public phase: BattlePhase = 'FIGHT';

  public deck: RhymeItem[];
  public drawPile: RhymeItem[] = [];
  public discardPile: RhymeItem[] = [];
  public currentDrawn: RhymeItem[] = [];
  public floatingArts: FloatingDaoArt[] = [];
  public selectedArtUids: string[] = [];

  public pendingLoot: LootPack[] = [];
  public lootPicked = false;
  public justBrokeThrough = false;
  public stagesCleared = 0;
  public maxSingleDamage = 0;
  public totalFusions = 0;

  private readonly rng: Rng;

  constructor(rng: Rng = Math.random) {
    this.rng = rng;
    const rule = getRealmRule(0);
    this.maxQi = rule.maxQi;
    this.qi = rule.maxQi;
    this.deck = createStarterDeck();
    this.resetPilesAndDraw();
  }

  get realmRule() {
    return getRealmRule(this.realm);
  }

  get stageThreshold(): number {
    return this.realmRule.thresholds[this.subStage] ?? this.realmRule.thresholds[2];
  }

  get stageName(): string {
    return `${this.realmRule.name} · ${SUB_STAGE_NAMES[this.subStage] ?? '大圆满'}`;
  }

  get foe(): FoeConfig {
    return getFoeConfig(this.realm, this.subStage);
  }

  get maxCombo(): number {
    return this.realmRule.maxCombo;
  }

  /** 每关第一招免耗真气，后续回合按境界扣除真气 */
  get currentTurnQiCost(): number {
    return this.turnInStage === 0 ? 0 : this.realmRule.baseTurnCost;
  }

  get selectedArts(): FloatingDaoArt[] {
    return this.selectedArtUids
      .map((uid) => this.floatingArts.find((a) => a.uid === uid))
      .filter((a): a is FloatingDaoArt => !!a);
  }

  /** 重洗完整灵库并抽取本回合道韵、自动凝法 */
  private resetPilesAndDraw(): void {
    this.drawPile = shuffle(this.deck, this.rng);
    this.discardPile = [];
    this.drawNextTurn();
  }

  /** 抽取下一回合道韵并自动凝成身前悬空道法 */
  public drawNextTurn(): void {
    if (this.currentDrawn.length > 0) {
      this.discardPile.push(...this.currentDrawn);
      this.currentDrawn = [];
    }
    const need = Math.min(this.realmRule.drawCount, this.deck.length);
    const drawn: RhymeItem[] = [];
    while (drawn.length < need) {
      if (this.drawPile.length === 0) {
        if (this.discardPile.length === 0) break;
        this.drawPile = shuffle(this.discardPile, this.rng);
        this.discardPile = [];
      }
      const next = this.drawPile.pop();
      if (next) drawn.push(next);
    }
    this.currentDrawn = drawn;
    this.floatingArts = synthesizeDaoArts(drawn, this.realm);
    this.selectedArtUids = [];
  }

  /** 玩家手动点击身前道法：加入连招顺位，或再次点击移出 */
  public toggleSelectArt(artUid: string): { changed: boolean; reason?: string } {
    if (this.phase !== 'FIGHT') return { changed: false, reason: '当前不在斗法阶段' };
    if (!this.floatingArts.some((a) => a.uid === artUid)) return { changed: false, reason: '未找到该道法' };
    const idx = this.selectedArtUids.indexOf(artUid);
    if (idx >= 0) {
      this.selectedArtUids.splice(idx, 1);
      return { changed: true };
    }
    if (this.selectedArtUids.length >= this.maxCombo) {
      return { changed: false, reason: `当前境界最多连招 ${this.maxCombo} 式` };
    }
    this.selectedArtUids.push(artUid);
    return { changed: true };
  }

  public clearSelection(): void {
    this.selectedArtUids = [];
  }

  public getPreview(): ComboPreview {
    return previewCombo(this.selectedArts, this.currentTurnQiCost, this.stageThreshold);
  }

  /** 御法出击：按玩家点击顺位结算连招爆发 */
  public castSelectedCombo(): CastOutcome | null {
    if (this.phase !== 'FIGHT') return null;
    const chosen = this.selectedArts;
    if (chosen.length === 0) return null;

    const foeBefore = this.foe;
    const stageNameBefore = this.stageName;
    const threshold = this.stageThreshold;
    const qiCost = this.currentTurnQiCost;

    this.qi = Math.max(0, this.qi - qiCost);
    this.turnInStage += 1;

    const sim = simulateComboInternal(chosen, threshold, this.rng);
    if (sim.qiRestored > 0) {
      this.qi = Math.min(this.maxQi, this.qi + sim.qiRestored);
    }
    if (sim.totalDamage > this.maxSingleDamage) {
      this.maxSingleDamage = sim.totalDamage;
    }

    const broken = sim.totalDamage >= threshold;
    let foeCounterDamage = 0;
    let willBreakthrough = false;

    if (broken) {
      this.stagesCleared += 1;
      const isFinalBoss = this.realm >= REALM_RULES.length - 1 && this.subStage >= 2;
      if (isFinalBoss) {
        this.phase = 'VICTORY';
      } else {
        willBreakthrough = this.subStage >= 2;
        this.phase = 'REST';
        this.pendingLoot = generateLootPacks(this.realm, this.rng);
        this.lootPicked = false;
        this.justBrokeThrough = willBreakthrough;
      }
      this.selectedArtUids = [];
    } else {
      // 未破障：魔修反击扣真气
      foeCounterDamage = Math.round(this.realmRule.baseTurnCost * 0.9);
      this.qi = Math.max(0, this.qi - foeCounterDamage);
      if (this.qi <= 0) {
        this.phase = 'DEFEAT';
      } else {
        this.drawNextTurn();
      }
    }

    return {
      steps: sim.steps,
      finalBaseQi: sim.finalBaseQi,
      finalMult: sim.finalMult,
      totalDamage: sim.totalDamage,
      threshold,
      qiSpent: qiCost,
      qiRestored: sim.qiRestored,
      broken,
      foeCounterDamage,
      willBreakthrough,
      foeBefore,
      stageNameBefore,
    };
  }

  /** 休整期：三选一收入新道韵 */
  public chooseLoot(packId: string): { success: boolean; message: string } {
    if (this.phase !== 'REST') return { success: false, message: '当前不在休整期' };
    if (this.lootPicked) return { success: false, message: '本轮已拾取道韵' };
    const pack = this.pendingLoot.find((p) => p.id === packId);
    if (!pack) return { success: false, message: '未找到该道韵礼包' };

    for (const entry of pack.rhymes) {
      for (let i = 0; i < entry.count; i++) {
        this.deck.push({ uid: nextUid(`r_${entry.type}`), type: entry.type, tier: entry.tier });
      }
    }
    this.qi = Math.min(this.maxQi, this.qi + pack.qiHeal);
    this.lootPicked = true;
    return { success: true, message: `已收入「${pack.title}」，真气回复 +${pack.qiHeal}` };
  }

  /** 休整期：统计所有满足「同种同阶 ≥ 5 枚」可手动升阶的道韵（并计算稀释/占比变化） */
  public getFusionCandidates(): FusionCandidate[] {
    const groups = new Map<string, { type: RhymeType; tier: number; count: number }>();
    for (const item of this.deck) {
      if (item.tier >= MAX_RHYME_TIER) continue;
      const key = `${item.type}@${item.tier}`;
      const g = groups.get(key);
      if (g) g.count += 1;
      else groups.set(key, { type: item.type, tier: item.tier, count: 1 });
    }
    const total = this.deck.length;
    const out: FusionCandidate[] = [];
    for (const g of groups.values()) {
      if (g.count < FUSION_REQUIRED_COUNT) continue;
      const afterTotal = Math.max(1, total - (FUSION_REQUIRED_COUNT - 1));
      const sameTypeBefore = this.deck.filter((d) => d.type === g.type).length;
      const sameTypeAfter = Math.max(1, sameTypeBefore - (FUSION_REQUIRED_COUNT - 1));
      out.push({
        type: g.type,
        tier: g.tier,
        nextTier: g.tier + 1,
        count: g.count,
        deckTotalBefore: total,
        deckTotalAfter: afterTotal,
        shareBefore: sameTypeBefore / total,
        shareAfter: sameTypeAfter / afterTotal,
        powerBefore: TIER_POWER_MULT[g.tier],
        powerAfter: TIER_POWER_MULT[g.tier + 1],
      });
    }
    return out.sort((a, b) => b.tier - a.tier || RHYME_ORDER.indexOf(a.type) - RHYME_ORDER.indexOf(b.type));
  }

  /** 休整期：玩家手动确认将 5 枚同种同阶道韵合成 1 枚更高阶道韵 */
  public fuseFiveRhymes(type: RhymeType, tier: number): { success: boolean; message: string } {
    if (this.phase !== 'REST') return { success: false, message: '仅可在战后休整期凝炼升阶' };
    if (tier >= MAX_RHYME_TIER) return { success: false, message: '已达至高五阶' };
    const matchingIndices: number[] = [];
    for (let i = 0; i < this.deck.length; i++) {
      if (this.deck[i].type === type && this.deck[i].tier === tier) {
        matchingIndices.push(i);
        if (matchingIndices.length === FUSION_REQUIRED_COUNT) break;
      }
    }
    if (matchingIndices.length < FUSION_REQUIRED_COUNT) {
      return { success: false, message: `同阶${RHYME_META[type].name}不足 ${FUSION_REQUIRED_COUNT} 枚` };
    }
    for (const idx of [...matchingIndices].sort((a, b) => b - a)) {
      this.deck.splice(idx, 1);
    }
    this.deck.push({ uid: nextUid(`r_${type}_t${tier + 1}`), type, tier: tier + 1 });
    this.totalFusions += 1;
    return {
      success: true,
      message: `5 枚 ${RHYME_META[type].name} 融为 1 枚高阶${RHYME_META[type].name}！`,
    };
  }

  /** 休整期：按种类与品阶汇总灵库全貌 */
  public getDeckSummary(): { type: RhymeType; tiers: { tier: number; count: number }[]; total: number }[] {
    return RHYME_ORDER.map((type) => {
      const counts = new Map<number, number>();
      let total = 0;
      for (const item of this.deck) {
        if (item.type !== type) continue;
        counts.set(item.tier, (counts.get(item.tier) ?? 0) + 1);
        total += 1;
      }
      const tiers = [...counts.entries()]
        .map(([tier, count]) => ({ tier, count }))
        .sort((a, b) => b.tier - a.tier);
      return { type, tiers, total };
    });
  }

  /** 休整完毕，出关迎战下一位对手（或破境飞升） */
  public leaveRestAndAdvance(): { advanced: boolean; breakthrough: boolean; newRealmName?: string } {
    if (this.phase !== 'REST') return { advanced: false, breakthrough: false };
    let breakthrough = false;
    if (this.subStage < 2) {
      this.subStage += 1;
    } else if (this.realm < REALM_RULES.length - 1) {
      this.realm += 1;
      this.subStage = 0;
      breakthrough = true;
      this.maxQi = this.realmRule.maxQi;
      this.qi = this.maxQi;
    }
    this.turnInStage = 0;
    this.phase = 'FIGHT';
    this.pendingLoot = [];
    this.lootPicked = false;
    this.justBrokeThrough = false;
    this.resetPilesAndDraw();
    return {
      advanced: true,
      breakthrough,
      newRealmName: breakthrough ? this.realmRule.name : undefined,
    };
  }
}
