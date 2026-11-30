import { describe, expect, it } from 'vitest';
import { ALL_DAO_IDS } from '../src/config';
import { resolveNonReleaseScale, resolveReleaseTier } from '../src/battle/combo';
import { HERO_ART_STYLE, getHeroArtStyle } from '../src/battle/heroArts';

describe('Phase 2 — 连携叠加等级与主角招式配置', () => {
  it('resolveReleaseTier 对 0 / 1 / 2 / 3 / 10 严格返回三档演出参数且飞剑数封顶', () => {
    expect(resolveReleaseTier(0)).toMatchObject({ tier: 1, volleyCount: 8, triggerCutIn: false, slowmoFactor: 1 });
    expect(resolveReleaseTier(1)).toMatchObject({ tier: 1, volleyCount: 8, shakeMultiplier: 1, triggerCutIn: false, slowmoFactor: 1 });
    expect(resolveReleaseTier(2)).toMatchObject({ tier: 2, volleyCount: 12, shakeMultiplier: 1.5, triggerCutIn: false, slowmoFactor: 1 });

    const t3 = resolveReleaseTier(3);
    expect(t3).toMatchObject({ tier: 3, volleyCount: 18, triggerCutIn: true, slowmoFactor: 0.4 });
    expect(t3.shakeMultiplier).toBeGreaterThan(1.5);

    const t10 = resolveReleaseTier(10);
    expect(t10.tier).toBe(3);
    expect(t10.volleyCount).toBeLessThanOrEqual(20);
    expect(t10.triggerCutIn).toBe(true);
  });

  it('resolveNonReleaseScale 按 1 + 0.15*(N-1) 递增并在 1.6 封顶', () => {
    expect(resolveNonReleaseScale(1)).toBe(1.0);
    expect(resolveNonReleaseScale(2)).toBe(1.15);
    expect(resolveNonReleaseScale(3)).toBe(1.3);
    expect(resolveNonReleaseScale(10)).toBe(1.6);
  });

  it('HERO_ART_STYLE 覆盖全部 8 种道韵且格式合法', () => {
    for (const id of ALL_DAO_IDS) {
      expect(HERO_ART_STYLE[id]).toBeDefined();
      const st = getHeroArtStyle(id);
      expect(st.skill.length).toBeGreaterThan(0);
      expect(st.rgb).toMatch(/^\d+,\d+,\d+$/);
    }
  });
});
