import { describe, expect, it } from 'vitest';
import { simulateBoardTick } from '../src/engine';
import { baguaBoard, findConfluence, type QiStamp } from '../src/battle/bagua';
import { JindanTrial, FOE_QI, PLAYER_QI, TURN_COST, type EnemyPalace } from '../src/battle/jindanTrial';
import { buildTimeline } from '../src/battle/timeline';
import { createDao } from '../src/config';

function formation(target: EnemyPalace = 4) {
  const trial = new JindanTrial(target);
  const positions = [[0,0],[0,1],[1,3],[2,4]];
  trial.cards.forEach((card,i) => trial.move(card,{ring:positions[i][0],slot:positions[i][1]}));
  return trial;
}

describe('金丹演武 · 同牌异阵', () => {
  it('第五拍合剑，只汇总两印一次。气束随后能亲自经过外离', () => {
    const trial = formation();
    const sim = trial.start()!;
    const arrivals = sim.logs.filter(e => e.action === 'ARRIVAL' && e.beat === 5);
    expect(arrivals.map(e => [e.pulseId,e.ringIdx,e.slotIdx])).toEqual([['P0',1,4],['P1',0,4]]);
    const releases = sim.logs.filter(e => e.action === 'RELEASE');
    expect(releases.map(e => [e.beat,e.qiDelta])).toEqual([[5,221],[15,160]]);
    expect(sim.turnQiGenerated).toBe(381);
    expect(sim.logs.filter(e => e.contributions)).toHaveLength(1);
    expect(sim.logs.find(e => e.action === 'BREAK_SEAL')?.beat).toBe(5);
    expect(sim.logs.some(e => e.action === 'SEAL')).toBe(false);
    const tl = buildTimeline(sim.logs);
    expect(tl.totalQi).toBe(381);
    expect(tl.beats.filter(e => e.kind === 'release').map(e => e.t)).toEqual([4,14]);
  });

  it('剑移至内离直接破招。仅试放时没有改变原阵', () => {
    const trial = formation();
    const sword = trial.cards[3];
    const target = { ring: 0, slot: 4 };
    const forecast = trial.preview(sword,target);
    expect(trial.location(sword)).toEqual({ring:2,slot:4});
    trial.move(sword,target);
    const sim = trial.start()!;
    expect(sim).toEqual(forecast);
    expect(sim.turnQiGenerated).toBe(26);
    expect(sim.logs.find(e => e.action === 'BREAK_SEAL')).toMatchObject({beat:5,ringIdx:0});
    expect(sim.logs.some(e => e.contributions)).toBe(false);
  });

  it('撤回升维后先封宫，第21拍实到也无法释放', () => {
    const trial = formation();
    trial.move(trial.cards[1]);
    const sim = trial.start()!;
    expect(sim.logs.find(e => e.action === 'SEAL')?.beat).toBe(6);
    expect(sim.logs.find(e => e.action === 'SILENCED')?.beat).toBe(21);
    expect(sim.turnQiGenerated).toBe(0);
    expect(trial.settle()).toMatchObject({broken:false, loss:750});
  });

  it('封坎时，打高伤与抢破招有不同的首轮收益', () => {
    const burst = formation(0);
    burst.start();
    expect(burst.settle()).toMatchObject({loss:750,broken:false,strike:{foeLoss:381}});
    const early = formation(0);
    early.move(early.cards[3],{ring:0,slot:0});
    expect(early.location(early.cards[0])).toBeUndefined();
    expect(early.start()!.logs.find(e => e.action === 'BREAK_SEAL')?.beat).toBe(1);
    expect(early.settle()).toMatchObject({loss:600,broken:true,strike:{foeLoss:22}});
    expect(early.playerQi).toBeGreaterThan(burst.playerQi);
  });

  it('拒绝重复开阵、运转中改牌及重复结算，过量伤害仅按实损吸纳', () => {
    const trial = formation();
    trial.start();
    expect(trial.start()).toBeNull();
    expect(trial.move(trial.cards[0])).toBe(false);
    expect(trial.playerQi).toBe(PLAYER_QI-TURN_COST);
    expect(trial.foeQi).toBe(FOE_QI);
    trial.settle();
    expect(trial.settle()).toBeNull();
    trial.start();
    expect(trial.settle()).toMatchObject({loss:0, strike:{playerPower:381,foeLoss:139,playerGain:49}});
    expect(trial.start()).toBeNull();
  });

  it('同一拍先封宫再处理当拍剑诀，内眼可释放但过期无法打断', () => {
    const trial = formation();
    trial.move(trial.cards[3],{ring:0,slot:4});
    const sim = simulateBoardTick(trial.board,()=>0.99,{goldenCore:{intent:{slot:4,beat:5}}});
    expect(sim.logs.filter(e => e.beat === 5 && ['SEAL','RELEASE','BREAK_SEAL'].includes(e.action)).map(e=>e.action))
      .toEqual(['SEAL','RELEASE']);
  });

  it('八拍走完一环，末眼分光的余影与主束下拍一起进入中坎', () => {
    const board = baguaBoard();
    board[0].slots[7] = createDao('dao_chain',1,'edge-split');
    const sim = simulateBoardTick(board,()=>0.99,{goldenCore:{}});
    expect(sim.logs.filter(e=>e.beat===9 && e.action==='ARRIVAL').map(e=>[e.ringIdx,e.slotIdx])).toEqual([[1,0],[1,0]]);
    expect(sim.logs.filter(e=>e.action==='ARRIVAL' && e.pulseId==='P0' && e.slotIdx===4).map(e=>e.beat)).toEqual([5,13,21]);
    expect(buildTimeline(sim.logs).pulses.find(p=>p.id==='P1')?.moves[0].to).toEqual({ring:1,slot:0});
  });
});

describe('金丹气印匹配', () => {
  const board = baguaBoard();
  board[2].slots[4] = createDao('dao_sword',1,'sword');
  function stamp(beat:number, ringIdx:number, id:string): QiStamp {
    return {beat,pulse:{id,ringIdx,slotIdx:4,baseQi:10,multiplier:1,ttl:3,stepsInCurrentRing:0,jumpCount:0,reverseCount:0}};
  }
  it('相邻拍可成，优先同拍，并列按来源编号，打乱顺序结论一致', () => {
    const stamps=[stamp(4,0,'P1'),stamp(5,1,'P0')];
    expect(findConfluence(stamps,5,board)).toEqual(stamps);
    stamps.push(stamp(5,0,'P3'),stamp(5,0,'P2'));
    const choice=[stamps[3],stamps[1]];
    expect(findConfluence(stamps,5,board)).toEqual(choice);
    expect(findConfluence(stamps.reverse(),5,board)).toEqual(choice);
  });
  it('拒绝同源、隔两拍、空外眼和封眼', () => {
    const pair=[stamp(5,0,'P1'),stamp(5,1,'P0')];
    expect(findConfluence([pair[0],stamp(5,1,'P1')],5,board)).toBeUndefined();
    expect(findConfluence([stamp(3,0,'P1'),pair[1]],5,board)).toBeUndefined();
    expect(findConfluence(pair,5,baguaBoard())).toBeUndefined();
    expect(findConfluence(pair,5,board,4)).toBeUndefined();
  });
});
