// ============================================================
// 斗法模式 · 构图锚点与阵盘几何常量（Phase 3 阵盘与主角对齐）
// ============================================================
import type { Pt } from './state';

export const STAGE_W = 1600;
export const STAGE_H = 900;

/** 主角剑诀手势 / 丹田前引锚点（1600×900 舞台坐标） */
export const HERO_ANCHOR: Pt = { x: 362, y: 608 };

/** 阵盘相对主角锚点的透视偏移：紧贴主角身前展开，不遮挡主角面部与顶部/底部 HUD */
export const RING_OFFSET: Pt = { x: 420, y: -12 };

export const RING_CX = HERO_ANCHOR.x + RING_OFFSET.x; // 782
export const RING_CY = HERO_ANCHOR.y + RING_OFFSET.y; // 596
export const RING_RATIO = 0.35;
export const BASE_R = 122;
export const RING_GAP = 86;
export const FOE_POS: Pt = { x: 1095, y: 312 };
