import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { buildRingLogs, traceDaoNetwork } from '../src/battle/daoNetwork';
import {
  APEX_ARTS_POOL,
  COMMON_ARTS_POOL,
  consumeAndRefillHand,
  createDaoDeck,
  DAO_ARTS,
  DAO_SUITS,
  daoArtPower,
  drawDaoHand,
  SUITS,
} from '../src/battle/daoDeck';
import { resolveDualSlotExchange } from '../src/battle/opponent';
import { buildTimeline } from '../src/battle/timeline';
import type { DaoRhyme, DaoSuit, RingEffect, RingTrack } from '../src/types';

function eye(suit: DaoSuit, ringEffect: RingEffect): DaoRhyme {
  const id = ringEffect.kind === 'gather' ? 'dao_gather' : ringEffect.kind === 'focus' ? 'dao_crit'
    : ringEffect.kind === 'split' ? 'dao_chain' : ringEffect.kind === 'resonance' ? 'dao_resonance' : 'dao_reverse';
  return { ...createDao(id, 1, `${id}-${suit}`), suit, ringEffect };
}

function ring(ringIdx: number, eyes: Record<number, DaoRhyme>): RingTrack {
  return {
    ringIdx,
    unlocked: true,
    maxSlots: 9,
    slots: Array.from({ length: 9 }, (_, slot) => eyes[slot] ?? null),
  };
}

describe('108 眼蓄势与三阶物理对撞链（金丹 / 元婴 / 神念）', () => {
  it('按同纹 ×2、相克 −0.5、其余 ×0.5 与锋芒累计六象蓄势，并与时间轴一致', () => {
    const board = [ring(0, {
      0: eye('mountain', { kind: 'gather', amount: 40 }),
      1: eye('river', { kind: 'gather', amount: 20 }),
      2: eye('thunder', { kind: 'gather', amount: 10 }),
      3: eye('star', { kind: 'focus', percent: 20 }),
    })];
    const trace = traceDaoNetwork(board);
    expect(trace.charge.mountain).toBe(102);
    expect(trace.charge.river).toBe(78);
    expect(trace.charge.moon).toBe(0);
    expect(trace.charge.thunder).toBe(60);
    const logs = buildRingLogs(trace, 'mountain');
    expect(buildTimeline(logs, 0, 1).totalQi).toBe(102);
  });

  it('分光与共鸣从主路分出 ×0.2 路线，回溯退回前一环同位且每路只触发一次', () => {
    const board = [
      ring(0, { 0: eye('mountain', { kind: 'gather', amount: 10 }), 2: eye('mountain', { kind: 'gather', amount: 15 }) }),
      ring(1, { 0: eye('mountain', { kind: 'split' }), 1: eye('mountain', { kind: 'gather', amount: 20 }), 2: eye('mountain', { kind: 'rewind' }) }),
    ];
    const trace = traceDaoNetwork(board);
    expect(trace.paths).toHaveLength(2);
    expect(trace.paths[0].steps.filter(step => step.rewind)).toHaveLength(1);
    expect(trace.paths[1].steps.filter(step => step.rewind)).toHaveLength(1);
    expect(trace.charge.mountain).toBe(192);
  });

  it('金丹(S04+)弹射50%回环波，元婴(S07+)首次交汇永久逆变，神念(S10+)触发同花色全盘周天坍缩', () => {
    const full12 = Array.from({ length: 12 }, (_, r) =>
      ring(
        r,
        Object.fromEntries(
          Array.from({ length: 9 }, (_, s) => [
            s,
            eye(DAO_SUITS[(r + s) % 6], { kind: 'gather', amount: 30 }),
          ]),
        ),
      ),
    );

    // 1. 金丹期（stageIndex = 3, 4 环）：触发金丹弹射 50% 顺行波，但不触发元婴
    const jdTrace = traceDaoNetwork(full12.slice(0, 4), {
      collider: { stageIndex: 3, yuanYingSlot: 0, active: true },
    });
    expect(jdTrace.collider.jinDanTriggered).toBe(true);
    expect(jdTrace.collider.yuanYingCollision).toBeNull();
    expect(jdTrace.paths.some(p => p.role === 'jindan' && p.share === 0.5)).toBe(true);

    // 2. 元婴期（stageIndex = 6, 7 环）：必撞不擦肩，且递增孔位 k=0 与 k=1 产生不同碰撞点
    const yy0 = traceDaoNetwork(full12.slice(0, 7), {
      collider: { stageIndex: 6, yuanYingSlot: 0, active: true },
    });
    const yy1 = traceDaoNetwork(full12.slice(0, 7), {
      collider: { stageIndex: 6, yuanYingSlot: 1, active: true },
    });
    expect(yy0.collider.yuanYingCollision).not.toBeNull();
    expect(yy1.collider.yuanYingCollision).not.toBeNull();
    expect(yy1.collider.yuanYingCollision!.index).toBeGreaterThan(yy0.collider.yuanYingCollision!.index);

    // 永久逆变眼（太极聚渊）在后续战斗中确实提高全象蓄势
    const mutated = new Map([[yy0.collider.yuanYingCollision!.index, yy0.collider.yuanYingCollision!.mutatedTo]]);
    const plainNext = traceDaoNetwork(full12.slice(0, 7));
    const mutatedNext = traceDaoNetwork(full12.slice(0, 7), { mutatedNodes: mutated });
    expect(mutatedNext.charge.mountain).toBeGreaterThan(plainNext.charge.mountain);

    // 3. 神念期（stageIndex = 9, 10 环）：阴阳和合瞬间触发同花色全盘周天坍缩齐鸣
    const sn = traceDaoNetwork(full12.slice(0, 10), {
      collider: { stageIndex: 9, yuanYingSlot: 0, active: true },
    });
    expect(sn.collider.shenNianCollapse).not.toBeNull();
    expect(sn.collider.shenNianCollapse!.suit).toBe(sn.collider.yuanYingCollision!.suit);
    expect(sn.collider.shenNianCollapse!.resonatedSlots.length).toBeGreaterThanOrEqual(10);
    expect(sn.collider.shenNianCollapse!.bonusCharge).toBeGreaterThan(0);
  });
});

describe('48 张大卡池、12 张薄牌库（抽4打2补2）与攻防确定性对位', () => {
  it('大卡池精确为 48 张（30 基础攻守 + 18 顶尖道法，六象各 8 张）', () => {
    expect(DAO_ARTS).toHaveLength(48);
    expect(COMMON_ARTS_POOL).toHaveLength(30);
    expect(APEX_ARTS_POOL).toHaveLength(18);
    expect(new Set(DAO_ARTS.map(a => a.id)).size).toBe(48);

    const board = [ring(0, Object.fromEntries(DAO_SUITS.map((suit, i) => [i, eye(suit, { kind: 'gather', amount: 50 })])))];
    const trace = traceDaoNetwork(board);
    for (const suit of DAO_SUITS) {
      const arts = DAO_ARTS.filter(art => art.suit === suit);
      expect(arts).toHaveLength(8);
      const steady = arts.find(art => art.form === 'steady')!;
      const counter = arts.find(art => art.form === 'counter')!;
      const countered = SUITS[suit].counters;
      expect(daoArtPower(counter, countered, trace)).toBeGreaterThan(daoArtPower(steady, countered, trace));
    }
  });

  it('起手 12 张薄牌库，手牌 4 张，打 2 张后保留未打出的 2 张并补抽 2 张', () => {
    const rng = () => 0.37;
    const deck = createDaoDeck(rng);
    expect(deck.deck).toHaveLength(12);
    drawDaoHand(deck, 4, rng);
    expect(deck.hand).toHaveLength(4);

    const played = [deck.hand[0], deck.hand[1]];
    const kept = [deck.hand[2], deck.hand[3]];
    consumeAndRefillHand(deck, played, 4, rng);
    expect(deck.hand).toHaveLength(4);
    expect(deck.hand.slice(0, 2)).toEqual(kept);
    expect(deck.discardPile).toEqual(played);
  });

  it('防御道法吃 108 眼光波蓄势：反震守反弹溢出盾，渡气守将锋芒与分支渡给后手位', () => {
    const board = [ring(0, {
      0: eye('mountain', { kind: 'gather', amount: 80 }),
      1: eye('mountain', { kind: 'focus', percent: 20 }),
      2: eye('mountain', { kind: 'split' }),
    })];
    const trace = traceDaoNetwork(board);
    const reflectCard = DAO_ARTS.find(a => a.id === 'mountain_guard_reflect')!;
    const channelCard = DAO_ARTS.find(a => a.id === 'mountain_guard_channel')!;
    const foeAtk = DAO_ARTS.find(a => a.id === 'moon_steady')!; // 山克月

    const resReflect = resolveDualSlotExchange(reflectCard, foeAtk, 300, 100, trace, 500);
    expect(resReflect.damageToPlayer).toBe(0);
    expect(resReflect.reflectedDamage).toBeGreaterThan(0);

    const resChannel = resolveDualSlotExchange(channelCard, foeAtk, 200, 150, trace, 500);
    expect(resChannel.damageToPlayer).toBe(0);
    expect(resChannel.carryOut.bonusPct).toBeGreaterThan(0);
    expect(resChannel.carryOut.flatPower).toBeGreaterThan(0);
  });
});
