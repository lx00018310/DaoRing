// ============================================================
// DaoRing · 双区大卡牌（⚔攻 / 🛡守）+ 先手/后手物理卡槽 + 极简组合预览 HUD
// ============================================================
import { SUITS, daoArtPower, elementMatchup, getArtNetworkModifiers, type DaoArt } from './daoDeck';
import { traceDaoNetwork } from './daoNetwork';
import { resolveDualSlotExchange } from './opponent';
import {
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
  return `${name}${used ? '·已触发' : '·首攻就绪'}${mutatedCount > 0 ? ` · 逆变${mutatedCount}眼` : ''}`;
}

/** 极简组合预览：只算核心结论（组合形态 + 1句关键联动 + 预计总伤/承伤），绝不堆砌冗余文字 */
function computeComboHeadline(
  slot1: DaoArt,
  slot2: DaoArt,
  foe1: DaoArt,
  foe2: DaoArt,
  stageIndex: number,
  stageColliderUsed: boolean,
  yuanYingSlot: number,
): { title: string; mechanic: string; dmgToFoe: number; dmgToPlayer: number; colliderTag: string } {
  const st = getBattleState();
  const formation = st.stacked!;
  const foeTrace = st.opponent.stacked!.trace;

  const col1 = !stageColliderUsed && slot1.role === 'attack';
  const col2 = !stageColliderUsed && !col1 && slot2.role === 'attack';

  const trace1 = traceDaoNetwork(st.board, {
    mutatedNodes: formation.mutatedNodes,
    modifiers: getArtNetworkModifiers(slot1),
    collider: col1 ? { stageIndex, yuanYingSlot, active: true } : undefined,
  });
  const p1 = daoArtPower(slot1, foe1.suit, trace1, { slotIndex: 0 });
  const f1 = daoArtPower(foe1, slot1.suit, foeTrace);
  const ex1 = resolveDualSlotExchange(slot1, foe1, p1, f1, trace1, st.qi);

  const trace2 = traceDaoNetwork(st.board, {
    mutatedNodes: formation.mutatedNodes,
    modifiers: getArtNetworkModifiers(slot2),
    collider: col2 ? { stageIndex, yuanYingSlot, active: true } : undefined,
  });
  const p2 = daoArtPower(slot2, foe2.suit, trace2, {
    slotIndex: 1,
    carryBonusPct: ex1.carryOut.bonusPct,
    carryFlatPower: ex1.carryOut.flatPower,
    prevSlotWasAttack: slot1.role === 'attack',
    prevSlotPower: p1,
  });
  const f2 = daoArtPower(foe2, slot2.suit, foeTrace);
  const ex2 = resolveDualSlotExchange(slot2, foe2, p2, f2, trace2, Math.max(0, st.qi - ex1.damageToPlayer - ex1.selfBurn));

  const title =
    slot1.role === 'defense' && slot2.role === 'attack'
      ? '先守后杀'
      : slot1.role === 'attack' && slot2.role === 'defense'
        ? '先攻后守'
        : slot1.role === 'attack'
          ? '双攻强压'
          : '双守蓄势';

  const hints: string[] = [];
  if (ex1.shieldGenerated > 0) hints.push(`盾${formatQi(ex1.shieldGenerated)}`);
  if (ex1.carryOut.bonusPct > 0 || ex1.carryOut.flatPower > 0) {
    hints.push(`渡气后手${ex1.carryOut.bonusPct > 0 ? `+${ex1.carryOut.bonusPct}%` : ''}${ex1.carryOut.flatPower > 0 ? ` +${formatQi(ex1.carryOut.flatPower)}` : ''}`);
  }
  if (ex1.reflectedDamage + ex2.reflectedDamage > 0) {
    hints.push(`反震${formatQi(ex1.reflectedDamage + ex2.reflectedDamage)}`);
  }
  if (slot1.role === 'attack' && slot2.role === 'attack' && foe1.role === 'defense') {
    hints.push('先手破盾·后手直击');
  }
  const mechanic = hints.slice(0, 2).join(' · ') || '双槽同步对波';

  let colliderTag = '';
  if ((col1 || col2) && stageIndex >= 3) {
    colliderTag = stageIndex >= 9 ? '✦神念坍缩' : stageIndex >= 6 ? '✦元婴逆变' : '✦金丹弹射';
  }

  return {
    title,
    mechanic,
    dmgToFoe: ex1.damageToFoe + ex2.damageToFoe,
    dmgToPlayer: ex1.damageToPlayer + ex1.selfBurn + ex2.damageToPlayer + ex2.selfBurn,
    colliderTag,
  };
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
  const foe1 = state.opponent.stacked!.intent;
  const foe2 = state.opponent.stacked!.intent2;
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
      : `牌库余 ${formation.deckState.drawPile.length}/${formation.deckState.deck.length} · 先选入①先手位，后选入②后手位`
    : formation.lastColliderNotice ?? '';
  description.textContent = defaultDesc;

  // ============================================================
  // 上半区：① 先手位 + 互换 + ② 后手位 + 极简组合预览
  // ============================================================
  const stageRow = document.createElement('div');
  stageRow.className = 'slot-stage-row';

  const makeSlotBox = (slotIdx: 0 | 1, mine: DaoArt | null, foe: DaoArt) => {
    const fSuit = SUITS[foe.suit];
    const fRole = foe.role === 'attack' ? '攻' : '守';
    const box = document.createElement('button');
    box.type = 'button';
    box.className = `play-slot-box${mine ? ` filled ${mine.role === 'attack' ? 'is-atk' : 'is-def'}${mine.tier === 'apex' ? ' apex-card' : ''}` : ' empty'}`;
    box.disabled = !ready || !mine;
    const title = slotIdx === 0 ? '① 先手位' : '② 后手位';
    if (!mine) {
      box.innerHTML = `
        <div class="slot-head"><span>${title}</span><small>对位敌[${fRole}] ${fSuit.mark}${foe.name}</small></div>
        <div class="slot-empty-tip">点击下方「攻/守」卡牌放入</div>`;
    } else {
      const mSuit = SUITS[mine.suit];
      const mRole = mine.role === 'attack' ? '攻' : '守';
      const mu = elementMatchup(mine, foe.suit);
      box.style.borderColor = mine.tier === 'apex' ? '#f4c553' : mSuit.color;
      box.innerHTML = `
        <div class="slot-head">
          <span class="slot-tag-num">${title}</span>
          <span class="role-badge ${mine.role === 'attack' ? 'role-atk' : 'role-def'}">${mRole}</span>
          ${mu.label ? `<span class="mu-pill">${mu.label}</span>` : ''}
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

  stageRow.append(makeSlotBox(0, slot1, foe1));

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

  stageRow.append(makeSlotBox(1, slot2, foe2));

  // 极简组合预览条（只在选齐 2 张后展示主要信息）
  const comboBox = document.createElement('div');
  comboBox.className = 'combo-brief-box';
  if (slot1 && slot2) {
    const brief = computeComboHeadline(
      slot1, slot2, foe1, foe2, rule.stageIndex, formation.stageColliderUsed, formation.yuanYingSlot,
    );
    comboBox.innerHTML = `
      <div class="combo-brief-top">
        <b class="combo-type">${brief.title}</b>
        <span class="combo-mech">${brief.mechanic}</span>
        ${brief.colliderTag ? `<span class="combo-collider">${brief.colliderTag}</span>` : ''}
      </div>
      <div class="combo-brief-nums">
        <span class="num-dmg">预计伤害 <b>${formatQi(brief.dmgToFoe)}</b></span>
        <span class="num-take${brief.dmgToPlayer === 0 ? ' safe' : ''}">预计承伤 <b>${formatQi(brief.dmgToPlayer)}</b></span>
      </div>`;
  } else {
    comboBox.innerHTML = `<div class="combo-brief-wait">${
      slot1 ? '再选 1 张牌入「② 后手位」，即可预览组合效果' : '请从下方 ⚔攻 / 🛡守 两区依次选出 2 张牌'
    }</div>`;
  }
  stageRow.append(comboBox);

  // ============================================================
  // 下半区：清晰分成左「⚔ 进攻道法」与右「🛡 防御道法」两大醒目卡区
  // ============================================================
  const splitTray = document.createElement('div');
  splitTray.className = 'hand-split-tray';

  const atkCards = formation.deckState.hand.filter(a => a.role === 'attack');
  const defCards = formation.deckState.hand.filter(a => a.role === 'defense');

  const buildCardButton = (art: DaoArt) => {
    const suit = SUITS[art.suit];
    const slotNum = slot1 === art ? 1 : slot2 === art ? 2 : 0;
    const opposingFoe = slotNum === 2 || (slotNum === 0 && !!slot1) ? foe2 : foe1;
    const matchup = elementMatchup(art, opposingFoe.suit);
    const charge = formation.trace.charge[art.suit];
    const previewPower = daoArtPower(art, opposingFoe.suit, formation.trace, { slotIndex: slotNum === 2 ? 1 : 0 });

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
        <span class="dao-card-val">${art.role === 'attack' ? '威' : '盾'} <b>${formatQi(previewPower)}</b></span>
        ${slotNum ? `<span class="slot-num-badge">${slotNum === 1 ? '①先手' : '②后手'}</span>` : matchup.label ? `<span class="mu-pill">${matchup.label}</span>` : ''}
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
