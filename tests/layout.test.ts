import { describe, expect, it } from 'vitest';
import { BASE_R, HERO_ANCHOR, RING_CX, RING_CY, RING_GAP, RING_OFFSET, RING_RATIO, STAGE_H, STAGE_W } from '../src/battle/layout';

describe('Phase 3 — 阵盘与主角构图对齐约束', () => {
  it('阵盘中心严格基于 HERO_ANCHOR 偏移推导，三环全展开在 1600×900 画布内且不遮挡主角面部', () => {
    expect(RING_CX).toBe(HERO_ANCHOR.x + RING_OFFSET.x);
    expect(RING_CY).toBe(HERO_ANCHOR.y + RING_OFFSET.y);

    const maxR = BASE_R + RING_GAP * 2;
    const leftEdge = RING_CX - maxR;
    const rightEdge = RING_CX + maxR;
    const topEdge = RING_CY - maxR * RING_RATIO;
    const bottomEdge = RING_CY + maxR * RING_RATIO;

    // 完整落在 1600×900 画布安全区内（避开顶部 HUD 与底部玉匣）
    expect(leftEdge).toBeGreaterThan(360);
    expect(rightEdge).toBeLessThan(STAGE_W - 120);
    expect(topEdge).toBeGreaterThan(180);
    expect(bottomEdge).toBeLessThan(STAGE_H - 160);

    // 不遮挡主角面部区域（x ≈ 190..310, y ≈ 460..570）
    expect(leftEdge).toBeGreaterThan(320);
  });
});
