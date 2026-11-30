// ============================================================
// 斗法模式 · DOM HUD、手牌、提示与弹窗控制层
// ============================================================
import { BOARD } from '../config';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, formatQi, shortName } from './daoVisual';
import { FOE_CUTIN_FILES, FOE_CUTIN_STYLE } from './foes';
import { artifactSvg, triggerFoeCounterFx } from './render';
import { sfx } from './sfx';
import {
  applyFoeCounterDamage,
  applyRewardAndAdvance,
  currentRule,
  findTripleFusion,
  getBattleState,
  setInspectedSlot,
  setSelectedCardUid,
} from './state';
import { SLOTS_PER_RING, generateStageRewards, getStageRule, type RewardChoice } from './twelveStages';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

let toastTimer = 0;

export function toast(msg: string, ms = 2500): void {
  const toastEl = $('toast');
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

export function setHint(html: string): void {
  $('hint').innerHTML = html;
}

export function updateZoomButtonLabel(zoomIn: boolean): void {
  $('btn-zoom').textContent = zoomIn ? '🔭 拉远全境' : '🔍 拉近布阵';
}

export function updateHud(base: number, mult: number, total: number): void {
  const st = getBattleState();
  const rule = currentRule();
  $('stage-title').textContent = `第 ${rule.stageNumber} 关 · ${rule.stageTitle}`;
  const coreBadge = $('core-badge');
  coreBadge.textContent = rule.coreName
    ? `${rule.coreName}已凝（锁 ${rule.lockedRings} 环）`
    : `${rule.realmName} · ${rule.activeRingCount} 环`;

  const qiPct = Math.max(0, Math.min(100, (st.qi / Math.max(1, st.maxQi)) * 100));
  $('qi-fill').style.width = `${qiPct.toFixed(1)}%`;
  $('qi-txt').textContent = `${st.qi}/${st.maxQi}`;
  $('cost-txt').textContent = `耗气 ${rule.turnCost}`;

  $('foe-name').textContent = rule.foeName;
  $('th-txt').textContent = `破障 ${formatQi(rule.threshold)}`;
  const foePct = Math.max(0, Math.min(100, (1 - total / Math.max(1, rule.threshold)) * 100));
  $('foe-fill').style.width = `${foePct.toFixed(1)}%`;

  $('calc-base').textContent = formatQi(base);
  $('calc-mult').textContent = `×${mult.toFixed(2)}`;
  $('total-qi').textContent = formatQi(total);

  const activeSlots = rule.activeRingCount * SLOTS_PER_RING;
  $('window-tip').textContent = rule.coreName
    ? `「${rule.coreName}」不可更改（自动供能）+ 活跃 ${rule.activeRingCount} 环（${activeSlots} 位）· 共 12 关`
    : `当前活跃 ${rule.activeRingCount} 环（${activeSlots} 个道韵位）· 通关 12 关即成仙`;

  $<HTMLButtonElement>('btn-run').disabled = !!st.playback || st.runStatus !== 'PLAYING';
  $<HTMLButtonElement>('btn-fuse').disabled = !!st.playback || st.runStatus !== 'PLAYING' || !findTripleFusion();
}

export function renderHand(): void {
  const st = getBattleState();
  const handEl = $('hand');
  if (st.hand.length === 0) {
    handEl.innerHTML = '<span style="font-size:13px;color:#9cc4c0;padding:0 12px;">手牌已空 · 可点击阵中道韵收回，或直接运转周天</span>';
    updateHud(Number($('calc-base').textContent) || 10, 1.0, 0);
    return;
  }
  handEl.replaceChildren(
    ...st.hand.map((card) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `orb-card${card.uid === st.selectedCardUid ? ' sel' : ''}`;
      b.style.setProperty('--c-rgb', CATEGORY_RGB[card.category]);
      b.style.setProperty('--c-hex', CATEGORY_HEX[card.category]);
      b.innerHTML = `
        <span class="art-icon-wrap">${artifactSvg(card.configId)}</span>
        <span class="lv">${ROMAN[card.level] ?? card.level}</span>
        <span class="nm">${shortName(card)}</span>
      `;
      b.title = `${card.name} ${ROMAN[card.level]}阶：${card.description}`;
      b.onclick = () => {
        const cur = getBattleState();
        if (cur.playback || cur.runStatus !== 'PLAYING') return;
        sfx.unlock();
        if (cur.selectedCardUid === card.uid) {
          setSelectedCardUid(null);
          setHint('已取消选中。点阵中已放道韵可收回手牌，点「周天」破障。');
        } else {
          setSelectedCardUid(card.uid);
          setInspectedSlot(null);
          sfx.chime(1);
          setHint(`已执 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b>（${card.description}）· 悬停活跃星位看上下游流路，点击布入。`);
        }
        renderHand();
      };
      return b;
    }),
  );
  $<HTMLButtonElement>('btn-fuse').disabled = !!st.playback || st.runStatus !== 'PLAYING' || !findTripleFusion();
}

export function openRewardModal(): void {
  const st = getBattleState();
  const nextRule = getStageRule(st.stageIndex + 1);
  const choices: RewardChoice[] = generateStageRewards(st.stageIndex + 1, Math.random);
  const modalEl = $('modal');

  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>破障过关 · 解锁第 ${nextRule.stageNumber} 环</h2>
      <div style="font-size:14px;color:#a8d0cc;">
        下一关：<b>${nextRule.stageTitle}</b> · 破障阈值 <b>${formatQi(nextRule.threshold)}</b> · 解锁新环 <b>9 个道韵位</b>
      </div>
      ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}
      <div class="rew-grid" id="rew-grid"></div>
    </div>
  `;

  const grid = modalEl.querySelector('#rew-grid')!;
  grid.replaceChildren(
    ...choices.map((ch) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rew-card';
      btn.innerHTML = `
        <h3>${ch.title}</h3>
        <p>${ch.desc} · 调息回真气 +${ch.qiHeal}</p>
        <div class="rew-icons">
          ${ch.daos.map((d) => `<span class="rew-tag" style="color:${CATEGORY_HEX[d.category]}">${shortName(d)} ${ROMAN[d.level]}</span>`).join('')}
        </div>
      `;
      btn.onclick = () => {
        sfx.chime(4);
        const nr = applyRewardAndAdvance(ch.daos, ch.qiHeal);
        modalEl.hidden = true;
        $<HTMLSelectElement>('jump-stage').value = String(nr.stageIndex);
        updateHud(10, 1.0, 0);
        renderHand();
        toast(nr.condenseNotice ?? `已解锁第 ${nr.stageNumber} 环（+9 道韵位）`, 3200);
      };
      return btn;
    }),
  );
  modalEl.hidden = false;
}

export function openEndModal(ascended: boolean, onRestart: () => void): void {
  const st = getBattleState();
  const rule = currentRule();
  const modalEl = $('modal');
  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>${ascended ? '十二重周天圆满 · 飞升成仙' : '真气枯竭 · 道途陨落'}</h2>
      <p style="font-size:15px;line-height:1.85;color:#d6efec;">
        ${ascended ? '历经炼气、筑基、金丹、元婴、化神五重进阶，终破第 12 关天劫古魔，白日飞升！' : `止步于第 ${rule.stageNumber} 关（${rule.stageTitle}），兵解重修以图来世。`}<br/>
        最高单次周天产气：<b style="color:#ffe494">${formatQi(st.maxSingleQi)}</b>
      </p>
      <button type="button" class="primary-btn" id="btn-again">再修一世</button>
    </div>
  `;
  modalEl.querySelector('#btn-again')!.addEventListener('click', onRestart);
  modalEl.hidden = false;
}

export async function playFoeCounterCutIn(totalQi: number, onRestart: () => void): Promise<void> {
  const rule = currentRule();
  const counter = Math.round(rule.turnCost * 0.85);
  const style = FOE_CUTIN_STYLE[rule.foeArt];
  const cutinEl = $('cutin');
  const img = $<HTMLImageElement>('cutin-img');
  img.src = `assets/battle/${FOE_CUTIN_FILES[rule.foeArt]}`;
  $('cutin-foe').textContent = rule.foeName;
  $('cutin-skill').textContent = style.skill;
  cutinEl.style.setProperty('--cutin-rgb', style.rgb);
  cutinEl.style.setProperty('--cutin-accent', style.accent);
  cutinEl.hidden = false;
  $<HTMLButtonElement>('btn-run').disabled = true;
  sfx.thunder();

  await new Promise((r) => setTimeout(r, 760));
  cutinEl.hidden = true;

  triggerFoeCounterFx(style.rgb, counter);
  const fallen = applyFoeCounterDamage(counter);
  sfx.fail();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, totalQi);

  if (fallen) {
    openEndModal(false, onRestart);
  } else {
    toast(`未能破障（${formatQi(totalQi)} / ${formatQi(rule.threshold)}），${rule.foeName}施展「${style.skill}」扣真气 ${counter}！`, 3400);
    setHint('可调整活跃环道韵位置或收回重排，再次催动「周天」破障！');
  }
}
