// ============================================================
// 斗法模式 · 连携叠加等级纯函数（Phase 2 核心机制，可独立单测）
// ============================================================

export interface ReleaseTier {
  tier: 1 | 2 | 3;
  /** 飞剑/弹幕数量（tier 3 封顶 18 把作性能保护） */
  volleyCount: number;
  /** 本次演出主色 RGB */
  colorRgb: string;
  /** 震屏强度倍数 */
  shakeMultiplier: number;
  /** 是否触发主角 21:9 cut-in 特写 */
  triggerCutIn: boolean;
  /** 画面时间缩放因子（1 = 正常速度，0.4 = 终结慢动作） */
  slowmoFactor: number;
}

/**
 * 根据本回合已触发的释放类道韵连击数（releaseStreak）解析演出叠加等级：
 *   - <= 1：普通（8 剑，青色，1.0×震屏，无特写）
 *   - === 2：强化（12 剑，青金过渡，1.5×震屏，无特写）
 *   - >= 3：终结（封顶 18 剑，赤金高光，2.1×震屏，触发主角 cut-in 与 0.4× 慢动作）
 */
export function resolveReleaseTier(releaseStreak: number): ReleaseTier {
  if (releaseStreak >= 3) {
    return {
      tier: 3,
      volleyCount: 18,
      colorRgb: '255,232,146',
      shakeMultiplier: 2.1,
      triggerCutIn: true,
      slowmoFactor: 0.4,
    };
  }
  if (releaseStreak === 2) {
    return {
      tier: 2,
      volleyCount: 12,
      colorRgb: '255,216,112',
      shakeMultiplier: 1.5,
      triggerCutIn: false,
      slowmoFactor: 1.0,
    };
  }
  return {
    tier: 1,
    volleyCount: 8,
    colorRgb: '110,255,232',
    shakeMultiplier: 1.0,
    triggerCutIn: false,
    slowmoFactor: 1.0,
  };
}

/** 非释放类道韵本回合第 N 次触发时的字号/光效放大倍数：1 + 0.15*(N-1)，上限 1.6 */
export function resolveNonReleaseScale(triggerCount: number): number {
  const n = Math.max(1, Math.floor(triggerCount));
  return Math.min(1.6, Number((1 + 0.15 * (n - 1)).toFixed(3)));
}
