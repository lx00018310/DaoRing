import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { compareDaoArtPaths, createRunRings, drawDaoArts, forecastDaoArts, simulateStackedRings } from '../src/battle/stackedRings';
import { buildTimeline } from '../src/battle/timeline';
import type { DaoRhyme, DaoSuit, RingTrack } from '../src/types';

function rune(configId: string, suit: DaoSuit): DaoRhyme {
  return { ...createDao(configId, 1, `${configId}-${suit}`), suit };
}

function ring(ringIdx: number, eyes: Record<number, DaoRhyme>): RingTrack {
  return { ringIdx, unlocked: true, maxSlots: 9, slots: Array.from({ length: 9 }, (_, slot) => eyes[slot] ?? null) };
}

const mountainSword = ['mountain-dao_sword'];

describe('山川星月精纯', () => {
  it('洗髓能接通跨环脉络，空眼与异色都会截断', () => {
    const end = ring(1, { 0: rune('dao_sword', 'mountain') });
    const first = ring(0, { 6: rune('dao_crit', 'river'), 7: rune('dao_gather', 'mountain'), 8: rune('dao_crit', 'moon') });
    const before = forecastDaoArts([first, end], mountainSword);
    const washed = ring(0, { 6: first.slots[6]!, 7: first.slots[7]!, 8: rune('dao_crit', 'mountain') });
    const after = forecastDaoArts([washed, end], mountainSword);

    expect(before).toEqual([]);
    expect(after[0].route.map(eye => [eye.ring, eye.slot])).toEqual([[0, 7], [0, 8], [1, 0]]);
    expect(after[0].bonus).toBe(90);
    expect(compareDaoArtPaths(before, after, { ring: 0, slot: 8 })).toEqual([{ index: 9, before: undefined, after: after[0] }]);
    expect(forecastDaoArts([ring(0, { 7: first.slots[7]! }), end], mountainSword)).toEqual([]);
  });

  it('只强化匹配的主光晕原生一击，余光与出招次数不变', () => {
    const board = [
      ring(0, {
        0: rune('dao_gather', 'river'),
        1: rune('dao_chain', 'mountain'),
        2: rune('dao_gather', 'mountain'),
        3: rune('dao_sword', 'mountain'),
        4: rune('dao_burst', 'mountain'),
      }),
    ];
    const plain = simulateStackedRings(board, [], 0, () => 0.999);
    const boosted = simulateStackedRings(board, mountainSword, 0, () => 0.999);
    const releases = (sim: typeof plain) => sim.logs.filter(entry => entry.action === 'RELEASE');
    const original = releases(plain);
    const enhanced = releases(boosted);

    expect(boosted.releasedCount).toBe(plain.releasedCount);
    expect(enhanced.some(entry => entry.pulseId !== 'P0')).toBe(true);
    const changed = enhanced.filter((entry, index) => entry.qiDelta !== original[index].qiDelta);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ pulseId: 'P0', slotIdx: 3, configId: 'dao_sword' });
    expect(changed[0].effectName).toContain('精纯 +90%');
    const reference = original.find(entry => entry.pulseId === 'P0' && entry.slotIdx === 3)?.qiDelta ?? 0;
    expect(Math.abs(changed[0].qiDelta! - Math.floor(reference * 1.9))).toBeLessThanOrEqual(2);
    expect(buildTimeline(boosted.logs, 0, 1, 2).totalQi).toBe(boosted.turnQiGenerated);
  });

  it('开局保留 108 枚固定库存并至少抽到一门即用道法', () => {
    const board = createRunRings(() => 0.31);
    const inventory = board.flatMap(track => track.slots);
    expect(board.map(track => track.slots.length)).toEqual(Array(12).fill(9));
    expect(new Set(inventory.map(dao => dao?.uid)).size).toBe(108);
    const opening = drawDaoArts(board.slice(0, 1), [], () => 0.52, true);
    expect(opening).toHaveLength(3);
    expect(forecastDaoArts(board.slice(0, 1), [opening[0]])).not.toHaveLength(0);
  });
});
