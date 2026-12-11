// ============================================================
// 斗法模式 · 构图锚点与阵盘几何常量（横屏 1600×900 / 竖屏 1080×1920+ 双布局）
//
// 所有坐标都是「世界坐标」。横屏下世界 = 画布像素（1600×900，缩放 1）；
// 竖屏下画布为 1080×H 像素，世界按 WORLD_SCALE=2 放大绘制（世界 540×H/2），
// 这样原本为桌面调校的字号、阵眼、飞剑轨迹在手机上同比放大，清晰可点。
// 这些值由 applyLayout() 在启动 / 旋转屏幕时整体切换（ES 模块 live binding）。
// ============================================================
import type { Pt } from './state';

export type LayoutMode = 'landscape' | 'portrait';

export interface HeroDraw {
  /** 主角后肩图（hero_ots.webp 1600×900）裁切源矩形 */
  sx: number; sy: number; sw: number; sh: number;
  /** 绘制到世界坐标的目标矩形 */
  dx: number; dy: number; dw: number; dh: number;
  /** 呼吸缩放支点 */
  pivotX: number; pivotY: number;
  /** 出招时的身后光晕 */
  glowX: number; glowY: number; glowR: number;
}

/** 当前布局模式 */
export let LAYOUT_MODE: LayoutMode = 'landscape';
/** DOM 舞台（#stage）与画布像素尺寸 */
export let VIEW_W = 1600;
export let VIEW_H = 900;
/** 画布像素 / 世界单位 */
export let WORLD_SCALE = 1;
/** 画布内文字额外放大倍数（仅竖屏 > 1） */
export let FONT_SCALE = 1;
/** 阵眼点击判定半径放大倍数（仅竖屏 > 1，便于手指点中） */
export let HIT_SCALE = 1;

/** 世界坐标尺寸 */
export let STAGE_W = 1600;
export let STAGE_H = 900;

/** 主角剑诀手势 / 丹田前引锚点（1600×900 舞台坐标） */
export let HERO_ANCHOR: Pt = { x: 362, y: 608 };

/** 阵盘相对主角锚点的透视偏移：紧贴主角身前展开，不遮挡主角面部与顶部/底部 HUD */
export const RING_OFFSET: Pt = { x: 420, y: -12 };

export let RING_CX = HERO_ANCHOR.x + RING_OFFSET.x; // 782
export let RING_CY = HERO_ANCHOR.y + RING_OFFSET.y; // 596
export let RING_RATIO = 0.35;
export let BASE_R = 122;
export let RING_GAP = 86;
export let FOE_POS: Pt = { x: 1095, y: 312 };

/** 魔修立绘缩放 */
export let FOE_SCALE = 0.4;
/** 魔修反攻 / 对波落点（主角胸口附近） */
export let HERO_HIT: Pt = { x: 430, y: 680 };
/** 天雷劈落的起点高度 */
export let SKY_Y = 16;
/** 顶部 HUD 下沿（悬浮卡片避让） */
export let SCENE_TOP = 110;
/** 布阵阶段十二环叠阵的中心位置与纵横比 */
export let PREP_CENTER_X = 782;
export let PREP_CENTER_Y = 424;
export let PREP_ASPECT = 1;
/** 叠阵半径整体缩放（布阵 / 运转） */
export let RING_SCALE = 1;
export let PLAY_RING_SCALE = 1;
/** 镜头缩放支点 */
export let ZOOM_PIVOT: Pt = { x: 800, y: 504 };
/** 主角图层绘制参数 */
export let HERO_DRAW: HeroDraw = {
  sx: 0, sy: 0, sw: 1600, sh: 900,
  dx: 0, dy: 0, dw: 1600, dh: 900,
  pivotX: 340, pivotY: 900,
  glowX: 360, glowY: 620, glowR: 240,
};
/** 布局版本号：每次 applyLayout 递增，供渲染层重置粒子等缓存 */
export let LAYOUT_VERSION = 0;

/** 竖屏 DOM 分区高度（舞台像素），与 battle.css 中 #stage.portrait 的变量保持一致 */
export const PORTRAIT_HUD_H = 364;
export const PORTRAIT_DOCK_H = 688;
export const PORTRAIT_DETAILS_H = 196;

/** 依据可视窗口判定横 / 竖屏：高明显大于宽即竖屏 */
export function detectLayoutMode(viewportW: number, viewportH: number): LayoutMode {
  return viewportH > viewportW * 1.08 ? 'portrait' : 'landscape';
}

/** 竖屏舞台高度：以 1080 宽为基准，按手机实际长宽比延展（1920 ~ 2400），充分利用全面屏 */
export function portraitViewHeight(viewportW: number, viewportH: number): number {
  const ratio = viewportH / Math.max(1, viewportW);
  return Math.round(Math.max(1920, Math.min(2400, 1080 * ratio)));
}

export function applyLayout(mode: LayoutMode, viewH = 1920): void {
  LAYOUT_MODE = mode;
  LAYOUT_VERSION += 1;
  if (mode === 'landscape') {
    VIEW_W = 1600; VIEW_H = 900;
    WORLD_SCALE = 1; FONT_SCALE = 1; HIT_SCALE = 1;
    STAGE_W = 1600; STAGE_H = 900;
    HERO_ANCHOR = { x: 362, y: 608 };
    RING_CX = HERO_ANCHOR.x + RING_OFFSET.x;
    RING_CY = HERO_ANCHOR.y + RING_OFFSET.y;
    RING_RATIO = 0.35; BASE_R = 122; RING_GAP = 86;
    FOE_POS = { x: 1095, y: 312 };
    FOE_SCALE = 0.4;
    HERO_HIT = { x: 430, y: 680 };
    SKY_Y = 16; SCENE_TOP = 110;
    PREP_CENTER_X = RING_CX; PREP_CENTER_Y = 424; PREP_ASPECT = 1; RING_SCALE = 1; PLAY_RING_SCALE = 1;
    ZOOM_PIVOT = { x: 800, y: 504 };
    HERO_DRAW = {
      sx: 0, sy: 0, sw: 1600, sh: 900,
      dx: 0, dy: 0, dw: 1600, dh: 900,
      pivotX: 340, pivotY: 900,
      glowX: 360, glowY: 620, glowR: 240,
    };
    return;
  }

  // ---------------- 竖屏：上「敌」中「阵」下「我」的纵向对峙构图 ----------------
  VIEW_W = 1080;
  VIEW_H = Math.max(1920, Math.round(viewH));
  WORLD_SCALE = 2;
  FONT_SCALE = 1.45;
  HIT_SCALE = 1.6;
  STAGE_W = VIEW_W / WORLD_SCALE; // 540
  STAGE_H = VIEW_H / WORLD_SCALE; // 960 ~ 1200

  const hudBottom = PORTRAIT_HUD_H / WORLD_SCALE; // 182
  const prepBottom = (VIEW_H - PORTRAIT_DOCK_H - PORTRAIT_DETAILS_H) / WORLD_SCALE; // 布阵时阵盘可用下沿
  SCENE_TOP = hudBottom + 32;
  SKY_Y = hudBottom - 10;

  RING_SCALE = 0.82;
  PLAY_RING_SCALE = 0.85;
  RING_RATIO = 0.35;
  BASE_R = 100;
  RING_GAP = 70;
  RING_CX = STAGE_W * 0.45;
  PREP_CENTER_X = STAGE_W * 0.47;
  // 布阵：叠阵居于 HUD 与卡牌台之间，纵向按可用空间压成略带透视的椭圆
  const prepTop = SCENE_TOP + 24;
  PREP_CENTER_Y = (prepTop + prepBottom) / 2;
  const maxPrepR = 260 * RING_SCALE; // 十二环全开时最外环半径
  const labelMargin = 16; // 外环阵眼图标与数值标签的外溢
  PREP_ASPECT = Math.max(0.5, Math.min(1, ((prepBottom - prepTop) / 2 - labelMargin) / maxPrepR));
  // 运转：卡牌台收起后阵盘落到主角身前，飞剑向上方魔修齐射
  RING_CY = STAGE_H * 0.6 - 12;

  // 魔修立于右上
  FOE_SCALE = 0.29;
  FOE_POS = { x: STAGE_W * 0.8, y: SCENE_TOP + 100 };

  // 主角后肩立绘：裁切人物区域放到左下前景
  const hs = 0.7;
  const sx = 100, sy = 300, sw = 520, sh = 600;
  const dw = sw * hs, dh = sh * hs;
  const dx = -40;
  const dy = STAGE_H - dh + 8;
  const map = (x: number, y: number): Pt => ({ x: dx + (x - sx) * hs, y: dy + (y - sy) * hs });
  HERO_DRAW = {
    sx, sy, sw, sh, dx, dy, dw, dh,
    pivotX: dx + dw * 0.5, pivotY: STAGE_H,
    glowX: map(360, 620).x, glowY: map(360, 620).y, glowR: 190,
  };
  HERO_ANCHOR = map(362, 608);
  HERO_HIT = map(330, 640);
  ZOOM_PIVOT = { x: PREP_CENTER_X, y: PREP_CENTER_Y };
}
