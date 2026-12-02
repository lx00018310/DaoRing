import { formatQi, shortName } from './daoVisual';
import {
  buyStackedDaoArt, claimStackedItem, commitStackedWash, currentRule, drawStackedShop, getBattleState, inspectStackedItem,
  isStackedWashing, revealOpeningDaoArts, setStackedLayer, setStackedWashDraft, stackedNextBoard, stackedWashPreview, toggleStackedItem,
} from './state';
import {
  daoArtLimit, daoArtGrowth, daoArtShopPrice, forecastDaoArts, getDaoArt, RING_LAYER_NAMES, daoArtEffect, daoArtTrigger,
  stackedStageRule, SUITS,
} from './stackedRings';
import type { DaoRhyme, RingTrack } from '../types';

function matchText(board: readonly RingTrack[], id: string, names: string[]): string {
  const match = forecastDaoArts(board, [id])[0];
  if (!match) return '本阵暂无触发';
  return match.visits.map(({ ring, slot }) => `${names[ring]}${slot + 1}眼`).join(' → ');
}

function itemDetails(id: string, stage: number, board: readonly RingTrack[]): string {
  const art = getDaoArt(id);
  const match = forecastDaoArts(board, [id])[0];
  return `${daoArtTrigger(art)} · ${daoArtGrowth(art)} · ${daoArtEffect(art, stage, match?.scale ?? 1)}`;
}

export function renderStackedControls(
  hand: HTMLElement, layers: HTMLElement, description: HTMLElement,
  onMessage: (message: string) => void, onChange: () => void,
): void {
  const st = getBattleState();
  const formation = st.stacked;
  layers.hidden = !formation;
  if (!formation) return;
  const rule = currentRule();
  const names = RING_LAYER_NAMES.slice(0, st.board.length);
  const isReady = !st.playback && st.runStatus === 'PLAYING';
  const inspected = formation.inspectedItem;
  const namesHighFirst = names.map((name, layer) => ({ name, layer })).reverse();
  layers.replaceChildren(...namesHighFirst.map(({ name, layer }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cam-btn';
    button.textContent = String(layer + 1);
    button.title = name;
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-pressed', String(layer === formation.layer));
    button.disabled = !isReady && !isStackedWashing();
    button.onclick = () => { if (setStackedLayer(layer)) onChange(); };
    return button;
  }));
  const legend = document.createElement('span');
  legend.className = 'suit-legend';
  legend.innerHTML = Object.values(SUITS).map(suit => `<span style="color:${suit.color}">${suit.mark} ${suit.name}</span>`).join('');
  layers.append(legend);

  const opening = formation.opening.length > 0;
  description.textContent = st.playback
    ? '光晕从首环跑到末环 · 分光各自触发 · 收束后齐射'
    : isStackedWashing() ? '原阵金线 · 洗髓青线 · 点击阵眼选中位置'
    : inspected
      ? `${getDaoArt(inspected).name} · ${itemDetails(inspected, st.stageIndex, st.board)} · ${matchText(st.board, inspected, names)}`
      : opening ? '从道法池抽卷，指向道法查看匹配与强化路线。'
        : '滚轮或数字切环 · 指向道法点亮触发环与路线';

  const title = document.createElement('span');
  title.className = 'stack-hand-title';
  title.textContent = opening ? '开局参悟' : `运用 ${formation.equipped.length}/${daoArtLimit(rule.realmIndex)}`;
  if (opening && !formation.openingRevealed) {
    const draw = document.createElement('button');
    draw.className = 'stack-item';
    draw.type = 'button';
    draw.textContent = '抽取起始道法';
    draw.disabled = !isReady;
    draw.onclick = () => { if (revealOpeningDaoArts()) onChange(); };
    hand.replaceChildren(title, draw);
    return;
  }
  const ids = opening ? formation.opening : [...formation.equipped, ...formation.owned.filter(id => !formation.equipped.includes(id))];
  const matching = new Set(forecastDaoArts(st.board, ids).map(match => match.art.id));
  hand.replaceChildren(title, ...ids.map(id => {
    const item = getDaoArt(id);
    const equipped = formation.equipped.includes(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `stack-item${equipped ? ' equipped' : ''}${matching.has(id) ? '' : ' dormant'}`;
    button.disabled = !isReady;
    button.innerHTML = `<i>${item.glyph}</i><b>${item.name}</b><small>${
      opening ? (matching.has(id) ? '可触发' : '待配合') : equipped ? `运用中 · ${formation.equipped.indexOf(id) + 1}` : '已习得'
    }</small>`;
    if (!opening) button.setAttribute('aria-pressed', String(equipped));
    button.title = itemDetails(id, st.stageIndex, st.board);
    const inspect = () => {
      if (!isReady) return;
      inspectStackedItem(id);
      description.textContent = `${item.name} · ${itemDetails(id, st.stageIndex, st.board)} · ${matchText(st.board, id, names)}`;
    };
    button.onmouseenter = button.onfocus = inspect;
    button.onclick = () => {
      if (opening ? claimStackedItem(id) : toggleStackedItem(id)) {
        inspectStackedItem(id);
        onChange();
        hand.querySelector<HTMLButtonElement>(`[data-item="${id}"]`)?.focus({ preventScroll: true });
      } else {
        onMessage('运用位已满，先停用一门道法。');
      }
    };
    button.dataset.item = id;
    return button;
  }));
}

function runeText(dao: DaoRhyme | null): string {
  return dao?.suit ? `${SUITS[dao.suit].mark} ${SUITS[dao.suit].name}纹·${shortName(dao)} ${dao.level}阶` : '空眼';
}

export function renderStackedWash(panel: HTMLElement, onFinish: () => void): void {
  const st = getBattleState();
  const reward = st.stacked?.reward;
  if (!isStackedWashing() || !reward) { panel.hidden = true; return; }
  const { offerId, target, artId } = reward.draft;
  const preview = stackedWashPreview();
  const chosenArt = artId ? getDaoArt(artId) : null;
  const comparison = chosenArt ? [st.board, preview?.board].map((board, i) => {
    if (!board) return `<li><b>洗髓后</b><span>选定替换位置后预览</span></li>`;
    const link = forecastDaoArts(board, [chosenArt.id])[0];
    const last = link?.visits.at(-1);
    const detail = link && last
      ? `${daoArtEffect(chosenArt, st.stageIndex, link.scale)} · 增效 ${Math.round((link.scale - 1) * 100)}% · ${last.ring + 1}环${last.slot + 1}眼`
      : '无可触发路线';
    return `<li><b>${i === 0 ? '原阵' : '洗髓后'}</b><span>${detail}</span></li>`;
  }).join('') : '';
  panel.innerHTML = `
    <h2>过关洗髓</h2>
    <p>选一枚新道韵，再点击阵盘上要替换的一眼。</p>
    <div class="wash-choices">${reward.washOffers.map(offer =>
      `<button type="button" class="cam-btn" data-wash-dao="${offer.id}" aria-pressed="${offer.id === offerId}">${runeText(offer.dao)}</button>`).join('')}</div>
    <p class="wash-location">${target ? `${RING_LAYER_NAMES[target.ring]}${target.slot + 1}眼 · ${runeText(st.board[target.ring].slots[target.slot])}${preview ? ` → ${runeText(preview.offer.dao)}` : ''}` : '等待选择阵眼'}</p>
    <label>对照道法 <select class="stage-select" id="wash-art">${st.stacked!.owned.map(id =>
      `<option value="${id}" ${id === artId ? 'selected' : ''}>${getDaoArt(id).name}</option>`).join('')}</select></label>
    <ul class="wash-comparison">${comparison}</ul>
    <button type="button" class="primary-btn" id="confirm-wash" ${preview ? '' : 'disabled'}>确认洗髓</button>
  `;
  panel.querySelectorAll<HTMLButtonElement>('[data-wash-dao]').forEach(button => {
    button.onclick = () => {
      setStackedWashDraft({ offerId: button.dataset.washDao! });
      renderStackedWash(panel, onFinish);
    };
  });
  panel.querySelector<HTMLSelectElement>('#wash-art')!.onchange = event => {
    setStackedWashDraft({ artId: (event.currentTarget as HTMLSelectElement).value });
    renderStackedWash(panel, onFinish);
    panel.querySelector<HTMLSelectElement>('#wash-art')?.focus({ preventScroll: true });
  };
  panel.querySelector<HTMLButtonElement>('#confirm-wash')!.onclick = () => {
    if (!commitStackedWash()) return;
    panel.hidden = true;
    onFinish();
  };
  panel.hidden = false;
}

export function openStackedShop(modal: HTMLElement, onAdvance: () => void, onChange: () => void): void {
  const draw = () => {
    const st = getBattleState();
    const reward = st.stacked?.reward;
    if (!reward?.washed || reward.final) return;
    const next = stackedStageRule(st.stageIndex + 1);
    const board = stackedNextBoard();
    const choices = reward.shop?.map(id => {
      const art = getDaoArt(id);
      const match = forecastDaoArts(board, [id])[0];
      const price = daoArtShopPrice(st.stageIndex, id);
      const unavailable = !!reward.purchased || st.qi <= price;
      return `<button type="button" class="loot-card${reward.purchased === id ? ' picked' : ''}" data-shop-art="${id}" ${unavailable ? 'disabled' : ''}>
        <b>${art.glyph} · ${art.name}</b>
        <p>${itemDetails(id, next.stageIndex, board)}</p>
        <span class="stack-match${match ? ' active' : ''}">${matchText(board, id, RING_LAYER_NAMES)}</span>
        <div class="shop-price">${reward.purchased === id ? '已习得' : `${formatQi(price)} 修为`}</div>
      </button>`;
    }).join('') ?? '';
    modal.innerHTML = `<div class="modal-card stack-reward">
      <div class="modal-head-row"><h2>道法坊市 · 试行</h2><span class="core-badge">可用修为 ${formatQi(st.qi)}</span></div>
      <p>${next.condenseNotice}。每次进阶可免费抽三卷，至多用修为买一门。预览包含即将开放的新环。</p>
      ${reward.shop ? `<div class="loot-grid">${choices || '道法已学尽。'}</div>`
        : '<button type="button" class="primary-btn" id="draw-shop-arts">抽取三卷道法</button>'}
      <button type="button" class="primary-btn" id="shop-advance">${reward.purchased ? '踏入' : '离开坊市 · 踏入'}第 ${next.stageNumber} 关</button>
    </div>`;
    modal.querySelector<HTMLButtonElement>('#draw-shop-arts')?.addEventListener('click', () => { if (drawStackedShop()) draw(); });
    modal.querySelectorAll<HTMLButtonElement>('[data-shop-art]').forEach(button => {
      button.onclick = () => {
        if (!buyStackedDaoArt(button.dataset.shopArt!)) return;
        onChange();
        draw();
      };
    });
    modal.querySelector<HTMLButtonElement>('#shop-advance')!.onclick = onAdvance;
    modal.hidden = false;
  };
  draw();
}
