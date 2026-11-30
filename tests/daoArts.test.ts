import { describe, expect, it } from 'vitest';
import {
  DaoArtSession,
  createStarterDeck,
  previewCombo,
  synthesizeDaoArts,
  type RhymeItem,
} from '../src/battle/daoArtEngine';

function makeRhymes(specs: [RhymeItem['type'], number?][]): RhymeItem[] {
  return specs.map(([type, tier = 1], idx) => ({
    uid: `test_${type}_${idx}`,
    type,
    tier,
  }));
}

describe('仙侠浮空道法核心引擎 (DaoArtEngine)', () => {
  it('抽牌道韵自动凝法：炼气期凝出青竹剑阵/太虚云海/极境赤雷，筑基期解封颠倒五行迷阵', () => {
    const drawn = makeRhymes([
      ['sword', 1],
      ['split', 1],
      ['mist', 1],
      ['mist', 1],
      ['thunder', 1],
      ['edge', 1],
    ]);
    const artsRealm0 = synthesizeDaoArts(drawn, 0);
    const ids0 = artsRealm0.map((a) => a.recipeId);
    expect(ids0).toContain('art_bamboo_sword_array');
    expect(ids0).toContain('art_taixu_cloud');
    expect(ids0).toContain('art_crimson_thunder');

    const mistReverse = makeRhymes([
      ['mist', 1],
      ['reverse', 1],
    ]);
    // 炼气期未解封颠倒五行迷阵，应拆为两个基础道法
    expect(synthesizeDaoArts(mistReverse, 0).map((a) => a.recipeId)).not.toContain('art_five_elements_mist');
    // 筑基期（realm=1）解封颠倒五行迷阵
    expect(synthesizeDaoArts(mistReverse, 1).map((a) => a.recipeId)).toContain('art_five_elements_mist');
  });

  it('高阶道韵凝法威力显著提升（五合一生阶收益）', () => {
    const low = synthesizeDaoArts(makeRhymes([['sword', 1], ['split', 1]]), 0)[0];
    const high = synthesizeDaoArts(makeRhymes([['sword', 2], ['split', 1]]), 0)[0];
    expect(high.maxTier).toBe(2);
    expect(high.baseQi).toBeGreaterThan(low.baseQi * 1.5);
  });

  it('手动连招顺位决定威能：云→剑→雷 触发完整化学反应，远高于逆序 雷→剑→云', () => {
    const arts = synthesizeDaoArts(
      makeRhymes([
        ['mist', 1],
        ['mist', 1],
        ['sword', 1],
        ['split', 1],
        ['thunder', 1],
        ['edge', 1],
      ]),
      0,
    );
    const mist = arts.find((a) => a.recipeId === 'art_taixu_cloud')!;
    const sword = arts.find((a) => a.recipeId === 'art_bamboo_sword_array')!;
    const thunder = arts.find((a) => a.recipeId === 'art_crimson_thunder')!;

    const forward = previewCombo([mist, sword, thunder], 0, 110);
    const backward = previewCombo([thunder, sword, mist], 0, 110);

    expect(forward.resonances.map((r) => r.name)).toEqual(
      expect.arrayContaining(['云起生势', '雾中藏剑', '剑引天雷', '极境收官']),
    );
    expect(forward.estimatedDamage).toBeGreaterThan(backward.estimatedDamage * 1.5);
  });

  it('岁月回溯：紧跟主力道法后施放，会追加一条回溯重演步骤', () => {
    const session = new DaoArtSession(() => 0.99);
    const arts = synthesizeDaoArts(
      makeRhymes([
        ['sword', 1],
        ['split', 1],
        ['reverse', 1],
      ]),
      0,
    );
    session.floatingArts = arts;
    const sword = arts.find((a) => a.recipeId === 'art_bamboo_sword_array')!;
    const rev = arts.find((a) => a.recipeId === 'basic_reverse')!;
    session.toggleSelectArt(sword.uid);
    session.toggleSelectArt(rev.uid);

    const outcome = session.castSelectedCombo();
    expect(outcome).not.toBeNull();
    expect(outcome!.steps.some((s) => s.isEcho && s.art.recipeId === 'art_bamboo_sword_array')).toBe(true);
  });

  it('完整闭环：破障后进入洞府休整期，支持拾取道韵与手动 5 合 1 升阶，且精确计算占比变化', () => {
    const session = new DaoArtSession(() => 0.42);
    expect(createStarterDeck().length).toBe(15);

    // 构造强力三连确保破障进入 REST 阶段
    session.floatingArts = synthesizeDaoArts(
      makeRhymes([
        ['mist', 1],
        ['mist', 1],
        ['sword', 1],
        ['split', 1],
        ['thunder', 1],
        ['edge', 1],
      ]),
      0,
    );
    for (const art of session.floatingArts.slice(0, 3)) {
      session.toggleSelectArt(art.uid);
    }
    const outcome = session.castSelectedCombo();
    expect(outcome?.broken).toBe(true);
    expect(session.phase).toBe('REST');
    expect(session.pendingLoot.length).toBe(3);

    // 选一个战利品包，并补足 5 枚剑韵Ⅰ测试五合一
    const pickRes = session.chooseLoot(session.pendingLoot[0].id);
    expect(pickRes.success).toBe(true);
    session.deck.push(
      { uid: 'extra_sw_1', type: 'sword', tier: 1 },
      { uid: 'extra_sw_2', type: 'sword', tier: 1 },
    );
    const candidates = session.getFusionCandidates();
    const swordCand = candidates.find((c) => c.type === 'sword' && c.tier === 1);
    expect(swordCand).toBeDefined();
    expect(swordCand!.powerAfter).toBeGreaterThan(swordCand!.powerBefore * 2);
    expect(swordCand!.shareAfter).toBeLessThan(swordCand!.shareBefore);

    const beforeLen = session.deck.length;
    const fuseRes = session.fuseFiveRhymes('sword', 1);
    expect(fuseRes.success).toBe(true);
    expect(session.deck.length).toBe(beforeLen - 4);
    expect(session.deck.some((r) => r.type === 'sword' && r.tier === 2)).toBe(true);

    // 出关进入下一小关
    const adv = session.leaveRestAndAdvance();
    expect(adv.advanced).toBe(true);
    expect(session.phase).toBe('FIGHT');
    expect(session.subStage).toBe(1);
    expect(session.floatingArts.length).toBeGreaterThan(0);
  });
});
