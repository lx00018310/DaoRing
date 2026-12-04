import { describe, expect, it } from 'vitest';
import { DAO_SUITS } from '../src/battle/daoDeck';
import {
  advanceStackedAfterReward,
  applyFoeCounterDamage,
  claimStackedReward,
  getBattleState,
  jumpToStageState,
  placeSelectedOnSlot,
  recallSlotToHand,
  selectStackedArt,
  startNewRunState,
  startZhouTianPlayback,
  swapStackedSlots,
  tickPlayback,
  type PlaybackOutcome,
  type PlaybackTickCallbacks,
} from '../src/battle/state';
import { resolveDaoDuel } from '../src/battle/opponent';
import { createRunRings, judgePhysique } from '../src/battle/stackedRings';
import { createDao } from '../src/config';

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const rng = () => 0.32;

function settleRound(onDuelResolved?: PlaybackTickCallbacks['onDuelResolved']): PlaybackOutcome {
  let outcome: PlaybackOutcome | undefined;
  for (let frame = 0; frame < 420 && !outcome; frame++) {
    tickPlayback(
      0.25,
      {
        onEmptyConduit() {},
        onBeat() {},
        onHudUpdate() {},
        onDuelResolved,
        onPlaybackComplete(_power, result) {
          outcome = result;
        },
      },
      rng,
    );
  }
  expect(outcome).toBeDefined();
  return outcome!;
}

describe('108 眼固定阵盘双槽斗法 + 过关三选一 + 三阶物理对撞', () => {
  it('每局从 270 枚中抽取 108 枚，只有聚灵保留底值', () => {
    const rings = createRunRings(seeded(19));
    const runes = rings.flatMap(ring => ring.slots);
    expect(rings.map(ring => ring.slots.length)).toEqual(Array(12).fill(9));
    expect(new Set(runes.map(dao => dao?.uid)).size).toBe(108);
    expect(new Set(runes.map(dao => dao?.suit))).toEqual(new Set(DAO_SUITS));
    expect(createRunRings(seeded(19))).toEqual(rings);
    expect(createRunRings(seeded(31))).not.toEqual(rings);
  });

  it('六属性攻击值齐平时为普通4灵根，突出时按方差定级', () => {
    const slots = DAO_SUITS.map(suit => ({
      ...createDao('dao_gather', 1, 'test-gather'), suit, ringEffect: { kind: 'gather' as const, amount: 50 },
    }));
    const balanced = [{ ringIdx: 0, unlocked: true, maxSlots: 9, slots: [...slots, null, null, null] }];
    const result = judgePhysique(balanced);
    expect(result.variance).toBe(0);
    expect(result.label).toBe('普通4灵根');
    slots[0] = { ...slots[0], ringEffect: { kind: 'gather', amount: 300 } };
    const strong = judgePhysique([{ ...balanced[0], slots }]);
    expect(strong.label).toBe('天灵根');
    expect(strong.strong[0].suit).toBe('mountain');
  });

  it('必须从 4 张手牌选 2 张排入先手/后手位，打完后保留 2 张未出牌并补抽 2 张', () => {
    startNewRunState(seeded(19), 'stacked');
    const opening = getBattleState();
    const { deckState } = opening.stacked!;
    const foe = opening.opponent.stacked!;
    expect(foe.intent).toBeDefined();
    expect(foe.intent2).toBeDefined();
    expect(deckState.deck).toHaveLength(12);
    expect(deckState.hand).toHaveLength(4);
    expect(startZhouTianPlayback(rng)).toBeNull();

    // 只选 1 张不能启动周天
    expect(selectStackedArt(deckState.hand[0])).toBe(true);
    expect(startZhouTianPlayback(rng)).toBeNull();

    // 选第 2 张并支持互换先后手
    const first = deckState.hand[0];
    const second = deckState.hand[1];
    const kept = [deckState.hand[2], deckState.hand[3]];
    expect(selectStackedArt(second)).toBe(true);
    expect(swapStackedSlots()).toBe(true);
    expect(getBattleState().stacked!.selectedSlots).toEqual([second, first]);

    const pb = startZhouTianPlayback(rng)!;
    expect(pb).not.toBeNull();
    expect(pb.duel?.art).toBe(second);
    expect(pb.duel?.art2).toBe(first);

    expect(settleRound()).toBe('CONTINUE');
    const after = getBattleState();
    expect(after.stacked!.deckState.hand).toHaveLength(4);
    // 原本未打出的 2 张牌保留在手牌中
    expect(after.stacked!.deckState.hand.slice(0, 2)).toEqual(kept);
    expect(after.stacked!.selectedSlots).toEqual([null, null]);
    expect(after.stacked!.stageColliderUsed).toBe(false);
  });

  it('过关触发轻量 3 选 1 机缘（参悟新道法/炼化除牌/点化新环灵脉），且元婴逆变眼跨关卡持久生效', () => {
    startNewRunState(seeded(31), 'stacked');
    const opening = getBattleState().stacked!;
    expect(placeSelectedOnSlot({ ring: 0, slot: 0 }).ok).toBe(false);
    expect(recallSlotToHand({ ring: 0, slot: 0 })).toBeNull();

    // 跳至第 7 关（元婴期）测试每关首次攻击触发阴阳和合永久逆变
    jumpToStageState(6, seeded(31));
    const st7 = getBattleState();
    st7.opponent.cultivation = 1;
    const hand7 = st7.stacked!.deckState.hand;
    const atkCard = hand7.find(c => c.role === 'attack') ?? hand7[0];
    const otherCard = hand7.find(c => c !== atkCard) ?? hand7[1];
    selectStackedArt(atkCard);
    selectStackedArt(otherCard);
    const pb = startZhouTianPlayback(rng)!;
    expect(pb.duel?.collider?.jinDanTriggered).toBe(true);
    expect(pb.duel?.collider?.yuanYingCollision).not.toBeNull();
    expect(getBattleState().stacked!.mutatedNodes.size).toBe(1);
    expect(getBattleState().stacked!.yuanYingSlot).toBe(1);

    expect(settleRound()).toBe('REWARD');
    const rewardOpts = getBattleState().stacked!.rewardOptions!;
    expect(rewardOpts).toHaveLength(3);
    expect(rewardOpts.map(o => o.kind)).toEqual(['learn_art', 'purify_heal', 'awaken_eye']);

    // 选第 1 项参悟新道法进入第 8 关，验证永久逆变眼保留
    const prevDeckSize = getBattleState().stacked!.deckState.deck.length;
    expect(claimStackedReward('rew_learn_art', rng)?.stageNumber).toBe(8);
    const st8 = getBattleState();
    expect(st8.stacked!.deckState.deck.length).toBe(prevDeckSize + 1);
    expect(st8.stacked!.mutatedNodes.size).toBe(1);
    expect(st8.stacked!.stageColliderUsed).toBe(false);
    expect(st8.stacked!.physique).toBeDefined();
    expect(opening.physique).toBeDefined();
  });

  it('击倒魔修也要承受对方道法；双方同归于尽时陨落，第 12 关过关飞升', () => {
    const duel = resolveDaoDuel(100, 100, 10, 15);
    expect(duel.playerStrike).toMatchObject({ foeDefeated: true, foeLoss: 15 });
    expect(duel.foeStrike).toMatchObject({ playerFallen: true, playerLoss: 10 });

    startNewRunState(seeded(19), 'stacked');
    const finalBreath = getBattleState();
    finalBreath.opponent.cultivation = 1;
    applyFoeCounterDamage(finalBreath.qi - 1);
    const h = finalBreath.stacked!.deckState.hand;
    const atks = h.filter(c => c.role === 'attack');
    selectStackedArt(atks[0] ?? h[0]);
    selectStackedArt(atks[1] ?? h.find(c => c !== (atks[0] ?? h[0]))!);
    startZhouTianPlayback(rng);
    const outcome = settleRound();
    expect(['FALLEN', 'REWARD']).toContain(outcome);

    startNewRunState(seeded(19), 'stacked');
    jumpToStageState(11, seeded(84));
    const state = getBattleState();
    state.opponent.cultivation = 1;
    const h12 = state.stacked!.deckState.hand;
    const atk12 = h12.find(c => c.role === 'attack') ?? h12[0];
    const second12 = h12.find(c => c !== atk12 && c.role === 'defense') ?? h12.find(c => c !== atk12) ?? h12[1];
    applyFoeCounterDamage(-9999999);
    selectStackedArt(atk12);
    selectStackedArt(second12);
    const pb = startZhouTianPlayback(rng)!;
    // 第 12 关（神念期）首次攻击触发完整三阶：金丹 + 元婴 + 神念周天坍缩
    expect(pb.duel?.collider?.shenNianCollapse).not.toBeNull();
    expect(settleRound()).toBe('ASCENDED');
    expect(advanceStackedAfterReward(rng)).toBeNull();
  });
});
