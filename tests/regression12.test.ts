import { describe, expect, it } from 'vitest';
import { createDao } from '../src/config';
import { simulateBoardTick } from '../src/engine';
import { createTwelveRingBoard } from '../src/battle/twelveStages';
import { upgradeTalent } from '../src/karma';
import { createDefaultKarmaProfile, loadKarmaProfile, saveKarmaProfile } from '../src/storage';
import { resolveReleaseTier } from '../src/battle/combo';
import {
  applyFoeCounterDamage,
  applyRewardAndAdvance,
  equipBattleRelic,
  getBattleState,
  rollBreakthroughRelics,
  settleCurrentRunKarma,
  startNewRunState,
  startZhouTianPlayback,
  tickPlayback,
} from '../src/battle/state';
import { TOTAL_STAGES, TWELVE_STAGES } from '../src/battle/twelveStages';

describe('Phase 4 — 十二关全量回归（灵宝时机、3连携终结、飞升与陨落功德轮回）', () => {
  it('12 关中恰有 4 关触发大境界突破灵宝三选一（筑基/金丹/元婴/化神）', () => {
    saveKarmaProfile(createDefaultKarmaProfile());
    startNewRunState(() => 0.3);
    const breakthroughStages = TWELVE_STAGES.filter((s) => s.condenseNotice !== null).map((s) => s.stageNumber);
    expect(breakthroughStages).toEqual([2, 4, 7, 10]);

    for (const s of TWELVE_STAGES) {
      const picks = rollBreakthroughRelics(s.stageIndex, () => 0.2);
      if (s.condenseNotice) {
        expect(picks.length).toBe(3);
      } else {
        expect(picks.length).toBe(0);
      }
    }
  });

  it('3 连携释放回合触发 Tier 3（主角 cut-in + 0.4× 慢动作 + 封顶 18 剑）', () => {
    saveKarmaProfile(createDefaultKarmaProfile());
    startNewRunState(() => 0.5);
    const st = getBattleState();
    // 放 3 次分光 + 释放，确保单回合至少触发 3 次以上 release
    st.board[0].slots[0] = createDao('dao_chain', 3, 'c1');
    st.board[0].slots[1] = createDao('dao_chain', 3, 'c2');
    st.board[0].slots[2] = createDao('dao_sword', 3, 's1');
    st.board[0].slots[4] = createDao('dao_burst', 3, 'b1');

    const pb = startZhouTianPlayback(() => 0.1)!;
    expect(pb).not.toBeNull();

    let maxStreak = 0;
    let done = false;
    for (let i = 0; i < 120 && !done; i++) {
      tickPlayback(0.15, {
        onEmptyConduit: () => {},
        onBeat: (beat, bctx) => {
          if (beat.kind === 'release') maxStreak = Math.max(maxStreak, bctx.releaseStreak);
        },
        onHudUpdate: () => {},
        onPlaybackComplete: () => {
          done = true;
        },
      });
    }
    expect(done).toBe(true);
    expect(maxStreak).toBeGreaterThanOrEqual(3);
    expect(resolveReleaseTier(maxStreak)).toMatchObject({ tier: 3, volleyCount: 18, triggerCutIn: true, slowmoFactor: 0.4 });
  });

  it('飞升与陨落两种结局均正确结算功德，且升级天赋后下一世生效', () => {
    saveKarmaProfile(createDefaultKarmaProfile());
    startNewRunState(() => 0.4);
    // 推进至第 12 关并模拟通关飞升
    for (let s = 0; s < TOTAL_STAGES - 1; s++) {
      const picks = rollBreakthroughRelics(s + 1, () => 0.2);
      if (picks.length > 0) equipBattleRelic(picks[0].id);
      applyRewardAndAdvance([], 50);
    }
    expect(getBattleState().stageIndex).toBe(11);
    expect(getBattleState().relics.length).toBe(4);
    const winKarma = settleCurrentRunKarma(true);
    expect(winKarma.karmaGained).toBeGreaterThanOrEqual(100);
    expect(loadKarmaProfile().victories).toBe(1);

    // 消耗功德升级真气底蕴天赋，开启新一世验证天赋生效，再验证真气耗尽陨落
    const up = upgradeTalent(loadKarmaProfile(), 'talent_qi_foundation');
    expect(up.success).toBe(true);
    saveKarmaProfile(up.updatedProfile);

    startNewRunState(() => 0.4);
    expect(getBattleState().maxQi).toBe(125);
    const fallen = applyFoeCounterDamage(999);
    expect(fallen).toBe(true);
    expect(getBattleState().runStatus).toBe('FALLEN');
    const loseKarma = settleCurrentRunKarma(false);
    expect(loseKarma.karmaGained).toBeGreaterThanOrEqual(1);
    expect(loadKarmaProfile().totalRuns).toBe(2);

    saveKarmaProfile(createDefaultKarmaProfile());
  });

  it('周天全环模式：空 3 环必走完每环一周天并逐层升维；环中释放道韵不中断后续传导与升维', () => {
    const empty3 = createTwelveRingBoard(3);
    const simEmpty = simulateBoardTick(empty3, () => 0.5, { fullCycleMode: true });
    const ascends = simEmpty.logs.filter((l) => l.action === 'AUTO_ASCEND');
    expect(ascends.length).toBe(2);
    expect(ascends[0].toRing).toBe(1);
    expect(ascends[0].toSlot).toBe(0);
    expect(ascends[1].toRing).toBe(2);
    expect(ascends[1].toSlot).toBe(0);

    const b = createTwelveRingBoard(2);
    b[0].slots[2] = createDao('dao_sword', 1, 's0');
    b[1].slots[1] = createDao('dao_gather', 1, 'g1');
    b[1].slots[4] = createDao('dao_burst', 1, 'b1');
    const sim = simulateBoardTick(b, () => 0.99, { fullCycleMode: true });
    expect(sim.releasedCount).toBe(2);
    expect(sim.logs.some((l) => l.action === 'AUTO_ASCEND' && l.toRing === 1)).toBe(true);
    expect(sim.logs.some((l) => l.action === 'AMPLIFY' && l.ringIdx === 1)).toBe(true);
    expect(sim.logs.some((l) => l.action === 'RELEASE' && l.ringIdx === 1)).toBe(true);
  });
});
