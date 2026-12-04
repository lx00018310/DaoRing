// ============================================================
// 对称高一环魔修生成器 & 修为对波结算器
// 魔修与玩家共享完全相同的 simulateBoardTick + evaluateTreasures 引擎：
//   - 永远领先玩家 1 环（上限 12 环）
//   - 槽位填充 55%～65%（半随机/存在布阵瑕疵，留出玩家越阶反杀空间）
//   - 携带真实天材地宝，战败后玩家可直接「杀人夺宝」
// ============================================================
import { createDao } from '../config';
import { simulateBoardTick } from '../engine';
import type { DaoRhyme, DaoSuit, RingTrack } from '../types';
import { FOE_CUTIN_STYLE, type FoeArt } from './foes';
import { activeRunRings, createRunRings, stackedStageRule } from './stackedRings';
import { createDaoDeck, daoArtPower, drawDaoHand, elementMatchup, type DaoArt, type DaoDeckState } from './daoDeck';
import { traceDaoNetwork, type DaoNetworkTrace } from './daoNetwork';
import {
  ALL_RECIPES,
  ALL_TREASURE_IDS,
  evaluateTreasures,
  type TreasureEvaluation,
} from './treasures';
import {
  SLOTS_PER_RING,
  TOTAL_STAGES,
  createTwelveRingBoard,
  getStageRule,
  nextStageUid,
} from './twelveStages';

export interface OpponentProfile {
  id: string;
  name: string;
  foeArt: FoeArt;
  foeHue: number;
  skillName: string;
  unlockedRings: number;
  board: RingTrack[];
  treasures: string[];
  evaluation: TreasureEvaluation;
  cultivation: number;
  maxCultivation: number;
  estimatedPower: number;
  powerScale: number;
  isHighRollBoss: boolean;
  allDaos: DaoRhyme[];
  stacked?: { deck: DaoDeckState; trace: DaoNetworkTrace; intent: DaoArt; intent2: DaoArt };
}

export interface OpponentTurnSim {
  power: number;
  skillName: string;
  attackCount: number;
  critCount: number;
  splitCount: number;
  jumpCount: number;
  attackKinds: ('sword' | 'burst')[];
  evaluation: TreasureEvaluation;
}

export interface PlayerStrikeResult {
  playerPower: number;
  foeLoss: number;
  playerGain: number;
  drainRatio: number;
  foeDefeated: boolean;
}

export interface FoeStrikeResult {
  foePower: number;
  playerLoss: number;
  playerFallen: boolean;
}

export interface ClashResult {
  winner: 'player' | 'foe';
  playerPower: number;
  foePower: number;
  foeLoss: number;
  playerGain: number;
  playerLoss: number;
  drainRatio: number;
  foeDefeated: boolean;
  playerFallen: boolean;
}

const FOE_POOL_OFFENSIVE = ['dao_sword', 'dao_burst'] as const;
const FOE_POOL_FUNC = ['dao_gather', 'dao_crit', 'dao_chain', 'dao_jump', 'dao_resonance', 'dao_reverse'] as const;

const HIGH_ROLL_TITLES = ['天骄魔修', '绝世魔头', '劫煞散修', '玄冥真传'] as const;

function pickOne<T>(arr: readonly T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 生成一名真实对称魔修：领先玩家 1 环，55%~65% 有瑕疵排布，携带 1~3 件天材地宝 */
export function generateOpponent(
  stageIndex: number,
  playerUnlockedRings: number,
  rng: () => number = Math.random,
): OpponentProfile {
  const rule = getStageRule(stageIndex);
  const unlockedRings = Math.min(TOTAL_STAGES, Math.max(2, playerUnlockedRings + 1));
  const board = createTwelveRingBoard(unlockedRings);
  const allDaos: DaoRhyme[] = [];

  const baseLv = Math.min(5, 1 + Math.floor(rule.realmIndex * 0.72));
  // 对手高一环，但只填 55%~65% 槽位且排布半随机（留出玩家靠阵法理解越阶反杀的空间）
  const fillRatio = 0.55 + rng() * 0.1;

  for (let r = 0; r < unlockedRings; r++) {
    const isOuter = r === unlockedRings - 1;
    // 最外新环“破境未稳”，填充略稀（约 4~5 个道韵），防前期指数秒杀
    const ringFill = isOuter ? Math.max(3, Math.round(SLOTS_PER_RING * 0.45)) : Math.round(SLOTS_PER_RING * fillRatio);
    const slotIndices = shuffle(
      Array.from({ length: SLOTS_PER_RING }, (_, i) => i),
      rng,
    ).slice(0, ringFill);

    let hasAttackInRing = false;
    let hasSplitInRing = false;
    slotIndices.forEach((sIdx, i) => {
      let configId: string;
      if (!hasAttackInRing && (i === slotIndices.length - 1 || rng() < 0.28)) {
        configId = pickOne(FOE_POOL_OFFENSIVE, rng);
        hasAttackInRing = true;
      } else {
        const funcChoices = hasSplitInRing
          ? FOE_POOL_FUNC.filter((id) => id !== 'dao_chain')
          : FOE_POOL_FUNC;
        configId = pickOne(funcChoices, rng);
        if (configId === 'dao_chain') hasSplitInRing = true;
      }
      const lv = Math.min(5, Math.max(1, baseLv + (rng() < 0.18 ? 1 : 0)));
      const dao = createDao(configId, lv, nextStageUid('foe_dao'));
      board[r].slots[sIdx] = dao;
      allDaos.push(dao);
    });
  }

  // 分配 1~3 件真实天材地宝；第 3 关起有 22% 概率随出“天胡魔头”（自带一套完整炼化配方）
  const treasureCount = stageIndex === 0 ? 1 : stageIndex <= 3 ? 2 : 3;
  const isHighRollBoss = stageIndex >= 2 && rng() < 0.22;
  let treasures: string[] = [];

  if (isHighRollBoss) {
    const rec = pickOne(ALL_RECIPES, rng);
    treasures = [...rec.ingredients];
    const rest = shuffle(
      ALL_TREASURE_IDS.filter((id) => !treasures.includes(id)),
      rng,
    );
    while (treasures.length < treasureCount && rest.length > 0) {
      treasures.push(rest.pop()!);
    }
  } else {
    treasures = shuffle(ALL_TREASURE_IDS, rng).slice(0, treasureCount);
  }

  const evaluation = evaluateTreasures(treasures);
  // 用完全相同的引擎试跑一次估算魔修威压
  const previewSim = simulateBoardTick(board, () => 0.48, {
    fullCycleMode: true,
    treasureMods: evaluation.modifiers,
  });
  // 保留阵盘强弱波动，避免单个随机阵盘把本关威压压低或抬高太多。
  const rawPower = Math.max(18, previewSim.turnQiGenerated);
  const targetRef = rule.foePowerTarget;
  const minBand = Math.round(targetRef * (isHighRollBoss ? 1.15 : 0.75));
  const maxBand = Math.round(targetRef * (isHighRollBoss ? 1.55 : 1.25));
  const clampedPower = Math.max(minBand, Math.min(maxBand, rawPower));
  const powerScale = clampedPower / rawPower;
  const estimatedPower = clampedPower;

  // 魔修修为（血条）约等于 1.1~1.5 轮基准威压，确保 1~2 回合紧凑分胜负
  const maxCultivation = Math.max(55, Math.round(estimatedPower * (stageIndex === 0 ? 1.15 : 1.4)));
  const style = FOE_CUTIN_STYLE[rule.foeArt];
  const displayName = isHighRollBoss
    ? `${rule.foeName} · 【${pickOne(HIGH_ROLL_TITLES, rng)}】`
    : rule.foeName;

  return {
    id: nextStageUid('foe'),
    name: displayName,
    foeArt: rule.foeArt,
    foeHue: rule.foeHue,
    skillName: evaluation.forgedRecipes[0]?.name ?? style.skill,
    unlockedRings,
    board,
    treasures,
    evaluation,
    cultivation: maxCultivation,
    maxCultivation,
    estimatedPower,
    powerScale,
    isHighRollBoss,
    allDaos,
  };
}

/** 魔修本回合用与玩家完全相同的引擎运转阵盘，算出真实对波威压 */
export function simulateOpponentTurn(
  opponent: OpponentProfile,
  rng: () => number = Math.random,
): OpponentTurnSim {
  const sim = simulateBoardTick(opponent.board, rng, {
    fullCycleMode: true,
    treasureMods: opponent.evaluation.modifiers,
  });
  const rawPower = Math.max(18, sim.turnQiGenerated);
  const scaled = Math.max(18, Math.round(rawPower * opponent.powerScale));
  const power = Math.min(Math.round(opponent.estimatedPower * 1.4), scaled);

  let critCount = 0;
  let splitCount = 0;
  let jumpCount = 0;
  const attackKinds: ('sword' | 'burst')[] = [];
  for (const entry of sim.logs) {
    if (entry.isCrit) critCount += 1;
    if (entry.action === 'CHAIN_SPLIT') splitCount += 1;
    if (entry.action === 'FORCE_JUMP' && entry.toRing !== undefined) jumpCount += 1;
    if (entry.action === 'RELEASE') {
      attackKinds.push(entry.configId === 'dao_sword' || entry.detail.includes('剑') ? 'sword' : 'burst');
    }
  }
  if (attackKinds.length === 0) attackKinds.push('burst');

  return {
    power,
    skillName: opponent.skillName,
    attackCount: Math.max(1, sim.releasedCount),
    critCount,
    splitCount,
    jumpCount,
    attackKinds,
    evaluation: opponent.evaluation,
  };
}

export function drawStackedOpponentIntent(opponent: OpponentProfile, rng: () => number): void {
  const formation = opponent.stacked!;
  drawDaoHand(formation.deck, 4, rng);
  const sorted = [...formation.deck.hand].sort((a, b) =>
    daoArtPower(b, null, formation.trace) - daoArtPower(a, null, formation.trace),
  );
  // 魔修确定性选出先手位 + 后手位（至少包含 1 张攻击道法，另一张从攻/守中择优）
  const firstAtk = sorted.find(c => c.role === 'attack') ?? sorted[0];
  const others = sorted.filter(c => c !== firstAtk);
  const second = others[0] ?? sorted[1] ?? firstAtk;
  // 按 50% 概率安排「先守后攻」或「先攻后守/双攻」，制造多样对位博弈
  if (second.role === 'defense' && rng() < 0.5) {
    formation.intent = second;
    formation.intent2 = firstAtk;
  } else {
    formation.intent = firstAtk;
    formation.intent2 = second;
  }
  opponent.skillName = `${formation.intent.name} → ${formation.intent2.name}`;
}

export function generateStackedOpponent(stage: number, rng: () => number): OpponentProfile {
  const rule = stackedStageRule(stage);
  const board = activeRunRings(createRunRings(rng), rule.unlockedRings);
  const trace = traceDaoNetwork(board);
  const deck = createDaoDeck(rng);
  const target = rule.foePowerTarget;
  const profile: OpponentProfile = {
    id: nextStageUid('foe'), name: rule.foeName, foeArt: rule.foeArt, foeHue: rule.foeHue,
    skillName: '', unlockedRings: board.length, board, treasures: [], evaluation: evaluateTreasures([]),
    cultivation: target, maxCultivation: target, estimatedPower: target, powerScale: 1, isHighRollBoss: false,
    allDaos: board.flatMap(r => r.slots.filter((n): n is DaoRhyme => n !== null)),
    stacked: { trace, deck, intent: deck.drawPile[0], intent2: deck.drawPile[1] ?? deck.drawPile[0] },
  };
  drawStackedOpponentIntent(profile, rng);
  return profile;
}

export function simulateStackedOpponentTurn(
  opponent: OpponentProfile,
  opposingSuit1: DaoSuit,
  opposingSuit2?: DaoSuit,
): OpponentTurnSim {
  const { trace, intent, intent2 } = opponent.stacked!;
  const p1 = daoArtPower(intent, opposingSuit1, trace);
  const p2 = daoArtPower(intent2, opposingSuit2 ?? opposingSuit1, trace);
  const totalAtk = (intent.role === 'attack' ? p1 : 0) + (intent2.role === 'attack' ? p2 : 0);
  return {
    power: Math.max(0, totalAtk),
    skillName: `${intent.name} → ${intent2.name}`,
    attackCount: Number(intent.role === 'attack') + Number(intent2.role === 'attack'),
    critCount: 0,
    splitCount: 0,
    jumpCount: 0,
    attackKinds: [intent.kind, intent2.kind],
    evaluation: opponent.evaluation,
  };
}

export interface SlotCarryOver {
  bonusPct: number;
  flatPower: number;
}

export interface DualSlotExchangeResult {
  damageToFoe: number;
  damageToPlayer: number;
  selfBurn: number;
  shieldGenerated: number;
  reflectedDamage: number;
  carryOut: SlotCarryOver;
  summary: string;
}

/**
 * 确定性单槽位同步对位结算（先手对先手 / 后手对后手）：
 * 支持 攻vs攻、守vs攻（化盾反震 / 蓄势渡气 / 借力吸敌 / 镜盾 / 轮回反伤）、攻vs守（破盾）、守vs守（双守渡气）。
 */
export function resolveDualSlotExchange(
  playerArt: DaoArt,
  foeArt: DaoArt,
  playerPower: number,
  foePower: number,
  playerTrace: DaoNetworkTrace,
  playerCult: number,
): DualSlotExchangeResult {
  const matchup = elementMatchup(playerArt, foeArt.suit);
  const branches = Math.max(0, playerTrace.paths.length - 1);
  const rewinds = playerTrace.rewindCount;
  let damageToFoe = 0;
  let damageToPlayer = 0;
  let selfBurn = 0;
  let shieldGenerated = 0;
  let reflectedDamage = 0;
  const carryOut: SlotCarryOver = { bonusPct: 0, flatPower: 0 };

  if (playerArt.form === 'apex_blood_burn') {
    selfBurn = Math.max(1, Math.round(playerCult * 0.12));
  }

  const piercesShield = playerArt.form === 'apex_blood_burn' || playerArt.form === 'apex_tribulation';

  if (playerArt.role === 'attack' && foeArt.role === 'attack') {
    damageToFoe = playerPower;
    damageToPlayer = foePower;
    if (matchup.invertedAbsorb) {
      const stolen = Math.round(foePower * 0.3);
      damageToFoe += stolen;
      damageToPlayer = Math.max(0, damageToPlayer - stolen);
    }
    return {
      damageToFoe,
      damageToPlayer,
      selfBurn,
      shieldGenerated,
      reflectedDamage,
      carryOut,
      summary: `攻对攻：我方「${playerArt.name}」造成 ${damageToFoe}，承受魔修「${foeArt.name}」${damageToPlayer}`,
    };
  }

  if (playerArt.role === 'attack' && foeArt.role === 'defense') {
    const blocked = piercesShield ? 0 : foePower;
    damageToFoe = Math.max(0, playerPower - blocked);
    // 若魔修防牌反震，且未被击穿，反震 35% 溢出盾
    if (!piercesShield && foePower > playerPower && foeArt.form === 'guard_reflect') {
      damageToPlayer = Math.round((foePower - playerPower) * 0.35);
    }
    return {
      damageToFoe,
      damageToPlayer,
      selfBurn,
      shieldGenerated,
      reflectedDamage,
      carryOut,
      summary: piercesShield
        ? `破盾直击：我方「${playerArt.name}」无视护盾造成 ${damageToFoe}`
        : `攻撞守：我方「${playerArt.name}」(${playerPower}) 击打敌盾(${foePower})，净伤 ${damageToFoe}`,
    };
  }

  if (playerArt.role === 'defense' && foeArt.role === 'attack') {
    let effFoePower = foePower;
    if (playerArt.form === 'apex_mirror_shield') {
      const reduction = Math.min(0.6, branches * 0.12);
      effFoePower = Math.round(effFoePower * (1 - reduction));
    }
    shieldGenerated = playerPower;
    const blocked = Math.min(shieldGenerated, effFoePower);
    const overflowShield = Math.max(0, shieldGenerated - effFoePower);
    damageToPlayer = Math.max(0, effFoePower - shieldGenerated);

    // 1. 化盾反震 / 镜花盾 / 镇海盾
    if (playerArt.form === 'guard_reflect') {
      const reflectRatio = 0.55 + rewinds * 0.2;
      reflectedDamage = Math.round(overflowShield * reflectRatio);
    } else if (playerArt.form === 'apex_mirror_shield') {
      reflectedDamage = Math.round(overflowShield * 0.3 + blocked * 0.2);
    } else if (playerArt.form === 'apex_abyss_guard') {
      reflectedDamage = Math.round(overflowShield * 0.5);
      carryOut.flatPower += Math.round(overflowShield * 0.5);
    } else if (playerArt.form === 'apex_rewind_shield' && damageToPlayer > 0) {
      // 护盾被击穿时触发强制回溯反伤
      reflectedDamage = Math.round(shieldGenerated * 0.65);
    } else if (playerArt.form === 'apex_borrow_force' && matchup.label === '克制') {
      reflectedDamage = Math.round(foePower * 0.55);
      carryOut.bonusPct += 25;
    }

    // 2. 蓄势渡气 / 太极化劲 / 残影续波 / 无极盾
    if (playerArt.form === 'guard_channel' || playerArt.form === 'apex_primordial_guard') {
      carryOut.bonusPct += Math.min(60, Math.round(playerTrace.totalFocus * 0.6) + branches * 10);
      carryOut.flatPower += Math.round(overflowShield * 0.45);
      if (matchup.label === '克制') carryOut.flatPower += Math.round(foePower * 0.3);
    } else if (playerArt.form === 'apex_taiji_guard') {
      carryOut.flatPower += blocked;
    } else if (playerArt.form === 'apex_echo_ward') {
      carryOut.bonusPct += Math.min(88, Math.max(1, branches) * 22);
    }

    damageToFoe = reflectedDamage;
    return {
      damageToFoe,
      damageToPlayer,
      selfBurn,
      shieldGenerated,
      reflectedDamage,
      carryOut,
      summary: `守接攻：我方「${playerArt.name}」化盾 ${shieldGenerated} 抵挡 ${blocked}${reflectedDamage > 0 ? ` · 反震 ${reflectedDamage}` : ''}${carryOut.flatPower > 0 || carryOut.bonusPct > 0 ? ` · 渡气后手` : ''}`,
    };
  }

  // 双守（守对守）：蓄势渡气到后手位
  shieldGenerated = playerPower;
  carryOut.bonusPct += Math.min(60, Math.round(playerTrace.totalFocus * 0.5) + branches * 12 + 15);
  carryOut.flatPower += Math.round(shieldGenerated * 0.35);
  return {
    damageToFoe: 0,
    damageToPlayer: 0,
    selfBurn,
    shieldGenerated,
    reflectedDamage: 0,
    carryOut,
    summary: `守对守：我方「${playerArt.name}」蓄势渡气，为后手注入 +${carryOut.bonusPct}% / +${carryOut.flatPower}`,
  };
}

export function resolveDaoDuel(
  playerPower: number, foePower: number, playerCult: number, foeCult: number,
): { playerStrike: PlayerStrikeResult; foeStrike: FoeStrikeResult } {
  const foeLoss = Math.min(foeCult, playerPower);
  const playerLoss = Math.min(playerCult, foePower);
  return {
    playerStrike: { playerPower, foeLoss, playerGain: 0, drainRatio: 0, foeDefeated: foeLoss === foeCult },
    foeStrike: { foePower, playerLoss, playerFallen: playerLoss === playerCult },
  };
}

/** 顺序结算第 1 段：玩家先攻魔修（扣减魔修修为，并炼化吸纳其中 35%~60% 归己） */
export function resolvePlayerStrike(
  playerPower: number,
  foeCult: number,
  drainRatioBonus = 0,
): PlayerStrikeResult {
  const drainRatio = Math.min(0.6, Math.max(0.2, 0.35 + drainRatioBonus));
  const foeLoss = Math.min(foeCult, Math.max(0, playerPower));
  const playerGain = Math.round(foeLoss * drainRatio);
  return {
    playerPower,
    foeLoss,
    playerGain,
    drainRatio,
    foeDefeated: foeCult - foeLoss <= 0,
  };
}

/** 顺序结算第 2 段：若魔修存活，魔修反攻玩家（单次最多扣玩家当前修为 45% 防一刀暴毙） */
export function resolveFoeStrike(
  foePower: number,
  playerCult: number,
): FoeStrikeResult {
  const safetyCap = Math.max(12, Math.round(playerCult * 0.45));
  const playerLoss = Math.min(playerCult, Math.min(Math.max(0, foePower), safetyCap));
  return {
    foePower,
    playerLoss,
    playerFallen: playerCult - playerLoss <= 0,
  };
}

/**
 * 统一修为对波结算（纯函数）：
 * - 我方威压 >= 魔修威压：敌方扣差值修为（保底至少扣我方威压 28%），我方炼化吸纳其中 drainRatio（默认 35%，最高 60%）
 * - 我方威压 < 魔修威压：我方扣差值修为（单次最多扣当前修为 45%，防遇天胡魔头一击满血暴毙）
 */
export function resolveCultivationClash(
  playerPower: number,
  foePower: number,
  playerCult: number,
  foeCult: number,
  drainRatioBonus = 0,
): ClashResult {
  const drainRatio = Math.min(0.6, Math.max(0.2, 0.35 + drainRatioBonus));
  if (playerPower >= foePower) {
    const netDamage = playerPower > 0 ? Math.max(Math.round(playerPower * 0.28), playerPower - foePower) : 0;
    const foeLoss = Math.min(foeCult, netDamage);
    const playerGain = Math.round(foeLoss * drainRatio);
    return {
      winner: 'player',
      playerPower,
      foePower,
      foeLoss,
      playerGain,
      playerLoss: 0,
      drainRatio,
      foeDefeated: foeCult - foeLoss <= 0,
      playerFallen: false,
    };
  }

  const rawDiff = foePower - playerPower;
  const safetyCap = Math.max(12, Math.round(playerCult * 0.45));
  const playerLoss = Math.min(playerCult, Math.min(rawDiff, safetyCap));
  return {
    winner: 'foe',
    playerPower,
    foePower,
    foeLoss: 0,
    playerGain: 0,
    playerLoss,
    drainRatio,
    foeDefeated: false,
    playerFallen: playerCult - playerLoss <= 0,
  };
}
