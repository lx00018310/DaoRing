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
  advanceStageWithPack,
  applyFoeCounterDamage,
  consumeRewardReroll,
  currentRule,
  findTripleFusion,
  getBattleState,
  getStageRewardPacks,
  setInspectedSlot,
  setSelectedCardUid,
  settleCurrentRunKarma,
  type BufferedAttack,
  type StageRewardPack,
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
  $<HTMLButtonElement>('btn-autofill').disabled = !!st.playback || st.runStatus !== 'PLAYING' || st.hand.length === 0;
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
  $<HTMLButtonElement>('btn-autofill').disabled = !!st.playback || st.runStatus !== 'PLAYING' || st.hand.length === 0;
}

/** 过关弹窗：道途秘匣三选一（每匣 5 枚道韵 + 同道升阶 + 超额破障加赏 + 免费重掷 1 次） */
export function openRewardModal(): void {
  const modalEl = $('modal');

  const renderPacks = () => {
    const st = getBattleState();
    const nextRule = getStageRule(st.stageIndex + 1);
    const packs = getStageRewardPacks(Math.random);

    modalEl.innerHTML = `
      <div class="modal-card">
        <div class="modal-head-row">
          <h2>破障过关 · 道途秘匣</h2>
          <button type="button" class="reroll-btn" id="btn-reroll" ${st.rewardRerollsLeft <= 0 ? 'disabled' : ''}>
            🎲 重掷天机（剩 ${st.rewardRerollsLeft} 次）
          </button>
        </div>
        <div style="font-size:14px;color:#a8d0cc;">
          下一关：<b>${nextRule.stageTitle}</b> · 破障 <b>${formatQi(nextRule.threshold)}</b> · 解锁新环 <b>9 个道韵位</b>（任选 1 匣即入囊 <b>${st.lastClearOverkill ? '6' : '5'}</b> 枚道韵）
        </div>
        ${nextRule.condenseNotice ? `<div class="modal-banner">✦ ${nextRule.condenseNotice}</div>` : ''}
        ${st.lastClearOverkill ? `<div class="modal-banner">🔥 超额破障（产气 ≥ 2倍阈值）· 本次额外加赠 <b>+1 枚高阶道韵</b>！</div>` : ''}
        <div class="rew-grid" id="pack-grid"></div>
      </div>
    `;

    const rerollBtn = modalEl.querySelector<HTMLButtonElement>('#btn-reroll')!;
    rerollBtn.addEventListener('click', () => {
      if (!consumeRewardReroll()) return;
      sfx.chime(2);
      renderPacks();
    });

    const grid = modalEl.querySelector('#pack-grid')!;
    grid.replaceChildren(
      ...packs.map((pack: StageRewardPack) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rew-card pack-card';

        const daoChips = pack.daos
          .map(
            (d) => `
          <div class="pack-dao-chip" style="--c-rgb:${CATEGORY_RGB[d.category]};--c-hex:${CATEGORY_HEX[d.category]}" title="${d.name} ${ROMAN[d.level]}阶：${d.description}">
            ${artifactSvg(d.configId)}
            <span>${shortName(d)}${ROMAN[d.level]}</span>
          </div>`,
          )
          .join('');

        const bonusHtml = pack.bonusDao
          ? `<div class="pack-bonus">
               ${artifactSvg(pack.bonusDao.configId)}
               <span>超额加赏：${pack.bonusDao.name} ${ROMAN[pack.bonusDao.level]}阶</span>
             </div>`
          : '';

        btn.innerHTML = `
          <div>
            <div class="pack-top">
              <h3>${pack.title}</h3>
              <span class="pack-tag">${pack.tag}</span>
            </div>
            <p>${pack.desc}</p>
            <div class="pack-sig">✦ 同道升阶：若已拥有「${pack.signatureName}」则原地升 1 阶</div>
            <div class="pack-dao-list">${daoChips}</div>
            ${bonusHtml}
          </div>
          <div class="pack-foot">
            <span>回气 +${pack.qiHeal}</span>
            <span class="pack-cta">领取 ${pack.daos.length + (pack.bonusDao ? 1 : 0)} 枚 · 进第 ${nextRule.stageNumber} 关 →</span>
          </div>
        `;

        btn.addEventListener('click', () => {
          sfx.win();
          const { nextRule: nr, addedCount, upgradedName } = advanceStageWithPack(pack);
          modalEl.hidden = true;
          $<HTMLSelectElement>('jump-stage').value = String(nr.stageIndex);
          updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
          renderHand();
          const upgMsg = upgradedName ? `，「${upgradedName}」已同道升阶` : '';
          toast(nr.condenseNotice ?? `已收「${pack.title}」（入手 ${addedCount} 枚道韵${upgMsg}），解锁第 ${nr.stageNumber} 环！`, 3400);
          setHint('新环已开！可点左上角「⚡ 速布新环」快速填位，再微调位置后点「周天」破障。');
        });
        return btn;
      }),
    );
  };

  renderPacks();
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

export function updateComboCounter(releaseStreak: number, bufferedQi = 0): void {
  if (releaseStreak <= 0) return;
  window.clearTimeout(comboFadeTimer);
  const hud = $('combo-hud');
  const num = $('combo-num');
  const fin = $('combo-finisher');
  const lab = $('combo-lab');
  hud.hidden = false;
  hud.classList.remove('fading');
  num.textContent = `${releaseStreak}`;
  num.className = `combo-num ${releaseStreak >= 3 ? 'tier-3' : releaseStreak === 2 ? 'tier-2' : 'tier-1'} pop`;
  void num.offsetWidth;
  lab.textContent = bufferedQi > 0 ? `蓄势 +${formatQi(bufferedQi)}` : '蓄势招数';
  fin.textContent = releaseStreak >= 4 ? '极境齐发！' : '多发蓄满！';
  fin.hidden = releaseStreak < 2;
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

function mangaActionSvg(kind: 'sword' | 'burst'): string {
  if (kind === 'sword') {
    return `<svg viewBox="0 0 220 220" class="m-art-bg">
      <g fill="none" stroke="#9effef" stroke-linecap="round">
        <line x1="20" y1="190" x2="205" y2="22" stroke-width="7" opacity="0.95"/>
        <line x1="45" y1="205" x2="215" y2="55" stroke-width="4" stroke="#ffe694" opacity="0.85"/>
        <line x1="10" y1="145" x2="175" y2="12" stroke-width="5" opacity="0.75"/>
        <polygon points="195,24 128,108 112,92" fill="rgba(134,255,232,0.55)" stroke="#ffffff" stroke-width="2"/>
        <polygon points="168,14 96,94 84,82" fill="rgba(255,232,146,0.42)" stroke="#ffe89a" stroke-width="1.5"/>
      </g>
    </svg>`;
  }
  return `<svg viewBox="0 0 220 220" class="m-art-bg">
    <g fill="none" stroke="#ffb066" stroke-linejoin="round" stroke-linecap="round">
      <polyline points="145,8 92,88 134,94 74,208" stroke="#fff4c4" stroke-width="9"/>
      <polyline points="145,8 92,88 134,94 74,208" stroke="#ff7a38" stroke-width="18" opacity="0.35"/>
      <polyline points="185,36 142,102 168,108 126,184" stroke="#ffe27a" stroke-width="5" opacity="0.8"/>
      <circle cx="104" cy="116" r="52" stroke="rgba(255,164,88,0.45)" stroke-width="3" stroke-dasharray="10 8"/>
    </g>
  </svg>`;
}

/** 漫画多格斜切拼接高潮演出：根据蓄势招数动态切换 1 / 2 / 3 / 4 格漫画跨页分镜 */
export function playMangaClimax(attacks: readonly BufferedAttack[], totalQi: number): void {
  const el = $('manga-climax');
  if (attacks.length === 0) {
    el.hidden = true;
    return;
  }

  const count = attacks.length;
  const sorted = [...attacks].sort((a, b) => b.qi - a.qi);
  const sfxWords = ['斩!!', '轰!!', '破!!', '灭!!'];

  const buildAttackPanel = (att: BufferedAttack, delayMs: number, idx: number, extraBadge?: string): string => {
    const style = getHeroArtStyle(att.configId);
    const sfxText = att.kind === 'sword' ? (idx % 2 === 0 ? '斩!!' : '疾!!') : sfxWords[idx % sfxWords.length];
    return `
      <div class="m-panel" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:${delayMs}ms;">
        <div class="m-halftone"></div>
        <div class="m-speedlines"></div>
        ${mangaActionSvg(att.kind)}
        <div class="m-sfx">${sfxText}</div>
        <div class="m-meta">
          <span class="m-kicker">第 ${att.id} 蓄 · ${att.name}${extraBadge ? ` · ${extraBadge}` : ''}</span>
          <b class="m-skill">${style.skill}</b>
          <span class="m-qi">+${formatQi(att.qi)}</span>
        </div>
      </div>
    `;
  };

  const buildHeroPanel = (delayMs: number, kicker: string, title: string): string => `
    <div class="m-panel" style="--m-rgb:255,218,118;--m-accent:#ffe694;animation-delay:${delayMs}ms;">
      <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
      <div class="m-speedlines"></div>
      <div class="m-vignette"></div>
      <div class="m-sfx">破!!</div>
      <div class="m-meta">
        <span class="m-kicker">${kicker}</span>
        <b class="m-skill">${title}</b>
      </div>
    </div>
  `;

  let layoutClass = 'layout-1';
  let panelsHtml = '';
  let sealHtml = '';

  if (count === 1) {
    layoutClass = 'layout-1';
    const att = sorted[0];
    const style = getHeroArtStyle(att.configId);
    panelsHtml = `
      <div class="m-panel" style="--m-rgb:${style.rgb};--m-accent:${style.accent};animation-delay:0ms;">
        <img class="m-hero-img" src="assets/battle/cutin_hero.webp" alt="" draggable="false" />
        <div class="m-speedlines"></div>
        <div class="m-vignette"></div>
        ${mangaActionSvg(att.kind)}
        <div class="m-sfx">${att.kind === 'sword' ? '斩!!' : '轰!!'}</div>
        <div class="m-meta">
          <span class="m-kicker">道友御剑 · 蓄势一击</span>
          <b class="m-skill">${style.skill}</b>
          <span class="m-qi">+${formatQi(totalQi)}</span>
        </div>
      </div>
    `;
  } else if (count === 2) {
    layoutClass = 'layout-2';
    panelsHtml = buildAttackPanel(sorted[0], 0, 0) + buildAttackPanel(sorted[1], 95, 1);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">双法合击!!</div>
        <div class="seal-sub">总计 +${formatQi(totalQi)}</div>
      </div>
    `;
  } else if (count === 3) {
    layoutClass = 'layout-3';
    panelsHtml =
      buildHeroPanel(0, '周天蓄势 · 三连合璧', '三绝齐发') +
      buildAttackPanel(sorted[0], 90, 0) +
      buildAttackPanel(sorted[1], 175, 1, `含第 ${sorted[2].id} 招共 3 击`);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">三连绝杀!!</div>
        <div class="seal-sub">+${formatQi(totalQi)}</div>
      </div>
    `;
  } else {
    layoutClass = 'layout-4';
    const extraCount = count - 3;
    const extraBadge = extraCount > 0 ? `并汇其余 ${extraCount} 招` : undefined;
    panelsHtml =
      buildHeroPanel(0, `极境蓄满 · ${count} 招齐聚`, '万法归宗') +
      buildAttackPanel(sorted[0], 85, 0) +
      buildAttackPanel(sorted[1], 165, 1) +
      buildAttackPanel(sorted[2], 245, 2, extraBadge);
    sealHtml = `
      <div class="manga-center-seal">
        <div class="seal-title">万法齐发 · ${count}连绝杀!!</div>
        <div class="seal-sub">破障总威 +${formatQi(totalQi)}</div>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="manga-speedburst"></div>
    <div class="manga-grid ${layoutClass}">
      ${panelsHtml}
      ${sealHtml}
    </div>
  `;
  el.hidden = false;
}

export function hideMangaClimax(): void {
  const el = $('manga-climax');
  el.hidden = true;
}
