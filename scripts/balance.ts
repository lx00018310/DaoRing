import {
  claimFreeLootTreasure,
  getBattleState,
  proceedToNextStageAfterLoot,
  quickFillActiveRing,
  startNewRunState,
  startZhouTianPlayback,
  tickPlayback,
  type PlaybackOutcome,
} from '../src/battle/state';
import { TOTAL_STAGES } from '../src/battle/twelveStages';

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function finishTurn(rng: () => number): { outcome: PlaybackOutcome; seconds: number } {
  let outcome: PlaybackOutcome | undefined;
  let frame = 0;
  for (; frame < 1000 && !outcome; frame++) {
    tickPlayback(0.15, {
      onEmptyConduit() {},
      onBeat() {},
      onHudUpdate() {},
      onPlaybackComplete(_total, result) { outcome = result; },
    }, rng);
  }
  if (!outcome) throw new Error('Playback did not complete');
  return { outcome, seconds: frame * 0.15 };
}

function median(values: number[]): string {
  if (!values.length) return '-';
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ((ordered[Math.floor((ordered.length - 1) / 2)] + ordered[mid]) / 2).toFixed(2);
}

// 只用速布新环，免费夺宝取第一个选项；记录这套打法在正式斗法规则下的表现。
function runBalance(runs: number, seedBase: number, census: boolean): void {
  const stages = Array.from({ length: TOTAL_STAGES }, () => ({
    reached: 0, cleared: 0, firstKills: 0, fallen: 0, roundLimit: 0,
    firstDamageRatios: [] as number[], clearRounds: [] as number[],
    playbackSeconds: [] as number[],
  }));
  const censusRows: number[][] = [];
  for (let run = 0; run < runs; run++) {
    const rng = seeded(seedBase + run);
    const firstPowers: number[] = [];
    startNewRunState(rng);
    for (const stage of stages) {
      stage.reached++;
      quickFillActiveRing();
      const foeCultivation = getBattleState().opponent.cultivation;
      let outcome: PlaybackOutcome = 'CONTINUE';
      let rounds = 0;
      while (outcome === 'CONTINUE' && rounds < 12) {
        const playback = startZhouTianPlayback(rng);
        if (!playback) throw new Error('Could not start battle');
        if (++rounds === 1) {
          firstPowers.push(playback.timeline.totalQi);
          stage.firstDamageRatios.push(playback.timeline.totalQi / foeCultivation);
        }
        const turn = finishTurn(rng);
        outcome = turn.outcome;
        stage.playbackSeconds.push(turn.seconds);
        if (census && run === 0 && rounds === 1) {
          const attacks = playback.timeline.beats.filter(beat => beat.kind === 'release');
          console.log(`sample seed=${seedBase} stage=${stages.indexOf(stage) + 1} releases=${attacks.length} first=${attacks[0]?.qi ?? 0} peak=${Math.max(0, ...attacks.map(a => a.qi ?? 0))} total=${playback.timeline.totalQi}`);
        }
      }
      if (outcome === 'FALLEN' || outcome === 'CONTINUE') {
        if (outcome === 'FALLEN') stage.fallen++;
        else stage.roundLimit++;
        break;
      }
      stage.cleared++;
      stage.clearRounds.push(rounds);
      if (rounds === 1) stage.firstKills++;
      if (outcome === 'ASCENDED') break;
      const loot = getBattleState().pendingLoot;
      if (!loot || !claimFreeLootTreasure(loot.foeTreasureOptions[0] ?? null).ok || !proceedToNextStageAfterLoot(rng)) {
        throw new Error('Could not claim loot and advance');
      }
    }
    if (census) censusRows.push(firstPowers);
  }
  if (census) console.log('CENSUS ' + JSON.stringify(censusRows));
  console.log(`runs=${runs} seed=${seedBase} wins=${stages[TOTAL_STAGES - 1].cleared}`);
  stages.forEach((s, i) => {
    console.log(`stage=${i + 1} reached=${s.reached} cleared=${s.cleared} firstKills=${s.firstKills} fallen=${s.fallen} roundLimit=${s.roundLimit} medFirstDamage/foeCult=${median(s.firstDamageRatios)} medClearRounds=${median(s.clearRounds)} medPlaybackSeconds=${median(s.playbackSeconds)}`);
  });
}

declare const process: { argv: string[] };
const args = process.argv.slice(2);
const census = args[0] === 'census';
const offset = census ? 1 : 0;
const runs = Number(args[offset] ?? 40);
const seed = Number(args[offset + 1] ?? (census ? 5000 : 1000));
if (!Number.isSafeInteger(runs) || runs < 1 || !Number.isSafeInteger(seed)) {
  throw new Error('Usage: npm run balance -- [census] [runs] [seed]');
}
runBalance(runs, seed, census);
