import { describe, expect, it } from 'vitest';
import {
  SLOTS_PER_RING,
  TOTAL_STAGES,
  TWELVE_STAGES,
  createTwelveRingBoard,
  getStageRule,
  isRingLocked,
} from '../src/battle/twelveStages';

describe('五重进阶十二关规则 (TwelveStages)', () => {
  it('一环即一关，共 12 关，每环固定 9 个道韵位', () => {
    expect(TOTAL_STAGES).toBe(12);
    expect(TWELVE_STAGES).toHaveLength(12);
    expect(SLOTS_PER_RING).toBe(9);
    const board = createTwelveRingBoard(12);
    expect(board).toHaveLength(12);
    expect(board.every((r) => r.maxSlots === 9 && r.unlocked)).toBe(true);
  });

  it('五重进阶与不可更改核心锁定严格匹配：炼气1环 / 筑基+2环 / 金丹+3环 / 元婴+3环 / 化神+3环', () => {
    // 第1关 炼气：1环 9位
    expect(getStageRule(0)).toMatchObject({ realmName: '炼气期', unlockedRings: 1, lockedRings: 0, coreName: null, activeRingCount: 1 });
    // 第2-3关 筑基：炼气+2环 = 共27位
    expect(getStageRule(1)).toMatchObject({ realmName: '筑基期', unlockedRings: 2, lockedRings: 0, coreName: null, activeRingCount: 2 });
    expect(getStageRule(2)).toMatchObject({ realmName: '筑基期', unlockedRings: 3, lockedRings: 0, coreName: null, activeRingCount: 3 });
    // 第4-6关 金丹：前3环凝聚为金丹不可更改 + 3环 = 27位
    expect(getStageRule(3)).toMatchObject({ realmName: '金丹期', unlockedRings: 4, lockedRings: 3, coreName: '金丹', activeRingCount: 1 });
    expect(getStageRule(5)).toMatchObject({ realmName: '金丹期', unlockedRings: 6, lockedRings: 3, coreName: '金丹', activeRingCount: 3 });
    expect(isRingLocked(3, 2)).toBe(true);
    expect(isRingLocked(3, 3)).toBe(false);
    // 第7-9关 元婴：前6环凝聚为元婴不可更改 + 3环 = 27位
    expect(getStageRule(6)).toMatchObject({ realmName: '元婴期', unlockedRings: 7, lockedRings: 6, coreName: '元婴', activeRingCount: 1 });
    expect(getStageRule(8)).toMatchObject({ realmName: '元婴期', unlockedRings: 9, lockedRings: 6, coreName: '元婴', activeRingCount: 3 });
    expect(isRingLocked(6, 5)).toBe(true);
    expect(isRingLocked(6, 6)).toBe(false);
    // 第10-12关 化神：前9环凝聚为神念不可更改 + 3环 = 27位
    expect(getStageRule(9)).toMatchObject({ realmName: '化神期', unlockedRings: 10, lockedRings: 9, coreName: '神念', activeRingCount: 1 });
    expect(getStageRule(11)).toMatchObject({ realmName: '化神期', unlockedRings: 12, lockedRings: 9, coreName: '神念', activeRingCount: 3 });
    expect(isRingLocked(9, 8)).toBe(true);
    expect(isRingLocked(9, 9)).toBe(false);
  });
});
