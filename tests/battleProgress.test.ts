import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { createDefaultKarmaProfile, loadKarmaProfile, saveKarmaProfile } from '../src/storage';
import { formatQi } from '../src/battle/daoVisual';
import {
  equipBattleRelic,
  getBattleState,
  jumpToStageState,
  rollBreakthroughRelics,
  settleCurrentRunKarma,
  advanceStageAfterUpgrades,
  advanceStageWithPack,
  consumeRewardReroll,
  getStageRewardPacks,
  quickFillActiveRing,
  startNewRunState,
  startZhouTianPlayback,
  tickPlayback,
} from '../src/battle/state';

describe('Phase 1 — 数值膨胀、连携账本与功德天赋灵宝接入', () => {
  it('formatQi 支持万 / 亿 / 十亿 / 万亿量级缩写且不产生 NaN', () => {
    expect(formatQi(9500)).toBe('9500');
    expect(formatQi(12500)).toBe('1.3万');
    expect(formatQi(3.2e8)).toBe('3.2亿');
    expect(formatQi(1.2e9)).toBe('12亿');
    expect(formatQi(2.5e12)).toBe('2.5万亿');
    expect(formatQi(Number.NaN)).toBe('0');
  });

  it('天赋加成在 startNewRunState 开局正确生效（初始真气 + 初始手牌数）', () => {
    const profile = createDefaultKarmaProfile();
    profile.unlockedTalents = { talent_qi_foundation: 2, talent_hand_capacity: 1 };
    saveKarmaProfile(profile);

    startNewRunState(() => 0.3);
    const st = getBattleState();
    // 真气底蕴 Lv2 = +60 真气，袖里乾坤 Lv1 = +1 手牌
    expect(st.maxQi).toBe(150);
    expect(st.qi).toBe(150);
    expect(st.hand.length).toBe(7);

    saveKarmaProfile(createDefaultKarmaProfile());
  });

  it('灵宝装备后真正传入 simulateBoardTick 生效，且总修为累计不清零 + 账本完整记录', () => {
    saveKarmaProfile(createDefaultKarmaProfile());
    startNewRunState(() => 0.4);
    const st0 = getBattleState();
    // 放 聚灵 + 灵爆 到第 1 环
    st0.board[0].slots[0] = createDao('dao_gather', 1, 'g1');
    st0.board[0].slots[2] = createDao('dao_burst', 1, 'b1');

    // 先跑一次无灵宝
    const pb1 = startZhouTianPlayback(() => 0.99)!;
    const baseQiNoRelic = pb1.timeline.totalQi;
    expect(baseQiNoRelic).toBeGreaterThan(0);

    // 推进到本回合结束，验证 totalCultivation 累加与 ledger 记录
    let finished = false;
    for (let i = 0; i < 60 && !finished; i++) {
      tickPlayback(0.2, {
        onEmptyConduit: () => {},
        onBeat: () => {},
        onHudUpdate: () => {},
        onPlaybackComplete: () => {
          finished = true;
        },
      });
    }
    expect(finished).toBe(true);
    expect(getBattleState().totalCultivation).toBe(baseQiNoRelic);
    expect(getBattleState().ledger.length).toBeGreaterThanOrEqual(2);

    // 突破大境界（如第 4 关金丹）抽取灵宝并装备，验证真正传入引擎产生数值差异
    const picks = rollBreakthroughRelics(3, () => 0.2);
    expect(picks.length).toBe(3);
    expect(equipBattleRelic('relic_elixir')).toBe(true);
    expect(getBattleState().relics).toContain('relic_elixir');

    // 再开一回合，验证总修为继续累加不清零且受灵宝倍率加成
    startNewRunState(() => 0.4);
    equipBattleRelic('relic_elixir');
    getBattleState().board[0].slots[0] = createDao('dao_gather', 1, 'g2');
    getBattleState().board[0].slots[2] = createDao('dao_burst', 1, 'b2');
    const pb2 = startZhouTianPlayback(() => 0.99)!;
    expect(pb2.timeline.totalQi).toBeGreaterThan(baseQiNoRelic);
  });

  it('单局结束功德结算正确写入本地存档', () => {
    saveKarmaProfile(createDefaultKarmaProfile());
    startNewRunState(() => 0.5);
    const res = settleCurrentRunKarma(true);
    expect(res.karmaGained).toBeGreaterThanOrEqual(100);
    expect(loadKarmaProfile().totalKarma).toBe(res.karmaGained);
    expect(loadKarmaProfile().victories).toBe(1);
    saveKarmaProfile(createDefaultKarmaProfile());
  });

  it('跳关预览隔离本局进度，飞升或陨落均不写入功德，重修恢复常规结算', () => {
    const profile = createDefaultKarmaProfile();
    profile.totalKarma = 24;
    saveKarmaProfile(profile);
    startNewRunState(() => 0.4);
    equipBattleRelic('relic_elixir');
    startZhouTianPlayback(() => 0.99);
    expect(getBattleState().runStats.turnsPlayed).toBe(1);

    jumpToStageState(11);
    expect(getBattleState()).toMatchObject({
      stageIndex: 11, isStagePreview: true, runStats: { turnsPlayed: 0 }, relics: [], playback: null,
    });
    expect(settleCurrentRunKarma(true).karmaGained).toBe(0);
    expect(loadKarmaProfile()).toEqual(profile);

    jumpToStageState(0);
    expect(getBattleState().isStagePreview).toBe(true);
    expect(settleCurrentRunKarma(false).karmaGained).toBe(0);
    expect(loadKarmaProfile()).toEqual(profile);

    startNewRunState(() => 0.4);
    expect(getBattleState().isStagePreview).toBe(false);
    expect(settleCurrentRunKarma(false).karmaGained).toBeGreaterThan(0);
    expect(loadKarmaProfile().totalRuns).toBe(1);
    saveKarmaProfile(createDefaultKarmaProfile());
  });
});

describe('过关道韵升阶并发放新道韵', () => {
  it('选择 1 功能 + 1 攻击后，原有道韵升阶且手牌必新增 2 枚升阶后的道韵', () => {
    startNewRunState(() => 0.1);
    const beforeHand = getBattleState().hand.length;
    advanceStageAfterUpgrades('dao_gather', 'dao_sword');
    const st = getBattleState();
    expect(st.stageIndex).toBe(1);
    expect(st.hand.length).toBe(beforeHand + 2);
    const gathers = st.hand.filter((c) => c.configId === 'dao_gather');
    const swords = st.hand.filter((c) => c.configId === 'dao_sword');
    expect(gathers.length).toBeGreaterThanOrEqual(2);
    expect(gathers.every((c) => c.level === 2)).toBe(true);
    expect(swords.length).toBeGreaterThanOrEqual(2);
    expect(swords.every((c) => c.level === 2)).toBe(true);
  });
});

describe('主动技能蓄势暂存、漫画高潮齐射与道途秘匣奖励', () => {
  it('主动技能在周天运转期间暂存，运转结束后进入漫画高潮并一次性多发齐射', () => {
    startNewRunState(() => 0.2);
    const st = getBattleState();
    st.board[0].slots[0] = createDao('dao_gather', 1, 'g_salvo');
    st.board[0].slots[2] = createDao('dao_sword', 1, 's_salvo');
    st.board[0].slots[5] = createDao('dao_burst', 1, 'b_salvo');

    const pb = startZhouTianPlayback(() => 0.99)!;
    const expectedTotal = pb.timeline.totalQi;
    expect(expectedTotal).toBeGreaterThan(0);

    let bufferedCalls = 0;
    let climaxAttacks = 0;
    let salvoAttacks = 0;
    let salvoTotal = 0;
    let finished = false;

    for (let i = 0; i < 80 && !finished; i++) {
      tickPlayback(0.2, {
        onEmptyConduit: () => {},
        onBeat: () => {},
        onAttackBuffered: () => { bufferedCalls += 1; },
        onPlayerClimaxStart: (attacks) => { climaxAttacks = attacks.length; },
        onPlayerSalvoFire: (attacks, totalQi) => {
          salvoAttacks = attacks.length;
          salvoTotal = totalQi;
        },
        onHudUpdate: () => {},
        onPlaybackComplete: () => { finished = true; },
      });
    }

    expect(finished).toBe(true);
    expect(bufferedCalls).toBe(2);
    expect(climaxAttacks).toBe(2);
    expect(salvoAttacks).toBe(2);
    expect(salvoTotal).toBe(expectedTotal);
  });

  it('道途秘匣三选一每次入囊 5 枚道韵 + 同道升阶，支持重掷与一键速布新环', () => {
    startNewRunState(() => 0.3);
    const beforeHand = getBattleState().hand.length;
    const packs = getStageRewardPacks(() => 0.2);
    expect(packs.length).toBe(3);
    expect(packs[0].daos.length).toBe(5);

    expect(consumeRewardReroll()).toBe(true);
    expect(consumeRewardReroll()).toBe(false);

    const res = advanceStageWithPack(packs[0]);
    expect(res.addedCount).toBe(5);
    expect(getBattleState().stageIndex).toBe(1);
    expect(getBattleState().hand.length).toBe(beforeHand + 5);

    const placed = quickFillActiveRing();
    expect(placed).toBeGreaterThanOrEqual(9);
  });
});
