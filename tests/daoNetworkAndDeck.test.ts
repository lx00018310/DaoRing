import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { createDaoDeck, DAO_ARTS, DAO_SUITS, drawDaoHand, elementMatchup, SUITS } from '../src/battle/daoDeck';
import { buildRingLogs, traceDaoNetwork } from '../src/battle/daoNetwork';
import { buildTimeline } from '../src/battle/timeline';
import type { DaoRhyme, DaoSuit, RingEffect, RingTrack } from '../src/types';

function rune(suit: DaoSuit, ringEffect: RingEffect): DaoRhyme {
  return { ...createDao('dao_gather', 1, 'test-gather'), suit, ringEffect };
}
function gather(suit: DaoSuit, amount: number) {
  return rune(suit, { kind: 'gather', amount });
}
function ring(ringIdx: number, eyes: Record<number, DaoRhyme>): RingTrack {
  return { ringIdx, unlocked: true, maxSlots: 9, slots: Array.from({ length: 9 }, (_, slot) => eyes[slot] ?? null) };
}

describe('道韵路径与聚灵结算', () => {
  it('同纹翻倍、克本道法的道韵减半扣除，锋芒先相加再乘聚灵', () => {
    const board = [ring(0, {
      0: gather('thunder', 20),
      1: gather('mountain', 40),
      2: rune('moon', { kind: 'focus', percent: 10 }),
      3: gather('river', 60),
      4: rune('flame', { kind: 'focus', percent: 20 }),
    })];
    const trace = traceDaoNetwork(board);
    expect(trace.charge.mountain).toBe(130);
    const timeline = buildTimeline(buildRingLogs(trace, 'mountain'), 0, 1);
    expect(timeline.totalQi).toBeCloseTo(130);
    expect(timeline.pulses[0].power).toContainEqual({ t: 0, baseQi: -10, multiplier: 1 });
    expect(timeline.releaseCount).toBe(0);
  });

  it('分光保留主路，分支继承已蓄数并以 0.2 结算', () => {
    const trace = traceDaoNetwork([ring(0, {
      0: gather('mountain', 10),
      1: rune('river', { kind: 'split' }),
      2: rune('river', { kind: 'focus', percent: 20 }),
      3: gather('mountain', 5),
    })]);
    expect(trace.charge.mountain).toBeCloseTo(43.2);
    const timeline = buildTimeline(buildRingLogs(trace, 'mountain'), 0, 1);
    expect(timeline.pulses[1].power[0].baseQi).toBe(20);
    expect(timeline.beats.filter(beat => beat.kind === 'ring-settle').map(beat => beat.qi)).toEqual([36, 7.2]);
  });

  it('共鸣只能连向最近的后续同纹眼，允许同环和跨环', () => {
    const samering = ring(0, {
      0: gather('star', 8),
      2: rune('star', { kind: 'resonance' }),
      4: gather('star', 10),
      7: gather('star', 5),
    });
    const outer = ring(1, { 0: gather('star', 10) });
    const trace = traceDaoNetwork([samering, outer]);
    expect(trace.edges).toEqual([{ from: { ring: 0, slot: 2 }, to: { ring: 0, slot: 4 }, kind: 'resonance' }]);
    expect(trace.charge.star).toBeCloseTo(79.2);
    const across = traceDaoNetwork([ring(0, { 2: rune('star', { kind: 'resonance' }) }), outer]);
    expect(across.edges[0].to).toEqual({ ring: 1, slot: 0 });
    const backward = traceDaoNetwork([ring(0, { 0: gather('star', 10), 8: rune('star', { kind: 'resonance' }) })]);
    expect(backward.edges).toHaveLength(0);
  });

  it('回溯回到前一环同眼，重新经过的聚灵照常累加，回溯眼只发动一次', () => {
    const board = [ring(0, { 1: gather('star', 10), 4: rune('river', { kind: 'rewind' }) }),
      ring(1, { 1: rune('river', { kind: 'rewind' }), 8: gather('star', 7) })];
    const trace = traceDaoNetwork(board);
    expect(trace.edges).toEqual([{ from: { ring: 1, slot: 1 }, to: { ring: 0, slot: 1 }, kind: 'echo' }]);
    expect(trace.charge.star).toBe(54);
    const logs = buildRingLogs(trace, 'star');
    expect(logs.filter(log => log.action === 'REVERSE_FLOW')).toHaveLength(1);
    expect(logs.filter(log => log.action === 'RING_CHARGE')).toHaveLength(3);
  });
});

describe('六象道法', () => {
  it('六种元素各有三种牌型，相生及相克均可影响伤害', () => {
    for (const suit of DAO_SUITS) {
      const arts = DAO_ARTS.filter(art => art.suit === suit);
      expect(arts).toHaveLength(3);
      const steady = arts.find(art => art.form === 'steady')!;
      const counter = arts.find(art => art.form === 'counter')!;
      const enemy = DAO_ARTS.find(art => art.suit === SUITS[suit].counters)!;
      const generated = DAO_ARTS.find(art => art.suit === SUITS[suit].generates)!;
      expect(elementMatchup(steady, enemy.suit)).toEqual({ label: '克制', bonus: 30 });
      expect(elementMatchup(counter, enemy.suit)).toEqual({ label: '克制', bonus: 60 });
      expect(elementMatchup(enemy, suit)).toEqual({ label: '被克', bonus: -20 });
      expect(elementMatchup(generated, suit)).toEqual({ label: '受生', bonus: 15 });
      expect(elementMatchup(steady, suit).bonus).toBe(0);
    }
  });

  it('牌库不足时重洗弃牌，同一张牌不会在一轮重复出现', () => {
    const rng = () => 0.42;
    const deck = createDaoDeck(rng);
    for (let round = 0; round < 14; round++) {
      const previous = [...deck.hand];
      drawDaoHand(deck, 4, rng);
      expect(deck.hand).toHaveLength(4);
      expect(deck.hand.some(card => previous.includes(card))).toBe(false);
      const allCards = new Set([...deck.hand, ...deck.discardPile, ...deck.drawPile]);
      expect(allCards.size).toBe(DAO_ARTS.length);
    }
  });
});
