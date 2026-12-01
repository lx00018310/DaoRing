// ============================================================
// DaoRing · 五重进阶十二关核心规则（纯逻辑，可独立单测）
// 境界与关卡结构（一环即一关，每环 9 个道韵位，共 12 关）：
//   1. 炼气期（第 1 关）：1 环（9 位）
//   2. 筑基期（第 2–3 关）：炼气 1 环 + 筑基 2 环 = 3 环（共 27 位）
//   3. 金丹期（第 4–6 关）：前 3 环凝聚为「金丹」（不可更改）+ 3 环（共 27 位）
//   4. 元婴期（第 7–9 关）：前 6 环凝聚为「元婴」（不可更改）+ 3 环（共 27 位）
//   5. 化神期（第 10–12 关）：前 9 环凝聚为「神念」（不可更改）+ 3 环（共 27 位）
// 通关第 12 关即成仙，真气耗尽即陨落。
// ============================================================
import { createDao } from '../config';
import type { DaoRhyme, RingTrack } from '../types';
import { FOE_ART_FILES, type FoeArt } from './foes';

export const SLOTS_PER_RING = 9;
export const TOTAL_STAGES = 12;

export type CoreStageName = '金丹' | '元婴' | '神念';

export interface StageRule {
  /** 0-based (0..11)，对应第 1 关 ～ 第 12 关 */
  stageIndex: number;
  stageNumber: number;
  realmIndex: number;
  realmName: string;
  stageTitle: string;
  /** 本关已解锁的总环数（一环即一关 = stageNumber） */
  unlockedRings: number;
  /** 凝聚锁定为内丹核心的环数（0 / 3 / 6 / 9），这些环不可再修改 */
  lockedRings: number;
  /** 凝聚核心名称（第 4 关起为 金丹 / 元婴 / 神念） */
  coreName: CoreStageName | null;
  /** 视窗内当前可布阵的活跃环数（1 / 2 / 3），对应 9 / 18 / 27 个活跃道韵位 */
  activeRingCount: number;
  /** 用于校准本关魔修威压和修为 */
  foePowerTarget: number;
  /** 本关每轮运阵的基础修为消耗 */
  turnCost: number;
  /** 本关魔修名与立绘 */
  foeName: string;
  foeArt: FoeArt;
  foeHue: number;
  /** 本关刚踏入新大境界时的凝聚提示 */
  condenseNotice: string | null;
}

export const TWELVE_STAGES: readonly StageRule[] = [
  // 第一层：炼气（1 环 = 9 位）
  {
    stageIndex: 0, stageNumber: 1, realmIndex: 0, realmName: '炼气期', stageTitle: '炼气 · 一环开脉',
    unlockedRings: 1, lockedRings: 0, coreName: null, activeRingCount: 1,
    foePowerTarget: 300, turnCost: 6, foeName: '血魂宗 · 外门弟子', foeArt: 'elder', foeHue: 0,
    condenseNotice: null,
  },
  // 第二层：筑基（炼气 + 2 环 = 共 3 环 27 位）
  {
    stageIndex: 1, stageNumber: 2, realmIndex: 1, realmName: '筑基期', stageTitle: '筑基 · 二环筑道',
    unlockedRings: 2, lockedRings: 0, coreName: null, activeRingCount: 2,
    foePowerTarget: 500, turnCost: 8, foeName: '血魂宗 · 执事长老', foeArt: 'elder', foeHue: 18,
    condenseNotice: '踏入筑基期！在炼气环外再展新环（当前 2 环 18 位）',
  },
  {
    stageIndex: 2, stageNumber: 3, realmIndex: 1, realmName: '筑基期', stageTitle: '筑基 · 三环圆满',
    unlockedRings: 3, lockedRings: 0, coreName: null, activeRingCount: 3,
    foePowerTarget: 1400, turnCost: 10, foeName: '阴尸谷 · 赶尸护法', foeArt: 'corpse', foeHue: 0,
    condenseNotice: null,
  },
  // 第三层：金丹（前 3 环筑基凝聚为「金丹」不可更改 + 3 环 = 27 位）
  {
    stageIndex: 3, stageNumber: 4, realmIndex: 2, realmName: '金丹期', stageTitle: '金丹 · 初结一环',
    unlockedRings: 4, lockedRings: 3, coreName: '金丹', activeRingCount: 1,
    foePowerTarget: 4500, turnCost: 13, foeName: '阴尸谷 · 炼尸堂主', foeArt: 'corpse', foeHue: -22,
    condenseNotice: '筑基三环已凝聚为「金丹」（不可更改），持续供能并开启金丹新环！',
  },
  {
    stageIndex: 4, stageNumber: 5, realmIndex: 2, realmName: '金丹期', stageTitle: '金丹 · 二环蕴丹',
    unlockedRings: 5, lockedRings: 3, coreName: '金丹', activeRingCount: 2,
    foePowerTarget: 15000, turnCost: 16, foeName: '赤魇魔宫 · 魔将', foeArt: 'lord', foeHue: 0,
    condenseNotice: null,
  },
  {
    stageIndex: 5, stageNumber: 6, realmIndex: 2, realmName: '金丹期', stageTitle: '金丹 · 三环大成',
    unlockedRings: 6, lockedRings: 3, coreName: '金丹', activeRingCount: 3,
    foePowerTarget: 45000, turnCost: 19, foeName: '赤魇魔宫 · 炎魔尊者', foeArt: 'lord', foeHue: 24,
    condenseNotice: null,
  },
  // 第四层：元婴（前 6 环金丹凝聚为「元婴」不可更改 + 3 环 = 27 位）
  {
    stageIndex: 6, stageNumber: 7, realmIndex: 3, realmName: '元婴期', stageTitle: '元婴 · 初生一环',
    unlockedRings: 7, lockedRings: 6, coreName: '元婴', activeRingCount: 1,
    foePowerTarget: 100000, turnCost: 23, foeName: '白骨冥渊 · 骨魔卫', foeArt: 'bone', foeHue: 0,
    condenseNotice: '金丹六环已凝聚为「元婴」（不可更改），元婴镇中开启新环！',
  },
  {
    stageIndex: 7, stageNumber: 8, realmIndex: 3, realmName: '元婴期', stageTitle: '元婴 · 二环出窍',
    unlockedRings: 8, lockedRings: 6, coreName: '元婴', activeRingCount: 2,
    foePowerTarget: 210000, turnCost: 27, foeName: '白骨冥渊 · 万骨老祖', foeArt: 'bone', foeHue: -18,
    condenseNotice: null,
  },
  {
    stageIndex: 8, stageNumber: 9, realmIndex: 3, realmName: '元婴期', stageTitle: '元婴 · 三环圆满',
    unlockedRings: 9, lockedRings: 6, coreName: '元婴', activeRingCount: 3,
    foePowerTarget: 420000, turnCost: 31, foeName: '幽冥魔君 · 化身', foeArt: 'bone', foeHue: 28,
    condenseNotice: null,
  },
  // 第五层：化神（前 9 环元婴凝聚为「神念」不可更改 + 3 环 = 27 位）
  {
    stageIndex: 9, stageNumber: 10, realmIndex: 4, realmName: '化神期', stageTitle: '化神 · 神念一环',
    unlockedRings: 10, lockedRings: 9, coreName: '神念', activeRingCount: 1,
    foePowerTarget: 850000, turnCost: 36, foeName: '域外天魔 · 劫使', foeArt: 'god', foeHue: -16,
    condenseNotice: '元婴九环已凝聚为「神念」（不可更改），神念御阵踏入化神！',
  },
  {
    stageIndex: 10, stageNumber: 11, realmIndex: 4, realmName: '化神期', stageTitle: '化神 · 二环通天',
    unlockedRings: 11, lockedRings: 9, coreName: '神念', activeRingCount: 2,
    foePowerTarget: 1500000, turnCost: 42, foeName: '域外天魔 · 灭世魔尊', foeArt: 'god', foeHue: 12,
    condenseNotice: null,
  },
  {
    stageIndex: 11, stageNumber: 12, realmIndex: 4, realmName: '化神期', stageTitle: '化神 · 三环问仙',
    unlockedRings: 12, lockedRings: 9, coreName: '神念', activeRingCount: 3,
    foePowerTarget: 2500000, turnCost: 48, foeName: '天劫古魔 · 终末法相', foeArt: 'god', foeHue: 0,
    condenseNotice: null,
  },
];

export function getStageRule(stageIndex: number): StageRule {
  return TWELVE_STAGES[Math.max(0, Math.min(TWELVE_STAGES.length - 1, stageIndex))];
}

export function isRingLocked(stageIndex: number, ringIdx: number): boolean {
  return ringIdx < getStageRule(stageIndex).lockedRings;
}

export function createTwelveRingBoard(unlockedRings: number): RingTrack[] {
  return Array.from({ length: TOTAL_STAGES }, (_, idx) => ({
    ringIdx: idx,
    maxSlots: SLOTS_PER_RING,
    unlocked: idx < unlockedRings,
    slots: Array.from({ length: SLOTS_PER_RING }, () => null),
  }));
}

export interface RewardChoice {
  id: string;
  title: string;
  desc: string;
  daos: DaoRhyme[];
  qiHeal: number;
}

let rewardUidSeq = 1;
export function nextStageUid(prefix: string): string {
  rewardUidSeq += 1;
  return `${prefix}_${rewardUidSeq}`;
}

export function createOpeningHand(): DaoRhyme[] {
  const specs: [string, number][] = [
    ['dao_gather', 1],
    ['dao_chain', 1],
    ['dao_crit', 1],
    ['dao_sword', 1],
    ['dao_burst', 1],
    ['dao_jump', 1],
  ];
  return specs.map(([id, lv]) => createDao(id, lv, nextStageUid('open')));
}

export function generateStageRewards(stageIndex: number, rng: () => number): RewardChoice[] {
  const rule = getStageRule(stageIndex);
  const baseLv = Math.min(5, 1 + Math.floor(rule.realmIndex * 0.85));
  const hiLv = Math.min(5, baseLv + 1);
  const pickLv = () => (rng() < 0.32 ? hiLv : baseLv);
  const healBase = 45 + rule.realmIndex * 35;

  const packs: { title: string; desc: string; ids: string[]; heal: number }[] = [
    { title: '青竹剑匣', desc: '强化剑气分光与升维跃迁', ids: ['dao_sword', 'dao_chain', 'dao_jump'], heal: healBase },
    { title: '太虚聚灵囊', desc: '厚积基础真气与周天共振', ids: ['dao_gather', 'dao_gather', 'dao_resonance'], heal: healBase + 25 },
    { title: '极境劫雷简', desc: '锋芒暴击搭配灵爆爆发', ids: ['dao_crit', 'dao_burst', 'dao_reverse'], heal: healBase + 10 },
  ];

  return packs.map((p, i) => ({
    id: nextStageUid(`rew_${i}`),
    title: p.title,
    desc: p.desc,
    daos: p.ids.map((id) => createDao(id, pickLv(), nextStageUid('loot'))),
    qiHeal: p.heal,
  }));
}

export function getFoeArtPath(art: FoeArt): string {
  return `assets/battle/${FOE_ART_FILES[art]}`;
}
