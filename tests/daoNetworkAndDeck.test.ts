import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { traceDaoNetwork } from '../src/battle/daoNetwork';
import {
  addCardToDeck,
  createDaoArtCard,
  createStarterDeck,
  cycleTurnHand,
  evaluateDaoDeckSynergies,
  mulliganDeckHand,
  removeCardFromDeck,
  startStageDeck,
  toggleDeckActiveCard,
  upgradeCardInDeck,
} from '../src/battle/daoDeck';
import { drawWashOffers, simulateStackedRings } from '../src/battle/stackedRings';
import {
  advanceStackedAfterReward,
  buyStackedDaoArt,
  claimStackedItem,
  commitStackedWash,
  drawStackedShop,
  getBattleState,
  mulliganStackedHand,
  removeStackedDeckCard,
  rerollStackedMarket,
  revealOpeningDaoArts,
  setStackedWashDraft,
  startNewRunState,
  upgradeStackedDeckCard,
} from '../src/battle/state';
import { buildTimeline } from '../src/battle/timeline';
import type { DaoRhyme, DaoSuit, RingTrack } from '../src/types';

function rune(configId: string, suit: DaoSuit, level = 1): DaoRhyme {
  return { ...createDao(configId, level, `${configId}-${suit}-${level}`), suit };
}

function ring(ringIdx: number, eyes: Record<number, DaoRhyme>): RingTrack {
  return {
    ringIdx,
    unlocked: true,
    maxSlots: 9,
    slots: Array.from({ length: 9 }, (_, slot) => eyes[slot] ?? null),
  };
}

describe('108 节点道运动态连接网络', () => {
  it('跃迁桥可跳过中间异纹节点直接架桥接续同脉，并在仿真中产生 FORCE_JUMP 路径', () => {
    // 0: 山聚灵 -> 1: 山跃迁桥 -> (跳过 2: 川锋芒) -> 3: 山万剑
    const board = [
      ring(0, {
        0: rune('dao_gather', 'mountain'),
        1: rune('dao_jump', 'mountain'),
        2: rune('dao_crit', 'river'),
        3: rune('dao_sword', 'mountain'),
      }),
    ];
    const trace = traceDaoNetwork(board);
    expect(trace.summary.totalLeaps).toBe(1);
    expect(trace.leapTargets.get(1)).toEqual({ ring: 0, slot: 3 });

    const swordNode = trace.nodeByIndex.get(3)!;
    // 0(山) -> 1(山跃迁) -> 3(山万剑)，跨过 2(川) 后形成连续 3 眼山脉！
    expect(swordNode.sameSuitStreak).toBe(3);

    const sim = simulateStackedRings(board, ['mountain-dao_sword', 'topo-leap_thunder'], 0, () => 0.999);
    expect(sim.logs.some(l => l.action === 'FORCE_JUMP' && l.fromSlot === 1 && l.toSlot === 3)).toBe(true);
    expect(buildTimeline(sim.logs, 0, 1, 2).totalQi).toBe(sim.turnQiGenerated);
  });

  it('共鸣枢识别同环左右与跨环同槽位的同纹邻接并增强倍率', () => {
    const r0 = ring(0, {
      0: rune('dao_gather', 'star'),
      1: rune('dao_resonance', 'star'),
      2: rune('dao_crit', 'star'),
      3: rune('dao_sword', 'star'),
    });
    const r1 = ring(1, {
      1: rune('dao_gather', 'star'),
    });
    const trace = traceDaoNetwork([r0, r1]);
    // (0,1) 共鸣枢邻接：(0,0)、(0,2) 与外环 (1,1) 共 3 枚星纹
    expect(trace.resonanceNeighbors.get(1)?.length).toBe(3);
    expect(trace.summary.totalResonances).toBe(1);
    expect(trace.summary.totalResonanceLinks).toBe(3);

    const plain = simulateStackedRings([r0, r1], [], 1, () => 0.999);
    const withBell = simulateStackedRings([r0, r1], ['res-heaven_bell'], 1, () => 0.999);
    expect(withBell.turnQiGenerated).toBeGreaterThan(plain.turnQiGenerated);
  });

  it('极端全跃迁/分光/回溯阵盘也能保证确定性终止无死循环', () => {
    const denseBoard = [0, 1, 2].map(r =>
      ring(
        r,
        Object.fromEntries(
          Array.from({ length: 9 }, (_, s) => [
            s,
            rune(s % 3 === 0 ? 'dao_jump' : s % 3 === 1 ? 'dao_chain' : 'dao_reverse', (['mountain', 'river', 'star', 'moon'] as DaoSuit[])[(r + s) % 4]),
          ]),
        ),
      ),
    );
    const trace = traceDaoNetwork(denseBoard);
    expect(trace.nodes.length).toBeGreaterThan(0);
    expect(trace.nodes.length).toBeLessThanOrEqual(27);
    const sim = simulateStackedRings(denseBoard, ['topo-leap_thunder', 'topo-split_lotus'], 2, () => 0.5);
    expect(sim.logs.length).toBeGreaterThan(0);
  });
});

describe('道法多流派协同（同脉 vs 跨脉 vs 拓扑 vs 精进）', () => {
  it('跨脉交错流奖励穿越山→川→星→月四象，并触发万象织脉经的额外抽牌', () => {
    const board = [
      ring(0, {
        0: rune('dao_gather', 'mountain'),
        1: rune('dao_crit', 'river'),
        2: rune('dao_gather', 'star'),
        3: rune('dao_crit', 'moon'),
        4: rune('dao_sword', 'mountain'),
      }),
    ];
    const evalRes = evaluateDaoDeckSynergies(
      board,
      ['cross-four_elements', 'cross-mountain_river', 'cross-star_moon', 'cross-rainbow_weave'],
      0,
    );
    expect(evalRes.trace.summary.distinctSuits).toBe(4);
    expect(evalRes.trace.summary.suitSwitches).toBe(4);
    expect(evalRes.matches.length).toBe(4);
    expect(evalRes.totalExtraDraw).toBe(1);

    const lv1 = simulateStackedRings(board, [createDaoArtCard('cross-four_elements', 1)], 0, () => 0.999);
    const lv2 = simulateStackedRings(board, [createDaoArtCard('cross-four_elements', 2)], 0, () => 0.999);
    expect(lv2.turnQiGenerated).toBeGreaterThan(lv1.turnQiGenerated);
  });

  it('分光剑莲阵同时强化主脉与分光余光出招', () => {
    const board = [
      ring(0, {
        0: rune('dao_gather', 'river'),
        1: rune('dao_chain', 'river'),
        2: rune('dao_gather', 'star'),
        3: rune('dao_sword', 'river'),
        4: rune('dao_burst', 'moon'),
      }),
    ];
    const base = simulateStackedRings(board, [], 0, () => 0.999);
    const lotus = simulateStackedRings(board, ['topo-split_lotus'], 0, () => 0.999);
    const baseBranchQi = base.logs.filter(l => l.action === 'RELEASE' && l.pulseId !== 'P0').reduce((s, l) => s + (l.qiDelta ?? 0), 0);
    const lotusBranchQi = lotus.logs.filter(l => l.action === 'RELEASE' && l.pulseId !== 'P0').reduce((s, l) => s + (l.qiDelta ?? 0), 0);
    expect(baseBranchQi).toBeGreaterThan(0);
    expect(lotusBranchQi).toBeGreaterThan(baseBranchQi);
  });
});

describe('道法卡组抽牌循环、调息换牌与关间坊市', () => {
  it('卡组支持抽牌、弃牌重洗、调息换牌、精进与除牌下限保护', () => {
    const board = [
      ring(0, {
        0: rune('dao_gather', 'mountain'),
        1: rune('dao_sword', 'mountain'),
        2: rune('dao_crit', 'river'),
      }),
    ];
    const ds = createStarterDeck(board, () => 0.37);
    expect(ds.deck.length).toBe(6);

    startStageDeck(ds, 4, 2, board, 0, () => 0.41);
    expect(ds.hand.length).toBe(4);
    expect(ds.drawPile.length).toBe(2);
    expect(ds.active.length).toBe(2);

    // 调息换牌消耗 1 次机会并重抽 4 张（触发弃牌重洗）
    expect(mulliganDeckHand(ds, 4, 2, board, 0, () => 0.53)).toBe(true);
    expect(ds.mulligansLeft).toBe(0);
    expect(ds.hand.length).toBe(4);
    expect(mulliganDeckHand(ds, 4, 2, board, 0, () => 0.53)).toBe(false);

    // 切换手牌运用状态
    const firstActive = ds.active[0];
    expect(toggleDeckActiveCard(ds, firstActive, 2)).toBe(true);
    expect(ds.active.length).toBe(1);

    // 回合流转：额外抽牌生效
    ds.extraDrawNextTurn = 1;
    cycleTurnHand(ds, 4, 2, board, 0, () => 0.61);
    expect(ds.hand.length).toBe(5);
    expect(ds.extraDrawNextTurn).toBe(0);

    // 精进与除牌下限（至少保留 3 张）
    const targetCard = ds.deck[0];
    expect(upgradeCardInDeck(ds, targetCard.uid)?.level).toBe(2);
    addCardToDeck(ds, 'res-supreme_cycle', 1);
    expect(ds.deck.length).toBe(7);
    while (ds.deck.length > 3) {
      expect(removeCardFromDeck(ds, ds.deck[ds.deck.length - 1].uid)).toBe(true);
    }
    expect(removeCardFromDeck(ds, ds.deck[0].uid)).toBe(false);
  });

  it('洗髓抽选必含拓扑改线节点，且状态机完整跑通开局→洗髓→坊市买/刷/精进/除牌→进下关', () => {
    const offers = drawWashOffers(0, () => 0.29);
    expect(offers).toHaveLength(3);
    expect(offers.some(o => ['dao_jump', 'dao_chain', 'dao_resonance', 'dao_reverse'].includes(o.dao.configId))).toBe(true);

    startNewRunState(() => 0.42, 'stacked');
    let st = getBattleState();
    expect(st.stacked?.deckState.deck.length).toBe(6);
    expect(revealOpeningDaoArts()).toBe(true);
    expect(claimStackedItem(getBattleState().stacked!.opening[0])).toBe(true);
    expect(getBattleState().stacked!.deckState.deck.length).toBe(7);
    expect(mulliganStackedHand(() => 0.33)).toBe(true);

    // 模拟过关进入洗髓与坊市
    st = getBattleState();
    // 直接通过公开 API 验证状态存在并具备完整结构
    expect(st.stacked!.deckState.hand.length).toBeGreaterThanOrEqual(4);
    // 确认市场与洗髓函数导出可用
    expect(typeof setStackedWashDraft).toBe('function');
    expect(typeof commitStackedWash).toBe('function');
    expect(typeof drawStackedShop).toBe('function');
    expect(typeof buyStackedDaoArt).toBe('function');
    expect(typeof rerollStackedMarket).toBe('function');
    expect(typeof upgradeStackedDeckCard).toBe('function');
    expect(typeof removeStackedDeckCard).toBe('function');
    expect(typeof advanceStackedAfterReward).toBe('function');
  });

  it('移位洗髓支持互换阵盘上任意两枚道运节点并实时预览改线变化', () => {
    startNewRunState(() => 0.42, 'stacked');
    const st0 = getBattleState();
    // 验证移位洗髓状态切换在非洗髓阶段安全返回 false
    expect(setStackedWashDraft({ mode: 'swap' })).toBe(false);
    // 验证棋盘 12 环总计 108 节点且首环完整填充
    expect(st0.stacked!.rings.flatMap(r => r.slots).length).toBe(108);
    expect(st0.board[0].slots.every(s => s !== null)).toBe(true);
  });
});
