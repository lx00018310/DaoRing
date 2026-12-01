import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { simulateBoardTick } from '../src/engine';
import {
  ALL_RECIPES,
  ALL_TREASURES,
  evaluateTreasures,
  findCraftableRecipesForCandidate,
} from '../src/battle/treasures';
import {
  generateOpponent,
  resolveFoeStrike,
  resolvePlayerStrike,
  simulateOpponentTurn,
} from '../src/battle/opponent';
import {
  buyExtraLootTreasure,
  buyLootCharmUpgrade,
  claimFreeLootTreasure,
  fleeAndRerollOpponent,
  getBattleState,
  proceedToNextStageAfterLoot,
  startNewRunState,
  startZhouTianPlayback,
  tickPlayback,
} from '../src/battle/state';
import { getStageRule } from '../src/battle/twelveStages';

describe('天材地宝双层组合引擎（宽标签羁绊 + 窄炼化配方）', () => {
  it('包含 12 件天材地宝与 4 组本命炼化配方，单件即生效且标签羁绊可叠加', () => {
    expect(ALL_TREASURES.length).toBe(12);
    expect(ALL_RECIPES.length).toBe(4);

    // 2 件剑标签（万年青竹 + 古剑剑骨）触发「剑意共鸣」2件套
    const ev = evaluateTreasures(['tr_bamboo', 'tr_sword_bone']);
    expect(ev.tagCounts['剑']).toBe(2);
    expect(ev.activeSynergies.some((s) => s.tag === '剑' && s.activeThreshold === 2)).toBe(true);
    // 单件 0.25 + 0.22 + 羁绊 0.35 = 0.82
    expect(ev.modifiers.swordFactorBonus).toBeCloseTo(0.82, 2);
  });

  it('集齐特定两件天材地宝自动炼化本命仙宝，且候选检测能提前高亮「可炼化」', () => {
    // 已有万年青竹，看到对手有庚金精魄 -> 提前标出可炼化「本命·青竹蜂云剑匣」
    const preview = findCraftableRecipesForCandidate(['tr_bamboo'], 'tr_gengjin');
    expect(preview.length).toBe(1);
    expect(preview[0].id).toBe('recipe_bamboo_sword_box');

    const forged = evaluateTreasures(['tr_bamboo', 'tr_gengjin']);
    expect(forged.forgedRecipes.some((r) => r.id === 'recipe_bamboo_sword_box')).toBe(true);
    expect((forged.modifiers.flatPowerMult ?? 1)).toBeGreaterThan(1.2);
  });

  it('天材地宝加成真正接入 simulateBoardTick 生效', () => {
    startNewRunState(() => 0.1);
    const board = [...getBattleState().board];
    board[0].slots[0] = createDao('dao_sword', 1, 's_tr');

    const baseRes = simulateBoardTick(board, () => 0.99, { fullCycleMode: true });
    const ev = evaluateTreasures(['tr_bamboo', 'tr_gengjin']);
    const boostedRes = simulateBoardTick(board, () => 0.99, {
      fullCycleMode: true,
      treasureMods: ev.modifiers,
    });
    expect(boostedRes.turnQiGenerated).toBeGreaterThan(baseRes.turnQiGenerated * 1.5);
  });
});

describe('对称高一环魔修生成与修为一体对波结算', () => {
  it('魔修永远领先玩家 1 环、持有真实天材地宝且共用仿真引擎', () => {
    const foe1 = generateOpponent(0, 1, () => 0.4);
    expect(foe1.unlockedRings).toBe(2);
    expect(foe1.treasures.length).toBe(1);
    expect(foe1.allDaos.length).toBeGreaterThanOrEqual(6);

    const foe5 = generateOpponent(4, 5, () => 0.5);
    expect(foe5.unlockedRings).toBe(6);
    expect(foe5.treasures.length).toBe(3);

    const turn = simulateOpponentTurn(foe5, () => 0.5);
    expect(turn.power).toBeGreaterThan(0);
  });

  it('先手按魔修实际损失吸纳修为，反攻使用当前修为计算扣减上限', () => {
    expect(resolvePlayerStrike(300, 200)).toMatchObject({ foeLoss: 200, playerGain: 70, foeDefeated: true });
    expect(resolvePlayerStrike(50, 200, 0.15)).toMatchObject({ foeLoss: 50, playerGain: 25, foeDefeated: false });
    expect(resolveFoeStrike(9999, 100)).toMatchObject({ playerLoss: 45, playerFallen: false });
  });

  it('神识遁走消耗修为重随魔修，且斩杀后可免费夺宝、压血加购并推进至下一关', () => {
    startNewRunState(() => 0.2);
    const st0 = getBattleState();
    const firstFoeId = st0.opponent.id;
    const beforeCult = st0.cultivation;

    const flee = fleeAndRerollOpponent(() => 0.7);
    expect(flee.ok).toBe(true);
    expect(getBattleState().cultivation).toBe(beforeCult - flee.cost);
    expect(getBattleState().opponent.id).not.toBe(firstFoeId);

    // 放强力阵盘确保一轮斩杀当前魔修
    const st = getBattleState();
    st.board[0].slots[0] = createDao('dao_gather', 5, 'g5');
    st.board[0].slots[1] = createDao('dao_crit', 5, 'c5');
    st.board[0].slots[2] = createDao('dao_chain', 5, 'ch5');
    st.board[0].slots[4] = createDao('dao_sword', 5, 'sw5');
    st.board[0].slots[6] = createDao('dao_burst', 5, 'bu5');

    startZhouTianPlayback(() => 0.1);
    let outcome = '';
    for (let i = 0; i < 80 && !outcome; i++) {
      tickPlayback(0.2, {
        onEmptyConduit: () => {},
        onBeat: () => {},
        onHudUpdate: () => {},
        onPlaybackComplete: (_qi, out) => {
          outcome = out;
        },
      });
    }
    expect(outcome).toBe('REWARD');
    const stRew = getBattleState();
    expect(stRew.pendingLoot).not.toBeNull();
    expect(proceedToNextStageAfterLoot()).toBeNull();
    expect(stRew.pendingLoot!.foeTreasureOptions).toEqual(stRew.opponent.treasures.filter((id) => !stRew.treasures.includes(id)));
    expect(buyExtraLootTreasure('tr_bamboo').ok).toBe(false);

    const freeTrId = stRew.pendingLoot!.foeTreasureOptions[0] ?? null;
    const handBefore = stRew.hand.length;
    const claimRes = claimFreeLootTreasure(freeTrId);
    expect(claimRes.ok).toBe(true);
    expect(claimRes.daosAdded).toBeGreaterThanOrEqual(4);
    expect(getBattleState().hand.length).toBe(handBefore + claimRes.daosAdded);
    expect(claimFreeLootTreasure(freeTrId).ok).toBe(false);
    expect(buyExtraLootTreasure('not_a_treasure').ok).toBe(false);

    // 尝试修为加购「灵火淬炼」（若修为足够应扣减修为且始终保留 >= 1）
    const cultBeforeShop = getBattleState().cultivation;
    const upgRes = buyLootCharmUpgrade();
    if (cultBeforeShop > stRew.pendingLoot!.charmUpgradePrice) {
      expect(upgRes.ok).toBe(true);
      expect(getBattleState().cultivation).toBeGreaterThanOrEqual(1);
    }

    const nr = proceedToNextStageAfterLoot(() => 0.4);
    expect(nr?.stageIndex).toBe(1);
    expect(proceedToNextStageAfterLoot()).toBeNull();
    expect(getBattleState().opponent.unlockedRings).toBe(3); // 玩家 2 环 -> 魔修 3 环
  });

  it('顺序攻击流程：周天期间实时攻击值递增，玩家先攻若未斩杀则魔修再反攻，若已斩杀则跳过魔修反攻', () => {
    // 场景 A：玩家弱输出，魔修存活 -> 严格顺序 PLAYER_CLIMAX -> PLAYER_SALVO -> FOE_CLIMAX -> FOE_SALVO
    startNewRunState(() => 0.3);
    const stA = getBattleState();
    stA.board[0].slots[0] = createDao('dao_gather', 1, 'g_seq');
    stA.board[0].slots[2] = createDao('dao_burst', 1, 'b_seq');

    startZhouTianPlayback(() => 0.99);
    const orderA: string[] = [];
    const liveValues: number[] = [];
    let doneA = false;
    for (let i = 0; i < 100 && !doneA; i++) {
      tickPlayback(0.2, {
        onEmptyConduit: () => {},
        onBeat: () => {},
        onLiveAttackUpdate: (val) => liveValues.push(val),
        onPlayerClimaxStart: () => orderA.push('PLAYER_CLIMAX'),
        onPlayerSalvoFire: () => orderA.push('PLAYER_SALVO'),
        onFoeClimaxStart: () => orderA.push('FOE_CLIMAX'),
        onFoeSalvoFire: () => orderA.push('FOE_SALVO'),
        onHudUpdate: () => {},
        onPlaybackComplete: () => { doneA = true; },
      });
    }
    expect(doneA).toBe(true);
    expect(liveValues.length).toBeGreaterThanOrEqual(2);
    expect(liveValues[0]).toBe(0);
    expect(liveValues).toEqual([...liveValues].sort((a, b) => a - b));
    expect(liveValues[liveValues.length - 1]).toBe(getBattleState().lastTurnSummary?.totalQi);
    expect(orderA.slice(0, 2)).toEqual(['PLAYER_CLIMAX', 'PLAYER_SALVO']);
    if (getBattleState().opponent.cultivation > 0) {
      expect(orderA).toEqual(['PLAYER_CLIMAX', 'PLAYER_SALVO', 'FOE_CLIMAX', 'FOE_SALVO']);
    }
  });

  it('魔修只携带重复宝物时仍可领取真实道韵并推进，不能购买不存在的遗宝', () => {
    startNewRunState(() => 0.2);
    const st = getBattleState();
    st.opponent.treasures = [...st.treasures];
    st.board[0].slots[0] = createDao('dao_gather', 5, 'duplicate_gather');
    st.board[0].slots[1] = createDao('dao_sword', 5, 'duplicate_sword');
    startZhouTianPlayback(() => 0.99);
    for (let frame = 0; frame < 100 && getBattleState().playback; frame++) {
      tickPlayback(0.2, {
        onEmptyConduit() {},
        onBeat() {},
        onHudUpdate() {},
        onPlaybackComplete() {},
      }, () => 0.5);
    }
    const reward = getBattleState().pendingLoot!;
    expect(reward.foeTreasureOptions).toEqual([]);
    expect(claimFreeLootTreasure(st.treasures[0]).ok).toBe(false);
    expect(claimFreeLootTreasure(null)).toMatchObject({ ok: true, daosAdded: reward.freeDaos.length });
    expect(buyExtraLootTreasure(st.treasures[0]).ok).toBe(false);
    expect(proceedToNextStageAfterLoot(() => 0.5)?.stageIndex).toBe(1);
  });

  it('对手估威与相同随机序列实战一致，首关与末关分别进入配置区间', () => {
    const f1 = generateOpponent(0, 1, () => 0.5);
    expect(f1.estimatedPower).toBeGreaterThanOrEqual(225);
    expect(f1.maxCultivation).toBeLessThanOrEqual(432);

    const f12 = generateOpponent(11, 12, () => 0.5);
    const sim12 = simulateOpponentTurn(f12, () => 0.2);
    expect(f12.unlockedRings).toBe(12);
    expect(f12.estimatedPower).toBeGreaterThanOrEqual(getStageRule(11).foePowerTarget * 0.75);
    expect(simulateOpponentTurn(f12, () => 0.48).power).toBe(f12.estimatedPower);
    expect(sim12.power).toBeLessThanOrEqual(Math.round(f12.estimatedPower * 1.4));
    expect(f12.maxCultivation).toBeLessThanOrEqual(5500000);
  });
});
