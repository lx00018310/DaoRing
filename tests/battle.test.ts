import { describe, expect, it } from 'vitest';
import {
  ALL_DAO_IDS,
  ALL_RELIC_IDS,
  ALL_TRIBULATION_IDS,
  createDao,
  getAllStages,
  getTribulationConfig,
} from '../src/config';
import { simulateBoardTick } from '../src/engine';
import { createInitialBoard } from '../src/game';
import type { RingTrack } from '../src/types';
import {
  FOE_ART_FILES,
  FOE_CUTIN_FILES,
  FOE_CUTIN_STYLE,
  getAllFoes,
  getFoeConfig,
  type FoeArt,
} from '../src/battle/foes';
import { buildTimeline, pulseStateAt, type SlotRef } from '../src/battle/timeline';
import { createTwelveRingBoard } from '../src/battle/twelveStages';

/** 可复现的伪随机源 */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBoard(rng: () => number, rings: number): RingTrack[] {
  const board = createInitialBoard(rings);
  let uid = 0;
  board.forEach((ring) => {
    if (!ring.unlocked) return;
    for (let s = 0; s < ring.maxSlots; s++) {
      if (rng() < 0.35) continue;
      const id = ALL_DAO_IDS[Math.floor(rng() * ALL_DAO_IDS.length)];
      ring.slots[s] = createDao(id, 1 + Math.floor(rng() * 5), `t${uid++}`);
    }
  });
  return board;
}

const same = (a: SlotRef, b: SlotRef): boolean => a.ring === b.ring && a.slot === b.slot;

describe('斗法演出时间轴：只消费引擎日志', () => {
  it('600 个随机阵盘（含灵宝、天劫、五环）：演出伤害之和 = 引擎产气，路径连续', () => {
    for (let seed = 1; seed <= 600; seed++) {
      const rng = seeded(seed);
      const rings = 1 + (seed % 5);
      const board = randomBoard(rng, rings);
      const relics = ALL_RELIC_IDS.filter(() => rng() < 0.3);
      const tribulation = rng() < 0.5 ? getTribulationConfig(ALL_TRIBULATION_IDS[seed % ALL_TRIBULATION_IDS.length]) : null;
      const sim = simulateBoardTick(board, seeded(seed * 7), { relics, tribulation });
      const tl = buildTimeline(sim.logs);

      expect(tl.totalQi).toBe(sim.turnQiGenerated);
      expect(tl.releaseCount).toBe(sim.releasedCount);
      const releaseQi = tl.beats.filter((b) => b.kind === 'release').map((b) => b.qi).sort();
      const logQi = sim.logs.filter((e) => e.action === 'RELEASE').map((e) => e.qiDelta).sort();
      expect(releaseQi).toEqual(logQi);

      for (let i = 1; i < tl.beats.length; i++) {
        expect(tl.beats[i].t).toBeGreaterThanOrEqual(tl.beats[i - 1].t);
      }
      const byId = new Map(tl.pulses.map((p) => [p.id, p]));
      for (const track of tl.pulses) {
        for (let i = 1; i < track.moves.length; i++) {
          const prev = track.moves[i - 1];
          const cur = track.moves[i];
          expect(same(prev.to, cur.from)).toBe(true);
          expect(cur.t).toBeGreaterThanOrEqual(prev.t + 1);
        }
        if (track.parentId) {
          const parent = byId.get(track.parentId)!;
          const at = pulseStateAt(parent, track.birth);
          expect(at).not.toBeNull();
          expect(same(at!.move ? at!.move.from : at!.at, track.start)).toBe(true);
        }
        if (track.end) {
          const last = track.moves[track.moves.length - 1];
          const endAt = last ? last.to : track.start;
          expect(same(endAt, track.end.at)).toBe(true);
        }
      }
    }
  });

  it('初期建议阵（空→聚灵→空→灵爆）产气 43，单股能量走 3 拍后释放', () => {
    const board = createInitialBoard(1);
    board[0].slots[1] = createDao('dao_gather', 1, 'g');
    board[0].slots[3] = createDao('dao_burst', 1, 'b');
    const sim = simulateBoardTick(board, () => 0.4);
    const tl = buildTimeline(sim.logs);
    expect(tl.totalQi).toBe(43);
    expect(tl.pulses).toHaveLength(1);
    expect(tl.pulses[0].end).toEqual({ t: 3, kind: 'release', at: { ring: 0, slot: 3 } });
    expect(tl.pulses[0].power.some((p) => p.baseQi === 30)).toBe(true);
  });

  it('分光子束从母束所在阵眼飞出，落到引擎给出的槽位', () => {
    const board = createInitialBoard(1);
    board[0].slots[0] = createDao('dao_chain', 1, 'c');
    board[0].slots[2] = createDao('dao_burst', 1, 'b');
    const sim = simulateBoardTick(board, () => 0.99);
    const tl = buildTimeline(sim.logs);
    const child = tl.pulses.find((p) => p.parentId === 'P0')!;
    expect(child.start).toEqual({ ring: 0, slot: 0 });
    expect(child.moves[0]).toEqual({ t: 0, from: { ring: 0, slot: 0 }, to: { ring: 0, slot: 1 }, kind: 'split' });
    expect(tl.beats.find((b) => b.kind === 'split')?.text).toBe('分光 ×1');
  });

  it('四分光压力阵打满 2000 Tick：时间轴仍可构建且总产气一致', () => {
    const board = createInitialBoard(1);
    for (let s = 0; s < 4; s++) board[0].slots[s] = createDao('dao_chain', 1, `c${s}`);
    const sim = simulateBoardTick(board, () => 0.4);
    const tl = buildTimeline(sim.logs);
    expect(tl.totalQi).toBe(sim.turnQiGenerated);
    expect(tl.tickLimited).toBe(true);
  });

  it('全环演出还原暴击与升维的加法倍率以及分光余影实际属性', () => {
    const board = createTwelveRingBoard(2);
    board[0].slots[0] = createDao('dao_gather', 1, 'full_gather');
    board[0].slots[1] = createDao('dao_crit', 1, 'full_crit');
    board[0].slots[2] = createDao('dao_chain', 1, 'full_chain');
    board[0].slots[3] = createDao('dao_jump', 1, 'full_jump');
    board[1].slots[4] = createDao('dao_burst', 1, 'full_burst');
    const sim = simulateBoardTick(board, () => 0, { fullCycleMode: true });
    const tl = buildTimeline(sim.logs);
    const main = tl.pulses.find((pulse) => pulse.id === 'P0')!;
    const child = tl.pulses.find((pulse) => pulse.id === 'P1')!;

    expect(pulseStateAt(main, 1)?.power.multiplier).toBeCloseTo(2.47);
    expect(child.power[0]).toMatchObject({ baseQi: 15, multiplier: 1.61 });
    expect(pulseStateAt(main, 3)?.power).toMatchObject({ baseQi: 45 });
    expect(pulseStateAt(main, 3)?.power.multiplier).toBeCloseTo(3.02);
    expect(tl.totalQi).toBe(sim.turnQiGenerated);
  });
});

describe('斗法敌人与 21:9 特写配置完整性', () => {
  it('15 个基础关卡均有对应敌人，且所有立绘与特写配置齐全', () => {
    const foes = getAllFoes();
    expect(foes.length).toBeGreaterThanOrEqual(15);
    for (const stage of getAllStages()) {
      const foe = getFoeConfig(stage.realm, stage.subStage);
      expect(foe.name).toBeTruthy();
      expect(FOE_ART_FILES[foe.art]).toBeTruthy();
      expect(FOE_CUTIN_FILES[foe.art]).toBeTruthy();
      expect(FOE_CUTIN_STYLE[foe.art].skill).toBeTruthy();
    }
    const arts = Object.keys(FOE_ART_FILES) as FoeArt[];
    for (const art of arts) {
      expect(FOE_CUTIN_FILES[art]).toMatch(/^cutin_.*\.webp$/);
      expect(FOE_CUTIN_STYLE[art].rgb).toMatch(/^\d+,\d+,\d+$/);
    }
  });
});
