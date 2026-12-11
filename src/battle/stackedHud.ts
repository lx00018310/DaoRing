// ============================================================
// DaoRing · 双区大卡牌（⚔攻 / 🛡守）+ 先手/后手物理卡槽 + 隐晦卜卦（每回合限 1 次）
// ============================================================
import { SUITS, daoArtPower, type DaoArt } from './daoDeck';
import {
  castStackedDivination,
  currentRule,
  getBattleState,
  inspectStackedItem,
  selectStackedArt,
  setStackedLayer,
  swapStackedSlots,
} from './state';
import { formatQi } from './daoVisual';
import { RING_LAYER_NAMES } from './stackedRings';

function colliderBadgeText(stageIndex: number, used: boolean, yuanYingSlot: number, mutatedCount: number): string {
  if (stageIndex < 3) return '筑基期 · 第4关启金丹';
  const name = stageIndex >= 9 ? '神念坍缩' : stageIndex >= 6 ? `元婴对撞(孔${yuanYingSlot + 1})` : '金丹弹射';
  return `${name}${used ? '·本轮已触发' : '·每轮首攻触发'}${mutatedCount > 0 ? ` · 逆变${mutatedCount}眼` : ''}`;
}

export function renderStackedControls(
  hand: HTMLElement,
  layers: HTMLElement,
  description: HTMLElement,
  onSelect: () => void,
): void {
  const state = getBattleState();
  const formation = state.stacked!;
  const rule = currentRule();
  const foeDeck = state.opponent.stacked!.deck;
  const foeUnseenCount = foeDeck.drawPile.length + foeDeck.hand.length;
  const ready = !state.playback && state.runStatus === 'PLAYING';

  layers.replaceChildren(
    ...state.board.map((_, layer) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cam-btn';
      button.textContent = String(layer + 1);
      button.setAttribute('aria-label', RING_LAYER_NAMES[layer]);
      button.setAttribute('aria-pressed', String(formation.layer === layer));
      button.disabled = !ready;
      button.onclick = () => {
        if (!setStackedLayer(layer)) return;
        for (const [i, control] of Array.from(layers.querySelectorAll('button')).entries()) {
          control.setAttribute('aria-pressed', String(i === layer));
        }
      };
      return button;
    }),
  );

  const legend = document.createElement('span');
  legend.className = 'suit-legend';
  legend.innerHTML =
    Object.values(SUITS)
      .map(
        suit =>
          `<span style="color:${suit.color}" title="${suit.name}生${SUITS[suit.generates].name}、克${SUITS[suit.counters].name}">${suit.mark}${suit.name}</span>`,
      )
      .join('') +
    `<span class="symbol-legend" title="阵眼符号：●聚灵 ◆锋芒 ✦分光 ⬡共鸣 ↺回溯">●聚 ◆锋 ✦分 ⬡鸣 ↺回</span>` +
    `<span class="collider-pill">${colliderBadgeText(
      rule.stageIndex,
      formation.stageColliderUsed,
      formation.yuanYingSlot,
      formation.mutatedNodes.size,
    )}</span>`;
  layers.append(legend);

  const [slot1, slot2] = formation.selectedSlots;
  const defaultDesc = ready
    ? formation.lastColliderNotice
      ? `✦ ${formation.lastColliderNotice}`
      : `牌库余 ${formation.deckState.drawPile.length}/${formation.deckState.deck.length} · 魔修未发 ${foeUnseenCount} 张暗牌，排好双槽可卜卦一次`
    : formation.lastColliderNotice ?? '';
  description.textContent = defaultDesc;

  // ============================================================
  // 上半区：① 先手位 + 互换 + ② 后手位 + 隐晦卜卦盒（每回合限 1 次）
  // ============================================================
  const stageRow = document.createElement('div');
  stageRow.className = 'slot-stage-row';

  const makeSlotBox = (slotIdx: 0 | 1, mine: DaoArt | null) => {
    const box = document.createElement('button');
    box.type = 'button';
    box.className = `play-slot-box${mine ? ` filled ${mine.role === 'attack' ? 'is-atk' : 'is-def'}${mine.tier === 'apex' ? ' apex-card' : ''}` : ' empty'}`;
    box.disabled = !ready || !mine;
    const title = slotIdx === 0 ? '① 先手位' : '② 后手位';
    if (!mine) {
      box.innerHTML = `
        <div class="slot-head"><span>${title}</span><small>敌暗牌待出(余${foeUnseenCount})</small></div>
        <div class="slot-empty-tip">点击下方「⚔攻 / 🛡守」放入</div>`;
    } else {
      const mSuit = SUITS[mine.suit];
      const mRole = mine.role === 'attack' ? '攻' : '守';
      box.style.borderColor = mine.tier === 'apex' ? '#f4c553' : mSuit.color;
      box.innerHTML = `
        <div class="slot-head">
          <span class="slot-tag-num">${title}</span>
          <span class="role-badge ${mine.role === 'attack' ? 'role-atk' : 'role-def'}">${mRole}</span>
          <span class="slot-remove">×</span>
        </div>
        <div class="slot-card-main">
          <i style="color:${mSuit.color}">${mSuit.mark}${mSuit.name}</i>
          <b>${mine.name}</b>
        </div>`;
      box.title = `点击撤回「${mine.name}」`;
      box.onclick = () => {
        if (selectStackedArt(mine)) onSelect();
      };
    }
    return box;
  };

  stageRow.append(makeSlotBox(0, slot1));

  const swapBtn = document.createElement('button');
  swapBtn.type = 'button';
  swapBtn.className = 'swap-slot-btn';
  swapBtn.textContent = '⇄';
  swapBtn.title = '互换先手与后手顺序';
  swapBtn.disabled = !ready || !slot1 || !slot2;
  swapBtn.onclick = () => {
    if (swapStackedSlots()) onSelect();
  };
  stageRow.append(swapBtn);

  stageRow.append(makeSlotBox(1, slot2));

  // 隐晦卜卦盒：不展示精确数值，只提供「一次卜卦」按钮 + 易卦五档 + 写法 B 顺逆两极
  const divBox = document.createElement('div');
  divBox.className = 'combo-brief-box';
  const report = formation.divinationReport;

  if (report) {
    const tierClass =
      report.hexagram === '大吉' || report.hexagram === '小吉'
        ? 'hex-good'
        : report.hexagram === '平卦'
          ? 'hex-mid'
          : 'hex-bad';
    divBox.innerHTML = `
      <div class="combo-brief-top">
        <b class="hex-badge ${tierClass}">☯ ${report.hexagram} · ${report.subtitle}</b>
        <span class="hex-used-tag">本回合已卜</span>
      </div>
      <div class="combo-polarity-line">
        <span class="pol-good">顺境：${report.bestPolarity}</span>
        <span class="pol-sep">｜</span>
        <span class="pol-bad">逆境：${report.worstPolarity}</span>
      </div>`;
  } else if (slot1 && slot2) {
    const comboType =
      slot1.role === 'defense' && slot2.role === 'attack'
        ? '先守后杀'
        : slot1.role === 'attack' && slot2.role === 'defense'
          ? '先攻后守'
          : slot1.role === 'attack'
            ? '双攻强压'
            : '双守蓄势';
    const castBtn = document.createElement('button');
    castBtn.type = 'button';
    castBtn.className = 'divination-btn';
    castBtn.disabled = !ready || formation.divinationUsedThisTurn;
    castBtn.innerHTML = `☯ 卜卦问吉凶 <small>(限1次)</small>`;
    castBtn.title = `推演当前「${comboType}」对魔修未发 ${foeUnseenCount} 张牌全部组合的卦象（不耗修为，每回合仅 1 次）`;
    castBtn.onclick = () => {
      if (castStackedDivination()) onSelect();
    };
    const subTip = document.createElement('div');
    subTip.className = 'combo-brief-wait';
    subTip.textContent = `当前阵势：${comboType} · 可直接出招或先卜一卦`;
    divBox.append(castBtn, subTip);
  } else {
    divBox.innerHTML = `<div class="combo-brief-wait">${
      slot1 ? '再选 1 张牌入「② 后手位」，可卜卦推演敌暗牌吉凶' : '上方可查看魔修12张牌库（红攻→蓝守），请选2张牌对弈'
    }</div>`;
  }
  stageRow.append(divBox);

  // ============================================================
  // 下半区：左「⚔ 攻」/ 右「🛡 守」醒目大卡牌区
  // ============================================================
  const splitTray = document.createElement('div');
  splitTray.className = 'hand-split-tray';

  const atkCards = formation.deckState.hand.filter(a => a.role === 'attack');
  const defCards = formation.deckState.hand.filter(a => a.role === 'defense');

  const buildCardButton = (art: DaoArt) => {
    const suit = SUITS[art.suit];
    const slotNum = slot1 === art ? 1 : slot2 === art ? 2 : 0;
    const charge = formation.trace.charge[art.suit];
    const basePower = daoArtPower(art, null, formation.trace, { slotIndex: slotNum === 2 ? 1 : 0 });

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `dao-card ${art.role === 'attack' ? 'dao-card-atk' : 'dao-card-def'}${
      art.tier === 'apex' ? ' apex-card' : ''
    }${slotNum ? ' in-slot' : ''}`;
    button.disabled = !ready;
    button.style.setProperty('--suit-color', suit.color);

    const shortTag = art.tag.replace(/^顶尖·/, '');
    button.innerHTML = `
      <div class="dao-card-top">
        <span class="dao-card-suit" style="color:${suit.color}">${suit.mark} ${suit.name}</span>
        ${art.tier === 'apex' ? '<span class="apex-badge">★顶尖</span>' : `<span class="dao-card-subtag">${shortTag}</span>`}
      </div>
      <div class="dao-card-name">${art.name}</div>
      <div class="dao-card-bottom">
        <span class="dao-card-val">${art.role === 'attack' ? '威' : '盾'} <b>${formatQi(basePower)}</b></span>
        ${slotNum ? `<span class="slot-num-badge">${slotNum === 1 ? '①先手' : '②后手'}</span>` : ''}
      </div>`;
    button.title = `[${art.tag}] ${art.desc}`;

    const inspect = () => {
      inspectStackedItem(art);
      description.textContent = `[${art.tag}] ${art.desc} · 阵盘蓄势 ${formatQi(Math.round(charge))}`;
    };
    const clear = () => {
      inspectStackedItem(null);
      description.textContent = defaultDesc;
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onmouseleave = button.onblur = clear;
    button.onclick = () => {
      if (!selectStackedArt(art)) return;
      onSelect();
      // 触屏没有悬停：点选后把该道法说明留在说明栏，手机上也能看清每张牌的效果
      description.textContent = `[${art.tag}] ${art.name}：${art.desc}`;
    };
    button.setAttribute('aria-pressed', String(slotNum > 0));
    return button;
  };

  const buildZone = (kind: 'atk' | 'def', title: string, cards: DaoArt[]) => {
    const zone = document.createElement('div');
    zone.className = `hand-zone zone-${kind}`;
    const label = document.createElement('div');
    label.className = `zone-label zone-label-${kind}`;
    label.textContent = title;
    const list = document.createElement('div');
    list.className = 'zone-cards';
    if (cards.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'zone-empty';
      empty.textContent = kind === 'atk' ? '本轮无攻牌' : '本轮无守牌';
      list.append(empty);
    } else {
      list.append(...cards.map(buildCardButton));
    }
    zone.append(label, list);
    return zone;
  };

  splitTray.append(
    buildZone('atk', '⚔ 攻', atkCards),
    buildZone('def', '🛡 守', defCards),
  );

  const wrap = document.createElement('div');
  wrap.className = 'dual-hand-wrap';
  wrap.append(stageRow, splitTray);
  hand.replaceChildren(wrap);
}
