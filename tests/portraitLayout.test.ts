import { afterEach, describe, expect, it } from 'vitest';
import * as L from '../src/battle/layout';

/** 叠阵布阵阶段第 ring 环半径（与 render.ts stackedRadius 在 stackOverlap=0 时一致） */
function prepRadius(ring: number, ringCount: number): number {
  const other = Math.max(0, ringCount - 1);
  return (115 - other * 4.3 + ring * (28 - other * 0.96)) * L.RING_SCALE;
}

describe('竖屏手机版布局（1080×1920 设计稿）', () => {
  afterEach(() => L.applyLayout('landscape'));

  it('按窗口长宽比识别横竖屏，竖屏舞台随全面屏延展且有上下限', () => {
    expect(L.detectLayoutMode(1920, 1080)).toBe('landscape');
    expect(L.detectLayoutMode(1000, 1000)).toBe('landscape');
    expect(L.detectLayoutMode(1080, 1920)).toBe('portrait');
    expect(L.detectLayoutMode(390, 844)).toBe('portrait');
    expect(L.portraitViewHeight(1080, 1920)).toBe(1920);
    expect(L.portraitViewHeight(390, 844)).toBe(2337);
    expect(L.portraitViewHeight(600, 800)).toBe(1920);
    expect(L.portraitViewHeight(300, 1000)).toBe(2400);
  });

  it('竖屏舞台为 1080 宽，世界坐标 2 倍放大，字号与点击判定同步放大', () => {
    L.applyLayout('portrait', 1920);
    expect(L.LAYOUT_MODE).toBe('portrait');
    expect(L.VIEW_W).toBe(1080);
    expect(L.VIEW_H).toBe(1920);
    expect(L.STAGE_W * L.WORLD_SCALE).toBe(1080);
    expect(L.STAGE_H * L.WORLD_SCALE).toBe(1920);
    expect(L.FONT_SCALE).toBeGreaterThan(1.2);
    expect(L.HIT_SCALE).toBeGreaterThan(1.3);
  });

  for (const viewH of [1920, 2160, 2400]) {
    it(`十二环全开的布阵叠阵完整落在 HUD 与卡牌台之间（舞台高 ${viewH}）`, () => {
      L.applyLayout('portrait', viewH);
      const top = L.PORTRAIT_HUD_H / L.WORLD_SCALE;
      const bottom = (L.VIEW_H - L.PORTRAIT_DOCK_H - L.PORTRAIT_DETAILS_H) / L.WORLD_SCALE;
      for (const ringCount of [1, 3, 6, 9, 12]) {
        const r = prepRadius(ringCount - 1, ringCount);
        expect(L.PREP_CENTER_X - r).toBeGreaterThan(8);
        expect(L.PREP_CENTER_X + r).toBeLessThan(L.STAGE_W - 8);
        expect(L.PREP_CENTER_Y - r * L.PREP_ASPECT).toBeGreaterThan(top);
        // 外环阵眼标签再向外溢出约 14，仍不得压到阵层按钮
        expect(L.PREP_CENTER_Y + r * L.PREP_ASPECT + 14).toBeLessThan(bottom);
      }
    });
  }

  it('运转时阵盘落到主角身前，魔修在阵盘上方，三者纵向分层不重叠', () => {
    L.applyLayout('portrait', 1920);
    const playR = 236 * L.PLAY_RING_SCALE;
    // 阵盘在屏内
    expect(L.RING_CX - playR).toBeGreaterThan(0);
    expect(L.RING_CX + playR).toBeLessThan(L.STAGE_W);
    expect(L.RING_CY + playR * L.RING_RATIO).toBeLessThan(L.STAGE_H);
    // 魔修立绘整体位于阵盘上沿之上、顶部 HUD 之下
    const foeH = 640 * L.FOE_SCALE;
    expect(L.FOE_POS.y - foeH * 0.56).toBeGreaterThan(L.PORTRAIT_HUD_H / L.WORLD_SCALE - 40);
    expect(L.FOE_POS.y + foeH * 0.44).toBeLessThan(L.RING_CY - playR * L.RING_RATIO);
    // 主角站在左下前景：脚落在屏底、锚点在阵盘左侧下方
    expect(L.HERO_DRAW.dy + L.HERO_DRAW.dh).toBeGreaterThanOrEqual(L.STAGE_H);
    expect(L.HERO_ANCHOR.x).toBeLessThan(L.RING_CX);
    expect(L.HERO_ANCHOR.y).toBeGreaterThan(L.RING_CY);
    expect(L.HERO_HIT.x).toBeGreaterThan(0);
    expect(L.HERO_HIT.y).toBeLessThan(L.STAGE_H);
  });

  it('切回横屏后所有构图常量完全恢复为桌面原值（桌面版零回归）', () => {
    L.applyLayout('portrait', 2200);
    L.applyLayout('landscape');
    expect(L.VIEW_W).toBe(1600);
    expect(L.VIEW_H).toBe(900);
    expect(L.WORLD_SCALE).toBe(1);
    expect(L.FONT_SCALE).toBe(1);
    expect(L.HIT_SCALE).toBe(1);
    expect(L.STAGE_W).toBe(1600);
    expect(L.STAGE_H).toBe(900);
    expect(L.HERO_ANCHOR).toEqual({ x: 362, y: 608 });
    expect(L.RING_CX).toBe(782);
    expect(L.RING_CY).toBe(596);
    expect(L.BASE_R).toBe(122);
    expect(L.RING_GAP).toBe(86);
    expect(L.FOE_POS).toEqual({ x: 1095, y: 312 });
    expect(L.FOE_SCALE).toBe(0.4);
    expect(L.PREP_CENTER_Y).toBe(424);
    expect(L.PREP_CENTER_X).toBe(782);
    expect(L.PREP_ASPECT).toBe(1);
    expect(L.RING_SCALE).toBe(1);
    expect(L.PLAY_RING_SCALE).toBe(1);
    expect(L.HERO_DRAW).toMatchObject({ sx: 0, sy: 0, sw: 1600, sh: 900, dx: 0, dy: 0, dw: 1600, dh: 900 });
  });
});
