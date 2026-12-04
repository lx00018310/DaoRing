import { describe, expect, it } from 'vitest';
import { createDaoDeck } from '../src/battle/daoDeck';
import { traceDaoNetwork } from '../src/battle/daoNetwork';
import { rankFoeDeckSpectrum, scoreDuelOutcome } from '../src/battle/divination';
import { createRunRings } from '../src/battle/stackedRings';
import {
  castStackedDivination,
  getBattleState,
  selectStackedArt,
  startNewRunState,
  startZhouTianPlayback,
  tickPlayback,
  type PlaybackOutcome,
} from '../src/battle/state';

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

describe('隐晦卜卦三锚点评分（100/50/0）与魔修12张红→蓝牌库光谱', () => {
  it('评分函数严格满足三锚点：全斩杀=100，不亏不赚=50，全被斩杀=0', () => {
    expect(scoreDuelOutcome(500, 100, 1000, 500)).toBe(100);
    expect(scoreDuelOutcome(0, 0, 1000, 500)).toBe(50);
    expect(scoreDuelOutcome(150, 300, 1000, 500)).toBe(50); // 30% vs 30% 不亏不赚
    expect(scoreDuelOutcome(200, 1000, 1000, 500)).toBe(0);
    expect(scoreDuelOutcome(500, 1000, 1000, 500)).toBe(15); // 同归于尽判负
  });

  it('魔修 12 张牌库按攻击从高到低→防御从低到高排序，颜色由红渐变至蓝，已出牌正确标记', () => {
    const rng = seeded(21);
    const rings = createRunRings(rng);
    const trace = traceDaoNetwork(rings.slice(0, 1));
    const deck = createDaoDeck(rng);
    const played = [deck.deck[0], deck.deck[1]];
    const ranked = rankFoeDeckSpectrum(deck.deck, played, trace);

    expect(ranked).toHaveLength(12);
    expect(ranked[0].art.role).toBe('attack');
    expect(ranked[ranked.length - 1].art.role).toBe('defense');
    expect(ranked[0].heatRatio).toBe(0);
    expect(ranked[ranked.length - 1].heatRatio).toBe(1);
    expect(ranked[0].color).toBe('rgb(255, 46, 76)');
    expect(ranked[ranked.length - 1].color).toBe('rgb(48, 128, 255)');
    expect(ranked.filter(r => r.played)).toHaveLength(2);
  });

  it('每回合限 1 次卜卦：需先放入 2 张牌，卜完返回易卦与顺逆两极且不可再卜，下回合重置', () => {
    const rng = seeded(19);
    startNewRunState(rng, 'stacked');
    const st = getBattleState();
    const hand = st.stacked!.deckState.hand;

    // 选 0 张或 1 张不能卜卦
    expect(castStackedDivination()).toBeNull();
    selectStackedArt(hand[0]);
    expect(castStackedDivination()).toBeNull();

    // 选满 2 张后可卜卦 1 次
    selectStackedArt(hand[1]);
    const report = castStackedDivination();
    expect(report).not.toBeNull();
    expect(['大吉', '小吉', '平卦', '小凶', '大凶']).toContain(report!.hexagram);
    expect(report!.bestPolarity.length).toBeGreaterThan(0);
    expect(report!.worstPolarity.length).toBeGreaterThan(0);
    expect(report!.comboCount).toBe(12 * 11); // 第1回合魔修12张未发牌，共132种有序组合

    // 本回合不可再卜第 2 次
    expect(castStackedDivination()).toBeNull();

    // 出招进入下一回合后，卜卦次数重置且魔修未发牌减少 2 张（10*9 = 90 种组合）
    startZhouTianPlayback(rng);
    let outcome: PlaybackOutcome | undefined;
    for (let f = 0; f < 420 && !outcome; f++) {
      tickPlayback(0.25, {
        onEmptyConduit() {},
        onBeat() {},
        onHudUpdate() {},
        onPlaybackComplete(_p, res) { outcome = res; },
      }, rng);
    }
    expect(outcome).toBe('CONTINUE');
    const st2 = getBattleState();
    expect(st2.stacked!.divinationUsedThisTurn).toBe(false);
    selectStackedArt(st2.stacked!.deckState.hand[0]);
    selectStackedArt(st2.stacked!.deckState.hand[1]);
    const report2 = castStackedDivination();
    expect(report2).not.toBeNull();
    expect(report2!.comboCount).toBe(10 * 9);
  });
});
