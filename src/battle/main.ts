// ============================================================
// DaoRing · 浮空道法斗法主入口
// 完整体验：
//   1. 每回合从道韵灵库抽取多枚道韵，自动凝练成主角身前浮空道法；
//   2. 玩家手动依次点选道法连招，实时预览顺位共鸣与产气预估；
//   3. 点击「御法」触发顺位连招 + 随机天机爆发 + 水墨留白破障顿帧；
//   4. 斩敌后进入「洞府休整」：三选一拾取道韵礼包 + 手动斟酌 5 合 1 升阶！
// ============================================================
import { DaoArtSession, type FloatingDaoArt } from './daoArtEngine';
import {
  COMBO_RECIPES,
  FUSION_REQUIRED_COUNT,
  REALM_RULES,
  RHYME_META,
  ROMAN_TIER,
} from './daoArts';
import { DaoArtScene, STAGE_H, STAGE_W, layoutFloatingArts } from './daoArtScene';
import { formatQi } from './daoVisual';
import { FOE_ART_FILES, FOE_CUTIN_FILES, type FoeArt } from './foes';
import { sound } from '../audio';
import { sfx } from './sfx';

const ORDER_GLYPHS = ['壹', '贰', '叁', '肆', '伍'];

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('cv');
const artLayerEl = $('art-layer');
const drawnRhymesEl = $('drawn-rhymes');
const comboSeqEl = $('combo-seq');
const comboResEl = $('combo-res');
const comboEstEl = $('combo-est');
const btnCast = $<HTMLButtonElement>('btn-cast');
const btnClear = $<HTMLButtonElement>('btn-clear');
const hintEl = $('hint');
const toastEl = $('toast');
const modalEl = $('modal');

// 等比缩放 1600×900 舞台适配任意视口
function fitStage(): void {
  const s = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stageEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
}
fitStage();
window.addEventListener('resize', fitStage);

const foeArt = Object.fromEntries(
  (Object.keys(FOE_ART_FILES) as FoeArt[]).map((k) => [k, `assets/battle/${FOE_ART_FILES[k]}`]),
) as Record<FoeArt, string>;
const foeCutIns = Object.fromEntries(
  (Object.keys(FOE_CUTIN_FILES) as FoeArt[]).map((k) => [k, `assets/battle/${FOE_CUTIN_FILES[k]}`]),
) as Record<FoeArt, string>;

const scene = new DaoArtScene(
  canvas,
  {
    bg: 'assets/battle/bg_martial_plaza_ots.webp',
    foes: foeArt,
    cutins: foeCutIns,
  },
  $('cutin'),
);
scene.start();

let session = new DaoArtSession();
let busy = false;
let shownDamage = 0;
let toastTimer = 0;

function toast(msg: string, ms = 2600): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

function setHint(html: string): void {
  hintEl.innerHTML = html;
}

function sourceRhymeTag(art: FloatingDaoArt): string {
  return art.sourceRhymes
    .map((r) => `${RHYME_META[r.type].shortName}${ROMAN_TIER[r.tier] ?? r.tier}`)
    .join('+');
}

function renderHud(): void {
  $('realm-txt').textContent = session.stageName;
  $('combo-cap').textContent = `最多连 ${session.maxCombo} 式`;
  const qiPct = Math.max(0, Math.min(100, (session.qi / Math.max(1, session.maxQi)) * 100));
  $('qi-fill').style.width = `${qiPct.toFixed(1)}%`;
  $('qi-txt').textContent = `${session.qi}/${session.maxQi}`;
  $('deck-txt').textContent = `道韵灵库 ${session.deck.length} 枚 · 待抽 ${session.drawPile.length} · 弃 ${session.discardPile.length}`;

  $('foe-txt').textContent = session.foe.name;
  const th = session.stageThreshold;
  const remainPct = Math.max(0, Math.min(100, (1 - shownDamage / Math.max(1, th)) * 100));
  $('foe-fill').style.width = `${remainPct.toFixed(1)}%`;
  $('th-txt').textContent = `护体魔光 ${formatQi(th)} · 单次连招 ≥ ${formatQi(th)} 破障`;
}

function renderDrawnRhymes(): void {
  drawnRhymesEl.replaceChildren(
    ...session.currentDrawn.map((r) => {
      const meta = RHYME_META[r.type];
      const chip = document.createElement('span');
      chip.className = 'rhyme-chip';
      chip.style.setProperty('--r-rgb', meta.rgb);
      chip.innerHTML = `
        <img src="${meta.artFile}" alt="" draggable="false" />
        <span>${meta.shortName}</span>
        <span class="tier-mark">${ROMAN_TIER[r.tier] ?? r.tier}</span>
      `;
      chip.title = `${meta.name} ${ROMAN_TIER[r.tier]}阶：${meta.flavor}`;
      return chip;
    }),
  );
}

function renderFloatingArts(): void {
  const arts = session.floatingArts;
  const pts = layoutFloatingArts(arts.length);

  artLayerEl.replaceChildren(
    ...arts.map((art, i) => {
      const p = pts[i];
      const orderIdx = session.selectedArtUids.indexOf(art.uid);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `float-art${orderIdx >= 0 ? ' selected' : ''}`;
      btn.style.left = `${p.x}px`;
      btn.style.top = `${p.y}px`;
      btn.style.setProperty('--art-rgb', art.rgb);
      btn.style.setProperty('--art-hex', art.hex);
      btn.style.setProperty('--float-delay', `${(-i * 0.7).toFixed(2)}s`);
      btn.disabled = busy || session.phase !== 'FIGHT';
      btn.innerHTML = `
        <span class="art-order-seal">${orderIdx >= 0 ? ORDER_GLYPHS[orderIdx] : ''}</span>
        ${art.isComboArt ? `<span class="art-combo-badge">✦ 凝法 · ${ROMAN_TIER[art.maxTier]}阶</span>` : ''}
        <span class="art-glyph">${art.glyph}</span>
        <span class="art-name">${art.shortName}</span>
        <span class="art-meta">${sourceRhymeTag(art)} · 气${formatQi(art.baseQi)}</span>
      `;
      btn.onmouseenter = () => {
        scene.hoveredUid = art.uid;
        setHint(
          `<b style="color:${art.hex}">${art.name}</b>（${sourceRhymeTag(art)}）· ${art.summary} · <span style="color:#ffe299">${art.comboTip}</span>`,
        );
      };
      btn.onmouseleave = () => {
        if (scene.hoveredUid === art.uid) scene.hoveredUid = null;
      };
      btn.onclick = () => {
        if (busy || session.phase !== 'FIGHT') return;
        sfx.unlock();
        const res = session.toggleSelectArt(art.uid);
        if (!res.changed) {
          if (res.reason) toast(res.reason);
          return;
        }
        sfx.chime(session.selectedArtUids.length);
        scene.pulseSelect(art.uid);
        renderAll();
      };
      return btn;
    }),
  );

  scene.setBoardState(arts, session.selectedArtUids);
}

function renderComboBar(): void {
  const preview = session.getPreview();
  const cost = session.currentTurnQiCost;
  $('cast-cost').textContent = cost === 0 ? '首招免耗' : `耗气 ${cost}`;

  if (preview.arts.length === 0) {
    comboSeqEl.innerHTML = '尚未起势 · 请依次点击主角身前的悬空道法排布连招';
    comboResEl.replaceChildren();
    comboEstEl.innerHTML = `本回合共凝成 <b>${session.floatingArts.length}</b> 道浮空道法，可手动连选最多 <b>${session.maxCombo}</b> 式`;
    btnCast.disabled = true;
    btnClear.hidden = true;
    return;
  }

  comboSeqEl.innerHTML = preview.arts
    .map((a, idx) => `<b style="color:${a.hex}">${ORDER_GLYPHS[idx]}·${a.shortName}</b>`)
    .join('<span class="seq-arrow">→</span>');

  comboResEl.replaceChildren(
    ...preview.resonances.map((r) => {
      const span = document.createElement('span');
      span.className = 'res-pill';
      span.style.color = r.color;
      span.textContent = r.name;
      span.title = r.desc;
      return span;
    }),
  );

  const cls = preview.canLikelyBreak ? 'ok' : 'warn';
  const verdict = preview.canLikelyBreak ? '有望一击破障' : '尚缺火候（可调整顺位或赌天机爆发）';
  comboEstEl.innerHTML = `神识预估（未计随机天机）：<b class="${cls}">${formatQi(preview.estimatedDamage)}</b> / ${formatQi(session.stageThreshold)} · ${verdict}`;
  btnCast.disabled = busy || session.phase !== 'FIGHT';
  btnClear.hidden = busy || session.phase !== 'FIGHT';
}

function renderAll(): void {
  scene.setFoe(session.foe);
  renderHud();
  renderDrawnRhymes();
  renderFloatingArts();
  renderComboBar();
}

async function onCast(): Promise<void> {
  if (busy || session.phase !== 'FIGHT' || session.selectedArtUids.length === 0) return;
  sfx.unlock();
  busy = true;
  shownDamage = 0;
  renderComboBar();

  const outcome = session.castSelectedCombo();
  if (!outcome) {
    busy = false;
    renderAll();
    return;
  }

  await scene.playCast(outcome, (step) => {
    shownDamage = step.cumulativeDamage;
    renderHud();
    if (step.resonances.length > 0) {
      setHint(`连招触发：${step.resonances.map((r) => `<b style="color:${r.color}">${r.name}</b>`).join(' · ')}`);
    }
  });

  busy = false;
  const nextPhase = session.phase as string;
  if (outcome.broken) {
    if (nextPhase === 'VICTORY') {
      openEndModal(true);
    } else {
      openRestModal(outcome.willBreakthrough);
    }
  } else if (nextPhase === 'DEFEAT') {
    openEndModal(false);
  } else {
    shownDamage = 0;
    toast(`未能破障！魔修反击扣真气 ${outcome.foeCounterDamage}，已重新汲取道韵`, 3200);
    renderAll();
  }
}

// ---------------- 洞府休整期（拾韵 + 手动五合一升阶斟酌） ----------------
function openRestModal(willBreakthrough: boolean): void {
  const nextRealmRule = willBreakthrough ? REALM_RULES[Math.min(REALM_RULES.length - 1, session.realm + 1)] : null;
  const fusions = session.getFusionCandidates();
  const summary = session.getDeckSummary();

  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h2>洞府休整 · 悟道炼韵</h2>
        <div class="modal-sub">已破 ${session.stagesCleared} 关 · 当前真气 ${session.qi}/${session.maxQi} · 灵库共 ${session.deck.length} 枚道韵</div>
      </div>

      ${nextRealmRule ? `<div class="rest-banner">✦ <b>大境界破境在即</b>：出关后将踏入 <b>${nextRealmRule.name}</b>（真气回满至 ${nextRealmRule.maxQi}）—— ${nextRealmRule.unlockHeadline}</div>` : ''}

      <div class="rest-section-title">一、战后拾韵（三选一收入灵库并调息回气）</div>
      <div class="loot-grid" id="rest-loots"></div>

      <div class="rest-section-title">二、同韵五合一生阶（需亲自斟酌：5 枚同种同阶 → 1 枚高阶）</div>
      <div class="fusion-list" id="rest-fusions"></div>

      <div class="rest-section-title">三、当前道韵灵库全貌</div>
      <div class="deck-grid" id="rest-deck"></div>

      <div class="modal-foot">
        <button type="button" class="primary-btn" id="btn-leave-rest">
          ${willBreakthrough ? `破境出关 · 踏入${nextRealmRule?.name ?? ''}` : '出关迎战下一敌'}
        </button>
      </div>
    </div>
  `;

  // 渲染三选一礼包
  const lootBox = modalEl.querySelector('#rest-loots')!;
  lootBox.replaceChildren(
    ...session.pendingLoot.map((pack) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'loot-card';
      btn.disabled = session.lootPicked;
      btn.innerHTML = `
        <h3>${pack.title}</h3>
        <p>${pack.flavor} · 调息回真气 +${pack.qiHeal}</p>
        <div class="loot-tags">
          ${pack.rhymes
            .map((r) => {
              const m = RHYME_META[r.type];
              return `<span class="rhyme-chip" style="--r-rgb:${m.rgb}"><img src="${m.artFile}" alt=""/>${m.name}${ROMAN_TIER[r.tier]} ×${r.count}</span>`;
            })
            .join('')}
        </div>
      `;
      btn.onclick = () => {
        const res = session.chooseLoot(pack.id);
        if (res.success) {
          sfx.chime(4);
          toast(res.message);
          openRestModal(willBreakthrough);
        }
      };
      return btn;
    }),
  );

  // 渲染五合一斟酌区
  const fuseBox = modalEl.querySelector('#rest-fusions')!;
  if (fusions.length === 0) {
    fuseBox.innerHTML = `<div class="modal-sub">暂无达到 ${FUSION_REQUIRED_COUNT} 枚的同种同阶道韵。先拾取上方战利品，或保留灵库厚度迎战下一敌。</div>`;
  } else {
    fuseBox.replaceChildren(
      ...fusions.map((f) => {
        const meta = RHYME_META[f.type];
        const row = document.createElement('div');
        row.className = 'fusion-row';
        row.innerHTML = `
          <div class="fusion-info">
            <div><b style="color:${meta.hex}">${meta.name} ${ROMAN_TIER[f.tier]}阶</b>（当前持有 ${f.count} 枚） → 凝炼为 <b>1 枚 ${meta.name} ${ROMAN_TIER[f.nextTier]}阶</b></div>
            <div class="fusion-warn">
              利弊斟酌：单枚威力 <b>×${f.powerBefore.toFixed(1)} → ×${f.powerAfter.toFixed(1)}</b>；但该道韵在灵库中的抽中占比将从 <b>${Math.round(f.shareBefore * 100)}%</b> 降至 <b>${Math.round(f.shareAfter * 100)}%</b>（总牌数 ${f.deckTotalBefore} → ${f.deckTotalAfter}）
            </div>
          </div>
          <button type="button" class="fuse-btn">五合一生阶</button>
        `;
        row.querySelector('.fuse-btn')!.addEventListener('click', () => {
          const res = session.fuseFiveRhymes(f.type, f.tier);
          if (res.success) {
            sfx.win();
            toast(res.message);
            openRestModal(willBreakthrough);
          }
        });
        return row;
      }),
    );
  }

  // 渲染灵库全貌
  const deckBox = modalEl.querySelector('#rest-deck')!;
  deckBox.replaceChildren(
    ...summary.map((item) => {
      const meta = RHYME_META[item.type];
      const cell = document.createElement('div');
      cell.className = 'deck-cell';
      const detail = item.tiers.length
        ? item.tiers.map((t) => `${ROMAN_TIER[t.tier]}阶×${t.count}`).join(' · ')
        : '暂无';
      cell.innerHTML = `
        <img src="${meta.artFile}" alt="" />
        <div>
          <div class="d-name" style="color:${meta.hex}">${meta.name}（共 ${item.total}）</div>
          <div class="d-counts">${detail}</div>
        </div>
      `;
      return cell;
    }),
  );

  modalEl.querySelector('#btn-leave-rest')!.addEventListener('click', () => {
    if (!session.lootPicked && session.pendingLoot.length > 0) {
      toast('先从上方选一组道韵战利品再出关也不迟！');
      return;
    }
    const adv = session.leaveRestAndAdvance();
    modalEl.hidden = true;
    shownDamage = 0;
    if (adv.breakthrough && adv.newRealmName) {
      sfx.win();
      toast(`破境成功！踏入「${adv.newRealmName}」，新道法与连招上限已解封！`, 3600);
    }
    renderAll();
  });

  modalEl.hidden = false;
}

function openBookModal(): void {
  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h2>道法图谱与顺位共鸣</h2>
        <div class="modal-sub">每回合自动按最高优先级凝法 · 境界越高解封越多</div>
      </div>
      <div class="rest-section-title">一、顺位连招化学反应（点击顺序决定威能！）</div>
      <div class="recipe-grid">
        <div class="recipe-item"><b style="color:#baeef8">云起生势</b>：云雾类道法作为第壹招起手，底气 +25%、倍率 +0.2</div>
        <div class="recipe-item"><b style="color:#76f8dc">雾中藏剑</b>：先云雾 → 后剑法，飞剑穿雾基础气 ×1.65、倍率 +0.45</div>
        <div class="recipe-item"><b style="color:#ff9e5c">剑引天雷</b>：先剑法 → 后雷法，引动剑痕招雷，倍率大幅暴涨</div>
        <div class="recipe-item"><b style="color:#6eeaff">分光叠浪</b>：分光镜置于攻伐道法前一位，下招连发 ×1.55</div>
        <div class="recipe-item"><b style="color:#c89eff">岁月回溯</b>：逆流/五行迷阵紧接主力技后施放，立即重演上一道法</div>
        <div class="recipe-item"><b style="color:#ff7048">极境收官</b>：≥3 式连招且末位为雷法/生死意境，终结倍率 ×1.35</div>
      </div>
      <div class="rest-section-title">二、组合道法配方（按境界解封）</div>
      <div class="recipe-grid">
        ${COMBO_RECIPES.map((r) => {
          const unlocked = r.minRealm <= session.realm;
          const ing = r.ingredients.map((t) => RHYME_META[t].name).join(' + ');
          return `
            <div class="recipe-item${unlocked ? '' : ' locked'}">
              <div><b style="color:${r.hex}">${r.name}</b> · <small>${REALM_RULES[r.minRealm].name}解封 ${unlocked ? '（已悟）' : '（未解封）'}</small></div>
              <div>配方：<b>${ing}</b></div>
              <div>${r.summary}</div>
              <div style="color:#ffe299">${r.procDesc}</div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="modal-foot">
        <button type="button" class="primary-btn" id="btn-close-modal">合上玉简</button>
      </div>
    </div>
  `;
  modalEl.querySelector('#btn-close-modal')!.addEventListener('click', () => (modalEl.hidden = true));
  modalEl.hidden = false;
}

function openDeckModal(): void {
  const summary = session.getDeckSummary();
  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h2>道韵灵库（共 ${session.deck.length} 枚）</h2>
        <div class="modal-sub">每回合抽取 ${session.realmRule.drawCount} 枚自动凝法 · 战后休整期可手动 5 合 1 升阶</div>
      </div>
      <div class="deck-grid">
        ${summary
          .map((item) => {
            const meta = RHYME_META[item.type];
            const detail = item.tiers.length
              ? item.tiers.map((t) => `${ROMAN_TIER[t.tier]}阶×${t.count}`).join(' · ')
              : '暂无';
            return `
              <div class="deck-cell">
                <img src="${meta.artFile}" alt="" />
                <div>
                  <div class="d-name" style="color:${meta.hex}">${meta.name}（共 ${item.total}）</div>
                  <div class="d-counts">${detail}</div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
      <div class="modal-foot">
        <button type="button" class="primary-btn" id="btn-close-modal">返回斗法</button>
      </div>
    </div>
  `;
  modalEl.querySelector('#btn-close-modal')!.addEventListener('click', () => (modalEl.hidden = true));
  modalEl.hidden = false;
}

function openEndModal(victory: boolean): void {
  modalEl.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <h2>${victory ? '化神圆满 · 飞升得道' : '真气枯竭 · 兵解重修'}</h2>
        <div class="modal-sub">本世战绩</div>
      </div>
      <p style="font-size:15px;line-height:1.8;color:#d6efec;">
        共破 <b>${session.stagesCleared}</b> 关 · 最高境界 <b>${session.stageName}</b> ·
        单次连招最高产气 <b>${formatQi(session.maxSingleDamage)}</b> ·
        休整期五合一生阶 <b>${session.totalFusions}</b> 次。
      </p>
      <div class="modal-foot">
        <button type="button" class="primary-btn" id="btn-restart-run">重修一世</button>
      </div>
    </div>
  `;
  modalEl.querySelector('#btn-restart-run')!.addEventListener('click', () => {
    modalEl.hidden = true;
    restartRun();
  });
  modalEl.hidden = false;
}

function restartRun(): void {
  session = new DaoArtSession();
  busy = false;
  shownDamage = 0;
  modalEl.hidden = true;
  renderAll();
  toast('已重修一世，身前道法重新凝聚。');
}

// 绑定按钮
btnCast.addEventListener('click', () => void onCast());
btnClear.addEventListener('click', () => {
  if (busy) return;
  session.clearSelection();
  renderAll();
});
$('btn-book').addEventListener('click', openBookModal);
$('btn-deck').addEventListener('click', openDeckModal);
$('btn-reset').addEventListener('click', restartRun);
$('btn-mute').addEventListener('click', (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  const nextMuted = sound.toggleMute();
  b.setAttribute('aria-pressed', String(nextMuted));
  b.textContent = nextMuted ? '静' : '音';
});

renderAll();
