import { PALACES, RINGS, palaceName } from './bagua';
import { orbArtPath, shortName } from './daoVisual';
import { JindanTrial, TURN_COST, type EnemyPalace } from './jindanTrial';
import { sfx } from './sfx';
import type { DaoRhyme, SimulationLogEntry, SimulationResult } from '../types';

type Eye = { ring: number; slot: number };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const board = $('board');
const canvas = $<HTMLCanvasElement>('paths');
const ctx = canvas.getContext('2d')!;
const run = $<HTMLButtonElement>('run');
const skip = $<HTMLButtonElement>('skip');
const enemy = $<HTMLSelectElement>('enemy');
const eyes: HTMLButtonElement[][] = [];
const cardButtons: HTMLButtonElement[] = [];
let trial = new JindanTrial();
let selected: DaoRhyme | undefined;
let inspected: Eye | undefined;
let forecast = trial.preview();
let beats: SimulationLogEntry[][] = [];
let playingBeat = 0;
let elapsed = 0;
let interval = 0;
let lastFrame = 0;
let frameId = 0;
let speed = 1;
let total = 0;
let resultText = '';
const guide: Record<string, string> = {
  dao_chain: '分光生出一束短命余影，下一拍与主束一同向前。',
  dao_jump: '本眼每轮引渡首束。下一拍到外一环的顺行下一宫，其余气束留在原环。',
  dao_gather: '每股经过此眼的气束增加 20 基础气。放在出剑或合气之前。',
  dao_sword: '气束经过即出剑。放在外环时，金丹还可引两股气提前出剑。',
};

function point(slot: number, radius: number) {
  const angle = slot * Math.PI / 4 - Math.PI / 2;
  return { x: 50 + radius * Math.cos(angle), y: 50 + radius * Math.sin(angle) };
}
const position = (ring: number, slot: number) => point(slot, 16 + ring * 12);
function anchor(el: HTMLElement, p: { x: number; y: number }) {
  el.style.left = p.x + '%';
  el.style.top = p.y + '%';
}

function selectCard(card: DaoRhyme) {
  if (!trial.ready) return;
  selected = selected === card ? undefined : card;
  inspected = selected && trial.location(selected);
  refresh();
}

function placeCard(card: DaoRhyme, ref: Eye) {
  if (!trial.move(card,ref)) return;
  sfx.place();
  selected = undefined;
  forecast = trial.preview();
  refresh();
  inspect(ref);
}

function dragCard(event: DragEvent, card?: DaoRhyme | null) {
  if (!trial.ready || !card || !event.dataTransfer) { event.preventDefault(); return; }
  event.dataTransfer.setData('application/x-daoring-card',card.uid);
  event.dataTransfer.effectAllowed = 'move';
}

function inspect(ref?: Eye) {
  inspected = ref;
  if (!trial.ready) return;
  const label = $('inspection');
  if (ref) {
    const { ring, slot } = ref;
    const preview = selected ? trial.preview(selected,ref) : forecast;
    const arrivals = preview.logs.filter(e => e.action === 'ARRIVAL' && e.ringIdx === ring && e.slotIdx === slot);
    const release = preview.logs.find(e => e.contributions && e.slotIdx === slot && ring === 2);
    label.textContent = palaceName(ring, slot) + (selected ? `试放${shortName(selected)} · ` : ' · ') + (arrivals.length ? `气束最早第${arrivals[0].beat}拍经过` : '本轮无气束亲至')
      + (release ? `，金丹第${release.beat}拍引动此眼` : '') + '。';
  } else {
    label.textContent = selected ? `已选${selected.name}，点阵眼放置，点已有道韵可以替换。` : '点选一张道韵，再点阵眼布置。由北坎起气，顺时针运行。';
  }
  draw();
}

for (let s = 0; s < PALACES.length; s++) {
  const label = document.createElement('span');
  label.className = 'compass';
  label.textContent = PALACES[s];
  anchor(label, point(s, 48));
  board.append(label);
}
for (let ring = 0; ring < RINGS.length; ring++) {
  eyes[ring] = [];
  for (let slot = 0; slot < PALACES.length; slot++) {
    const ref = { ring, slot };
    const button = document.createElement('button');
    button.className = 'eye';
    button.type = 'button';
    anchor(button, position(ring, slot));
    button.addEventListener('mouseenter', () => inspect(ref));
    button.addEventListener('focus', () => inspect(ref));
    button.addEventListener('click', () => {
      if (!trial.ready) return;
      const card = trial.board[ring].slots[slot];
      if (selected) placeCard(selected,ref);
      else if (card) selectCard(card);
    });
    button.addEventListener('dragstart', event => dragCard(event, trial.board[ring].slots[slot]));
    button.addEventListener('dragover', event => {
      if (trial.ready && event.dataTransfer?.types.includes('application/x-daoring-card')) event.preventDefault();
    });
    button.addEventListener('drop', event => {
      const card = trial.cards.find(c => c.uid === event.dataTransfer?.getData('application/x-daoring-card'));
      if (card) { event.preventDefault(); placeCard(card,ref); }
    });
    board.append(button);
    eyes[ring].push(button);
  }
}
for (let i = 0; i < trial.cards.length; i++) {
  const card = trial.cards[i];
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'card';
  const img = document.createElement('img');
  img.src = orbArtPath(card.configId);
  img.alt = '';
  img.draggable = false;
  const name = document.createElement('b');
  name.textContent = shortName(card);
  button.append(img, name, document.createElement('small'));
  button.setAttribute('aria-label', card.name);
  button.addEventListener('dragstart', event => dragCard(event,trial.cards[i]));
  button.addEventListener('click', () => selectCard(trial.cards[i]));
  $('cards').append(button);
  cardButtons.push(button);
}

function refresh() {
  const live = !!trial.active;
  for (const [r, row] of eyes.entries()) for (const [s, el] of row.entries()) {
    const card = trial.board[r].slots[s];
    el.textContent = card ? shortName(card) : RINGS[r];
    el.setAttribute('aria-label', palaceName(r,s) + ' · ' + (card?.name ?? '空眼'));
    el.classList.toggle('loaded', !!card);
    el.classList.toggle('picked', !!selected && selected === card);
    el.classList.toggle('target', r === 2 && s === trial.enemy);
    el.disabled = !trial.ready;
    el.draggable = trial.ready && !!card;
  }
  trial.cards.forEach((card, i) => {
    const where = trial.location(card);
    const el = cardButtons[i];
    el.querySelector('small')!.textContent = where ? palaceName(where.ring, where.slot) : '手中';
    el.setAttribute('aria-pressed', String(card === selected));
    el.draggable = trial.ready;
    el.disabled = !trial.ready;
  });
  $('card-tip').textContent = selected ? guide[selected.configId] : '选择道韵可以查看走向。阵上的牌也可直接换位。';
  $<HTMLButtonElement>('recall').disabled = !trial.ready || !selected || !trial.location(selected);
  run.disabled = !trial.ready || !trial.cards.some(c => trial.location(c));
  run.textContent = live ? '周天运转中' : '运转周天';
  run.title = `运阵消耗 ${TURN_COST} 修为`;
  skip.disabled = !live;
  enemy.disabled = live;
  $<HTMLButtonElement>('reset').disabled = live;
  $('player-qi').textContent = String(trial.playerQi);
  $('foe-qi').textContent = String(trial.foeQi);
  $('power').textContent = String(total);
  const slot = PALACES[trial.enemy];
  $('intent').textContent = `第六拍封外${slot}。第五拍结束前在任一环的${slot}宫出招，可打断封印。`;
  $('foe-board').textContent = `内艮聚灵、内震锋芒、内巽灵爆。基础反击 ${trial.baseCounter}，封宫成功后升至 ${Math.round(trial.baseCounter * 1.25)}。`;
  $('recap').textContent = resultText || `每周天耗 ${TURN_COST} 修为。此战可重复试玩。`;
  if (!live) $('phase').textContent = trial.foeQi <= 0 ? '斗法胜' : trial.playerQi <= 0 ? '修为耗尽' : `第 ${trial.round} 周天 · 布阵`;
  inspect(inspected);
}

function line(from: {x:number; y:number}, to: {x:number; y:number}, color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}
function draw(progress = 0) {
  const scale = canvas.width / 100;
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,100,100);
  for (const radius of [16,28,40,44,45]) {
    ctx.beginPath();
    ctx.strokeStyle = radius > 40 ? '#e2c48e80' : '#bdeac47a';
    ctx.lineWidth = radius > 40 ? .17 : .32;
    ctx.arc(50,50,radius,0,Math.PI*2);
    ctx.stroke();
  }
  for (let i=0;i<64;i++) {
    line(point(i/8,44.1),point(i/8,i%8 === 0 ? 46 : 44.6),'#debe8380',.15);
    if (i%8===0) line(point(i/8,6), point(i/8,43),'#a6d3b448',.19);
  }
  if (!trial.active) {
    if (!trial.ready || !inspected) return;
    const {ring,slot} = inspected;
    const card = selected ?? trial.board[ring].slots[slot];
    if (card?.configId === 'dao_jump' && ring < 2) {
      const from = position(ring,slot), to = position(ring+1,(slot+1)%8);
      line(from,to,'#99ffde',.6);
      const angle = Math.atan2(to.y-from.y,to.x-from.x);
      const tip = {x: to.x-4.8*Math.cos(angle), y:to.y-4.8*Math.sin(angle)};
      for (const a of [-.55,.55]) line(tip,{x:tip.x-2.6*Math.cos(angle+a),y:tip.y-2.6*Math.sin(angle+a)},'#99ffde',.6);
    }
    return;
  }
  const events = beats[playingBeat] ?? [];
  const next = beats[playingBeat+1] ?? [];
  for (const e of events.filter(e => e.action === 'ARRIVAL')) {
    const dest = next.find(n => n.action === 'ARRIVAL' && n.pulseId === e.pulseId);
    const from = position(e.ringIdx,e.slotIdx);
    const to = dest ? position(dest.ringIdx,dest.slotIdx) : from;
    const p = {x:from.x+(to.x-from.x)*progress,y:from.y+(to.y-from.y)*progress};
    const color = e.pulseId === 'P0' ? '#ffe196' : '#80ffe2';
    line(from,p,color,.75);
    ctx.beginPath(); ctx.arc(p.x,p.y,1.3,0,Math.PI*2); ctx.fillStyle = color; ctx.fill();
  }
  const combo = events.find(e => e.contributions);
  if (combo) line({x:50,y:50}, position(2,combo.slotIdx),'#ffe7a2',1.3);
}

function log(text: string) {
  const entry = document.createElement('li');
  entry.textContent = text;
  $('log').append(entry);
}
function highlightBeat(n: number, audible: boolean) {
  const events = beats[n];
  for (const el of eyes.flat()) el.classList.remove('lit','released');
  $('core').classList.toggle('flare', events.some(e => e.contributions));
  const notes: string[] = [];
  for (const e of events) {
    const el = eyes[e.ringIdx][e.slotIdx];
    const name = palaceName(e.ringIdx,e.slotIdx);
    if (e.action === 'ARRIVAL') el.classList.add('lit');
    if (e.action === 'RELEASE') {
      total += e.qiDelta!;
      el.classList.add('released');
      const text = e.contributions ? `金丹合剑 · 两路 ${e.contributions.map(v=>+v.toFixed(2)).join(' + ')}，${name}万剑 +${e.qiDelta}` : `${name}出剑 +${e.qiDelta}`;
      notes.push(text);
      if (audible) {
        if (e.contributions) sfx.boom(); else sfx.sword();
        const num = document.createElement('b');
        num.className = 'flight';
        num.textContent = '+' + e.qiDelta;
        anchor(num,position(e.ringIdx,e.slotIdx));
        board.append(num);
        num.addEventListener('animationend',()=>num.remove(),{once:true});
      }
    }
    if (e.action === 'SEAL') { el.classList.add('sealed'); notes.push(e.detail); }
    if (e.action === 'BREAK_SEAL') notes.push(e.detail);
    if (e.action === 'CHAIN_SPLIT') notes.push(`${name}分光，余影随行`);
    if (e.action === 'FORCE_JUMP' && e.toRing !== undefined) notes.push(`${name}升维 → ${palaceName(e.toRing,e.toSlot!)}`);
    if (e.action === 'AMPLIFY' && e.baseQiDelta) notes.push(`${name}聚灵 +${e.baseQiDelta}`);
    if (e.action === 'SILENCED') notes.push(`${name}被封，未能发动`);
  }
  const arrivals = events.filter(e => e.action === 'ARRIVAL').map(e => (e.pulseId === 'P0' ? '主束' : '余影') + palaceName(e.ringIdx,e.slotIdx));
  log(`第${n}拍 · ${[...arrivals, ...notes].join('，')}`);
  if (notes.length) $('recap').textContent = notes.join('。');
  $('phase').textContent = `第 ${trial.round} 周天 · 第 ${n} 拍`;
  $('power').textContent = String(total);
}
function complete() {
  const result = trial.settle();
  if (!result) return;
  cancelAnimationFrame(frameId);
  const {strike, loss} = result;
  const settlement = `齐射实伤 ${strike.foeLoss} · 吸纳 ${strike.playerGain} · 反击受损 ${loss}`;
  resultText = `第${result.round}周天 · ${result.text}。\n${settlement}`;
  if (!trial.foeQi) resultText += '。魔修落败，演武获胜。';
  if (!trial.playerQi) resultText += '。修为耗尽，可重开调阵。';
  log(settlement);
  if (!trial.ready) $('inspection').textContent = '本场演武已结束。重开此战可保留排布，重新比较结果。';
  $('core').classList.remove('flare');
  clearEyes();
  refresh();
  draw();
}
function clearEyes() {
  $('salvo').hidden = true;
  for (const el of eyes.flat()) el.classList.remove('sealed','released','lit');
}
function frame(time: number) {
  if (!trial.active) return;
  elapsed += (time-lastFrame)*speed;
  lastFrame = time;
  while (elapsed >= interval) {
    elapsed -= interval;
    if (++playingBeat > beats.length) { complete(); return; }
    if (playingBeat === beats.length) {
      $('phase').textContent = '周天收束 · 齐射';
      $('recap').textContent = total ? `万剑齐发 · 本轮威压 ${total}` : '阵中无剑应招，魔修将反击。';
      $('salvo').textContent = total ? `齐射 ${total}` : '封招落定';
      $('salvo').hidden = false;
      if (total) sfx.hit();
      interval = 520;
      continue;
    }
    highlightBeat(playingBeat,true);
    interval = beatDuration();
  }
  draw(Math.min(1,elapsed/interval));
  frameId = requestAnimationFrame(frame);
}
function beatDuration() { return beats[playingBeat].some(e => e.contributions) ? 670 : 390; }
function begin(sim: SimulationResult) {
  const max = sim.logs.at(-1)!.beat!;
  beats = Array.from({length:max+1},()=>[]);
  for (const e of sim.logs) beats[e.beat!].push(e);
  $('log').replaceChildren();
  clearEyes();
  selected = undefined;
  inspected = undefined;
  playingBeat = 1;
  total = 0;
  elapsed = 0;
  lastFrame = performance.now();
  resultText = '灵气自内坎起行。';
  $('inspection').textContent = '阵眼随到达的气束点亮。金色为主束，青色为余影。';
  refresh();
  highlightBeat(1,true);
  interval = beatDuration();
  frameId = requestAnimationFrame(frame);
}
run.onclick = () => { const sim = trial.start(); if (sim) { sfx.chime(); begin(sim); } };
skip.onclick = () => {
  if (!trial.active) return;
  while (playingBeat+1 < beats.length) highlightBeat(++playingBeat,false);
  complete();
};
$('speed').onclick = () => { speed = speed === 1 ? 2 : 1; $('speed').textContent = speed+'×'; };
$('recall').onclick = () => {
  if (selected && trial.move(selected)) {
    selected = undefined;
    forecast = trial.preview();
    refresh();
  }
};
function restart(keepLayout: boolean) {
  const previous = trial;
  trial = new JindanTrial(Number(enemy.value) as EnemyPalace);
  if (keepLayout) previous.cards.forEach((card,i) => trial.move(trial.cards[i],previous.location(card)));
  forecast = trial.preview();
  total = 0;
  selected = undefined;
  inspected = undefined;
  resultText = '';
  $('log').replaceChildren();
  clearEyes();
  refresh();
}
enemy.onchange = () => restart(true);
$('reset').onclick = () => restart(true);
const dialog = $<HTMLDialogElement>('rule-dialog');
$('core').onclick = () => dialog.showModal();
$('close-rule').onclick = () => dialog.close();
new ResizeObserver(() => {
  canvas.width = canvas.height = Math.max(1,Math.round(canvas.clientWidth * devicePixelRatio));
  draw();
}).observe(board);
refresh();
