import { describe, expect, it } from 'vitest';
import { DAO_SUITS, daoArtPower } from '../src/battle/daoDeck';
import {
  advanceStackedAfterReward, applyFoeCounterDamage, getBattleState, jumpToStageState, placeSelectedOnSlot, recallSlotToHand,
  selectStackedArt, startNewRunState, startZhouTianPlayback, tickPlayback, type PlaybackOutcome,
  type PlaybackTickCallbacks,
} from '../src/battle/state';
import { resolveDaoDuel } from '../src/battle/opponent';
import { createRunRings, judgePhysique } from '../src/battle/stackedRings';
import { createDao } from '../src/config';

function seeded(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

const rng = () => 0.32;

function settleRound(onDuelResolved?: PlaybackTickCallbacks['onDuelResolved']): PlaybackOutcome {
  let outcome: PlaybackOutcome | undefined;
  for (let frame = 0; frame < 360 && !outcome; frame++) {
    tickPlayback(0.25, {
      onEmptyConduit() {},
      onBeat() {},
      onHudUpdate() {},
      onDuelResolved,
      onPlaybackComplete(_power, result) { outcome = result; },
    }, rng);
  }
  expect(outcome).toBeDefined();
  return outcome!;
}

describe('108 眼固定阵盘斗法', () => {
  it('每局从 270 枚中抽取 108 枚，只有聚灵保留底值', () => {
    const rings = createRunRings(seeded(19));
    const runes = rings.flatMap(ring => ring.slots);
    expect(rings.map(ring => ring.slots.length)).toEqual(Array(12).fill(9));
    expect(new Set(runes.map(dao => dao?.uid)).size).toBe(108);
    expect(new Set(runes.map(dao => dao?.suit))).toEqual(new Set(DAO_SUITS));
    expect(runes.every(rune => ['dao_gather', 'dao_crit', 'dao_chain', 'dao_resonance', 'dao_reverse'].includes(rune!.configId))).toBe(true);
    for (const kind of ['split', 'resonance', 'rewind'] as const) {
      expect(runes.filter(rune => rune?.ringEffect?.kind === kind).length).toBeLessThanOrEqual(10);
    }
    const focuses = runes.flatMap(rune =>
      rune?.ringEffect?.kind === 'focus' ? [rune.ringEffect.percent] : [],
    );
    for (const percent of focuses) {
      expect(percent).toBeGreaterThanOrEqual(1);
      expect(percent).toBeLessThanOrEqual(20);
      expect(focuses.filter(value => value === percent).length).toBeLessThanOrEqual(2);
    }
    for (const rune of runes) {
      const effect = rune?.ringEffect;
      if (effect?.kind === 'gather') {
        expect(effect.amount).toBeGreaterThanOrEqual(1);
        expect(effect.amount).toBeLessThanOrEqual(99);
      } else {
        expect(effect).not.toHaveProperty('amount');
      }
    }
    expect(createRunRings(seeded(19))).toEqual(rings);
    expect(createRunRings(seeded(31))).not.toEqual(rings);
  });

  it('六属性攻击值齐平时为普通4灵根，突出时按方差定级', () => {
    const slots = DAO_SUITS.map(suit => ({
      ...createDao('dao_gather', 1, 'test-gather'), suit, ringEffect: { kind: 'gather' as const, amount: 50 },
    }));
    const balanced = [{ ringIdx: 0, unlocked: true, maxSlots: 9, slots: [...slots, null, null, null] }];
    const result = judgePhysique(balanced);
    expect(result.variance).toBe(0);
    expect(result.label).toBe('普通4灵根');
    slots[0] = { ...slots[0], ringEffect: { kind: 'gather', amount: 300 } };
    const strong = judgePhysique([{ ...balanced[0], slots }]);
    expect(strong.label).toBe('天灵根');
    expect(strong.strong[0].suit).toBe('mountain');
  });

  it('必须从本轮手牌选一张，双方在同一次结算中各扣一次修为', () => {
    startNewRunState(seeded(19), 'stacked');
    const opening = getBattleState();
    const { deckState } = opening.stacked!;
    const foe = opening.opponent.stacked!;
    expect(foe.deck.hand).toContain(foe.intent);
    expect(deckState.hand).toHaveLength(4);
    expect(startZhouTianPlayback(rng)).toBeNull();
    expect(selectStackedArt(deckState.drawPile[0])).toBe(false);
    expect(selectStackedArt(deckState.hand[0])).toBe(true);
    const selected = [...deckState.hand].sort((a, b) =>
      daoArtPower(b, foe.intent.suit, opening.stacked!.trace) - daoArtPower(a, foe.intent.suit, opening.stacked!.trace),
    )[0];
    expect(selectStackedArt(selected)).toBe(true);
    const pb = startZhouTianPlayback(rng)!;
    expect(pb.duel?.art).toBe(selected);
    expect(selectStackedArt(deckState.hand[2])).toBe(false);
    expect(startZhouTianPlayback(rng)).toBeNull();

    let resolved = 0;
    expect(settleRound((attack, foeSim, playerStrike, foeStrike) => {
      resolved++;
      expect(attack.name).toBe(selected.name);
      expect(foeSim.skillName).toBe(foe.intent.name);
      expect(foeStrike.playerLoss).toBeGreaterThan(0);
      expect(playerStrike.foeLoss).toBeGreaterThan(0);
      expect(getBattleState().qi).toBe(opening.qi - foeStrike.playerLoss);
      expect(getBattleState().opponent.cultivation).toBe(opening.opponent.maxCultivation - playerStrike.foeLoss);
    })).toBe('CONTINUE');
    expect(resolved).toBe(1);
    expect(deckState.hand).toHaveLength(4);
    expect(getBattleState().stacked?.selectedArt).toBeNull();
  });

  it('过关直接开放预生成的新环，道韵和体质跨回合保留', () => {
    startNewRunState(seeded(31), 'stacked');
    const opening = getBattleState().stacked!;
    const fixed = opening.rings.map(ring => ring.slots.map(rune => rune?.uid));
    expect(placeSelectedOnSlot({ ring: 0, slot: 0 }).ok).toBe(false);
    expect(recallSlotToHand({ ring: 0, slot: 0 })).toBeNull();
    let outcome: PlaybackOutcome = 'CONTINUE';
    for (let round = 0; round < 8 && outcome === 'CONTINUE'; round++) {
      const state = getBattleState();
      const { deckState, trace } = state.stacked!;
      const foeSuit = state.opponent.stacked!.intent.suit;
      const bonus = (art: typeof deckState.hand[number]) => daoArtPower(art, foeSuit, trace);
      const best = [...deckState.hand].sort((a, b) => bonus(b) - bonus(a))[0];
      selectStackedArt(best);
      startZhouTianPlayback(rng);
      outcome = settleRound();
    }
    expect(outcome).toBe('REWARD');
    expect(advanceStackedAfterReward(rng)?.stageNumber).toBe(2);
    const next = getBattleState();
    expect(next.board).toEqual(opening.rings.slice(0, 2));
    expect(next.stacked?.rings.map(ring => ring.slots.map(rune => rune?.uid))).toEqual(fixed);
    expect(next.stacked?.physique).toBe(opening.physique);
    expect(next.qi).toBe(next.maxQi);
  });

  it('击倒魔修也要承受对方道法；双方同归于尽时陨落', () => {
    const duel = resolveDaoDuel(100, 100, 10, 15);
    expect(duel.playerStrike).toMatchObject({ foeDefeated: true, foeLoss: 15 });
    expect(duel.foeStrike).toMatchObject({ playerFallen: true, playerLoss: 10 });
    startNewRunState(seeded(19), 'stacked');
    const finalBreath = getBattleState();
    finalBreath.opponent.cultivation = 1;
    applyFoeCounterDamage(finalBreath.qi - 1);
    selectStackedArt(finalBreath.stacked!.deckState.hand[0]);
    startZhouTianPlayback(rng);
    expect(settleRound()).toBe('FALLEN');
    expect(getBattleState().qi).toBe(0);
    expect(getBattleState().opponent.cultivation).toBe(0);

    startNewRunState(seeded(19), 'stacked');
    jumpToStageState(11, seeded(84));
    const state = getBattleState();
    state.opponent.cultivation = 1;
    selectStackedArt(state.stacked!.deckState.hand[0]);
    const pb = startZhouTianPlayback(rng)!;
    expect(pb.foeSim.power).toBeGreaterThan(0);
    expect(settleRound()).toBe('ASCENDED');
    expect(getBattleState().qi).toBeLessThan(state.qi);
    expect(advanceStackedAfterReward(rng)).toBeNull();
  });
});
