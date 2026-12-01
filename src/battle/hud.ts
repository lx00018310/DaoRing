// ============================================================
// 斗法模式 · DOM HUD、本世总修为滚动、道韵升阶过关弹窗与连击/特写控制层
// （已移除参悟天赋面板与连携账本）
// ============================================================
import { BOARD, getRelicConfig } from '../config';
import { CATEGORY_HEX, CATEGORY_RGB, ROMAN, formatQi, shortName } from './daoVisual';
import { FOE_CUTIN_FILES, FOE_CUTIN_STYLE } from './foes';
import { getHeroArtStyle } from './heroArts';
import { artifactSvg, triggerFoeCounterFx } from './render';
import { sfx } from './sfx';
import {
  advanceStageAfterUpgrades,
  applyFoeCounterDamage,
  currentRule,
  findTripleFusion,
  getBattleState,
  getStageUpgradeChoices,
  setInspectedSlot,
  setSelectedCardUid,
  settleCurrentRunKarma,
  type DaoUpgradeOption,
} from './state';
import { SLOTS_PER_RING, getStageRule } from './twelveStages';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

let toastTimer = 0;
let cultAnimRaf = 0;
let displayedCult = 0;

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

export function animateTotalCultivation(prev: number, next: number, crossedMilestone: number | null): void {
  window.cancelAnimationFrame(cultAnimRaf);
  const el = $('cult-val');
  const start = performance.now();
  const dur = 320;
  const from = Math.max(displayedCult, prev);

  if (crossedMilestone) {
    sfx.chime(4);
    el.classList.remove('milestone');
    void el.offsetWidth;
    el.classList.add('milestone');
    toast(`本世总修为突破 ${formatQi(crossedMilestone)}！`, 2600);
  }

  const tick = (now: number) => {
    const u = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - u, 3);
    displayedCult = Math.round(from + (next - from) * eased);
    el.textContent = formatQi(displayedCult);
    if (u < 1) {
      cultAnimRaf = requestAnimationFrame(tick);
    } else {
      displayedCult = next;
      el.textContent = formatQi(next);
    }
  };
  cultAnimRaf = requestAnimationFrame(tick);
}

export function resetDisplayedCultivation(): void {
  window.cancelAnimationFrame(cultAnimRaf);
  displayedCult = 0;
  $('cult-val').textContent = '0';
  $('cult-val').classList.remove('milestone');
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

  const relicBox = $('relics-bar');
  relicBox.replaceChildren(
    ...st.relics.map((id) => {
      const cfg = getRelicConfig(id);
      const chip = document.createElement('span');
      chip.className = 'relic-chip';
      chip.textContent = cfg.name.slice(0, 1);
      chip.title = `${cfg.name}：${cfg.description}`;
      return chip;
    }),
  );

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
          setHint(`已执 <b style="color:${CATEGORY_HEX[card.category]}">${card.name}</b>（${card.description}）· 点击星位布入。`);
        }
        renderHand();
      };
      return b;
    }),
  );
  $<HTMLButtonElement>('btn-fuse').disabled = !!st.playback || st.runStatus !== 'PLAYING' || !findTripleFusion();
}

/** 过关弹窗：简明升级 1 枚功能性道韵 + 1 枚攻击性道韵（展示法器图标与升级后效果） */
export function openRewardModal(): void {
  const st = getBattleState();
  const nextRule = getStageRule(st.stageIndex + 1);
  const { functional, offensive } = getStageUpgradeChoices(Math.random);
  const modalEl = $('modal');

  let pickedFunc: string | null = null;
  let pickedOff: string | null = null;

  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>破障过关 · 道韵升阶</h2>
      <div style="font-size:14px;color:#a8d0cc;">
        下一关：<b>${nextRule.stageTitle}</b> · 破障 <b>${formatQi(nextRule.threshold)}</b> · 解锁新环 <b>9 个道韵位</b>
      </div>
      ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}

      <div class="sec-kicker">一、选择 1 枚功能性道韵升阶（传导 / 增幅）</div>
      <div class="rew-grid" id="func-grid"></div>

      <div class="sec-kicker">二、选择 1 枚攻击性道韵升阶（万剑 / 灵爆）</div>
      <div class="rew-grid two-col" id="off-grid"></div>

      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="primary-btn" id="btn-confirm-upgrade" disabled>请各选 1 枚道韵</button>
      </div>
    </div>
  `;

  const confirmBtn = modalEl.querySelector<HTMLButtonElement>('#btn-confirm-upgrade')!;
  const syncConfirm = () => {
    const ready = !!pickedFunc && !!pickedOff;
    confirmBtn.disabled = !ready;
    confirmBtn.textContent = ready ? `确认升阶 · 踏入第 ${nextRule.stageNumber} 关` : '请各选 1 枚道韵';
  };

  const makeCard = (opt: DaoUpgradeOption, onPick: () => void): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rew-card upgrade-card';
    const tierBadge = opt.fromLevel === 0
      ? `新获 ${ROMAN[opt.toLevel]}阶 · 入手 +1`
      : opt.fromLevel >= 5
        ? `满阶 ${ROMAN[5]}阶 · 入手 +1`
        : `${ROMAN[opt.fromLevel]}阶 → ${ROMAN[opt.toLevel]}阶 · 入手 +1`;
    btn.innerHTML = `
      <div class="upg-head">
        <span class="upg-icon">${artifactSvg(opt.configId)}</span>
        <div>
          <h3 style="color:${CATEGORY_HEX[opt.category]};margin:0;">${opt.name}</h3>
          <span class="upg-tier">${tierBadge}</span>
        </div>
      </div>
      <p class="upg-desc">${opt.description}</p>
    `;
    btn.onclick = onPick;
    return btn;
  };

  const fGrid = modalEl.querySelector('#func-grid')!;
  fGrid.replaceChildren(
    ...functional.map((opt) => {
      const btn = makeCard(opt, () => {
        sfx.chime(2);
        pickedFunc = opt.configId;
        fGrid.querySelectorAll('button').forEach((b) => b.classList.remove('chosen'));
        btn.classList.add('chosen');
        syncConfirm();
      });
      return btn;
    }),
  );

  const oGrid = modalEl.querySelector('#off-grid')!;
  oGrid.replaceChildren(
    ...offensive.map((opt) => {
      const btn = makeCard(opt, () => {
        sfx.chime(3);
        pickedOff = opt.configId;
        oGrid.querySelectorAll('button').forEach((b) => b.classList.remove('chosen'));
        btn.classList.add('chosen');
        syncConfirm();
      });
      return btn;
    }),
  );

  confirmBtn.addEventListener('click', () => {
    if (!pickedFunc || !pickedOff) return;
    sfx.win();
    const nr = advanceStageAfterUpgrades(pickedFunc, pickedOff);
    modalEl.hidden = true;
    $<HTMLSelectElement>('jump-stage').value = String(nr.stageIndex);
    updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
    renderHand();
    toast(nr.condenseNotice ?? `道韵已升阶并获 2 枚新道韵入囊，解锁第 ${nr.stageNumber} 环！`, 3000);
  });

  modalEl.hidden = false;
}

export function openEndModal(ascended: boolean, onRestart: () => void): void {
  const st = getBattleState();
  const rule = currentRule();
  settleCurrentRunKarma(ascended);
  const modalEl = $('modal');
  modalEl.innerHTML = `
    <div class="modal-card">
      <h2>${ascended ? '十二重周天圆满 · 飞升成仙' : '真气枯竭 · 道途陨落'}</h2>
      <p style="font-size:15px;line-height:1.85;color:#d6efec;">
        ${ascended ? '历经炼气、筑基、金丹、元婴、化神五重进阶，终破第 12 关天劫古魔，白日飞升！' : `止步于第 ${rule.stageNumber} 关（${rule.stageTitle}），兵解重修以图来世。`}<br/>
        本世总修为：<b style="color:#8ffce6">${formatQi(st.totalCultivation)}</b> ·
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

let comboFadeTimer = 0;

export function updateComboCounter(releaseStreak: number): void {
  if (releaseStreak <= 0) return;
  window.clearTimeout(comboFadeTimer);
  const hud = $('combo-hud');
  const num = $('combo-num');
  const fin = $('combo-finisher');
  hud.hidden = false;
  hud.classList.remove('fading');
  num.textContent = `${releaseStreak}`;
  num.className = `combo-num ${releaseStreak >= 3 ? 'tier-3' : releaseStreak === 2 ? 'tier-2' : 'tier-1'} pop`;
  void num.offsetWidth;
  fin.hidden = releaseStreak < 3;
}

export function finishComboCounter(releaseStreak: number): void {
  const hud = $('combo-hud');
  if (hud.hidden) return;
  window.clearTimeout(comboFadeTimer);
  const delay = releaseStreak >= 3 ? 1500 : 450;
  comboFadeTimer = window.setTimeout(() => {
    hud.classList.add('fading');
    window.setTimeout(() => {
      hud.hidden = true;
      hud.classList.remove('fading');
    }, 360);
  }, delay);
}

export function resetComboCounter(): void {
  window.clearTimeout(comboFadeTimer);
  $('combo-hud').hidden = true;
  $('combo-hud').classList.remove('fading');
  $('combo-finisher').hidden = true;
}

let heroCutInTimer = 0;
export function playHeroCutIn(configId: string): void {
  const style = getHeroArtStyle(configId);
  const cutinEl = $('cutin');
  const img = $<HTMLImageElement>('cutin-img');
  img.src = 'assets/battle/cutin_hero.webp';
  $('cutin-foe').textContent = '道友御剑 · 连携终结';
  $('cutin-skill').textContent = style.skill;
  cutinEl.style.setProperty('--cutin-rgb', style.rgb);
  cutinEl.style.setProperty('--cutin-accent', style.accent);
  cutinEl.hidden = false;
  window.clearTimeout(heroCutInTimer);
  heroCutInTimer = window.setTimeout(() => {
    cutinEl.hidden = true;
  }, 680);
}
