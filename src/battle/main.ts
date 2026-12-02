// ============================================================
// DaoRing · 斗法模式入口（瘦身编排层，< 150 行）
// ============================================================
import { sound } from '../audio';
import { BOARD } from '../config';
import { ROMAN } from './daoVisual';
import {
  animateTotalCultivation,
  finishComboCounter,
  hideMangaClimax,
  openEndModal,
  playHeroCutIn,
  playFoeMangaClimax,
  playPlayerMangaClimax,
  resetLiveAttackHud,
  resetComboCounter,
  updateComboCounter,
  openRewardModal,
  openSpyModal,
  openStackedLedger,
  refreshStackedWash,
  
  resetDisplayedCultivation,
  
  renderHand,
  setHint,
  toast,
  updateBattleScore,
  updateHud,
  updateLiveAttackHud,
  updateZoomButtonLabel,
} from './hud';
import { bindCanvasInput, setZoom } from './input';
import {
  STAGE_H, STAGE_W, clearVisualEffects, fireFoeSalvo, firePlayerSalvo, getEffectiveDt, handleBeatVisual,
  initRenderer, render, sparkEmptyConduit, triggerFormationRise, updateVisuals,
} from './render';
import { sfx } from './sfx';
import { stackedInitialPower } from './stackedRings';
import {
  applyTripleFusion, fleeAndRerollOpponent, getBattleState, jumpToStageState, quickFillActiveRing, startNewRunState,
  startZhouTianPlayback, stepCamera, tickPlayback,
} from './state';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const stageEl = $('stage');
const canvas = $<HTMLCanvasElement>('cv');
const jumpSelect = $<HTMLSelectElement>('jump-stage');

function fitStage(): void {
  const s = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stageEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)})`;
}
fitStage();
window.addEventListener('resize', fitStage);
initRenderer(canvas);

function startNewRun(): void {
  startNewRunState(Math.random, 'stacked');
  clearVisualEffects();
  resetDisplayedCultivation();
  resetComboCounter();
  resetLiveAttackHud();
  hideMangaClimax();
  $('modal').hidden = true;
  $('wash-board').hidden = true;
  jumpSelect.value = '0';
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  renderHand();
  // 法阵升起开场动效：仅在本局棋盘首次出现时播放一次，不随每回合「周天」重放
  triggerFormationRise();
  setHint('炼气开脉 · 点击阵眼查看道韵，从下方抽取起手道法。');
}

function onRunClick(): void {
  if (!$('modal').hidden) return;
  sfx.unlock();
  const pb = startZhouTianPlayback();
  if (!pb) return;
  renderHand();
  setZoom(false, updateZoomButtonLabel);
  clearVisualEffects();
  resetComboCounter();
  resetLiveAttackHud();
  hideMangaClimax();
  updateHud(pb.baseQi, pb.mult, 0);
  setHint('诸环归一 · 主光晕逐环顺跑，招式在最后一环收束后齐射。');
  sfx.chime(2);
}

bindCanvasInput(canvas, {
  onZoomLabel: updateZoomButtonLabel,
  onRenderHand: renderHand,
  onHint: setHint,
  onToast: toast,
  onWashTarget: refreshStackedWash,
});

$('btn-run').addEventListener('click', onRunClick);
$('btn-ledger').addEventListener('click', openStackedLedger);
$('btn-spy').addEventListener('click', () => {
  if (getBattleState().playback) return;
  sfx.chime(2);
  openSpyModal();
});
$('btn-flee').addEventListener('click', () => {
  const res = fleeAndRerollOpponent();
  if (!res.ok) {
    toast('修为不足以遁走，只能背水一战！');
    return;
  }
  sfx.chime(1);
  const power = stackedInitialPower(getBattleState().stageIndex);
  updateHud(power.base, power.mult, 0);
  toast(`已耗 ${res.cost} 修为遁走，前方遭遇新魔修「${res.opponent.name}」！`, 3000);
});
$('btn-zoom').addEventListener('click', () => setZoom(!getBattleState().camera.isZoomedIn, updateZoomButtonLabel));
$('btn-autofill').addEventListener('click', () => {
  const placed = quickFillActiveRing();
  if (placed <= 0) {
    toast('当前没有可一键填入的空槽或手牌');
    return;
  }
  sfx.chime(3);
  renderHand();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  toast(`已一键布入 ${placed} 枚道韵至活跃环！`);
  setHint('可点击阵上任意道韵收回微调，满意后点「周天」运转破障！');
});
$('btn-fuse').addEventListener('click', () => {
  const upgraded = applyTripleFusion();
  if (!upgraded) return;
  sfx.win();
  renderHand();
  toast(`三合一生阶成功：获得 ${upgraded.name} ${ROMAN[upgraded.level]}阶！`);
});
jumpSelect.addEventListener('change', () => {
  if (getBattleState().playback) return;
  const rule = jumpToStageState(Number(jumpSelect.value));
  clearVisualEffects();
  resetDisplayedCultivation();
  resetComboCounter();
  resetLiveAttackHud();
  hideMangaClimax();
  $('modal').hidden = true;
  $('wash-board').hidden = true;
  const power = stackedInitialPower(rule.stageIndex);
  updateHud(power.base, power.mult, 0);
  renderHand();
  // 跳关（仅 QA/调试下拉框）同样会重建全新棋盘，补放一次升起冨效
  triggerFormationRise();
  setHint(`${rule.stageTitle} · 跳关预览，此局不计功德。`);
  if (rule.coreName) toast(`已切至第 ${rule.stageNumber} 关 · ${rule.coreName} · ${rule.activeRingCount}环`);
});
$('btn-mute').addEventListener('click', (e) => {
  (e.currentTarget as HTMLButtonElement).textContent = sound.toggleMute() ? '🔇 静音' : '🔊 音效';
});
$('btn-reset').addEventListener('click', startNewRun);

startNewRun();
let lastReleaseStreak = 0;
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  const effDt = getEffectiveDt(dt);
  stepCamera(dt);
  tickPlayback(effDt, {
    onEmptyConduit: sparkEmptyConduit,
    onBeat: (beat, bctx) => {
      handleBeatVisual(beat, bctx, playHeroCutIn);
      if (beat.effectName && beat.sourceRing !== undefined) {
        setHint(`第${beat.sourceRing + 1}环 · ${beat.at.slot + 1}眼 · ${beat.effectName} ${beat.text}`);
        const st = getBattleState();
        $('stack-guard').textContent = `本轮护盾 ${st.playback?.shownGuard ?? 0}`;
        $('window-tip').textContent = `第 ${(st.playback?.activeAnimRing ?? 0) + 1} / ${st.board.length} 环 · 走满后齐射`;
      }
    },
    onAttackBuffered: (_att, all) => {
      lastReleaseStreak = all.length;
      const sumQi = all.reduce((acc, a) => acc + a.qi, 0);
      updateComboCounter(all.length, sumQi);
    },
    onOrbitSettled: () => { setHint('周天收束 · 蓄势待发'); sfx.chime(2); },
    onLiveAttackUpdate: (livePower, base, mult, attackCount, highlights) => {
      updateBattleScore(base, mult, livePower);
      updateLiveAttackHud(livePower, base, mult, attackCount, highlights);
    },
    onPlayerClimaxStart: (attacks, totalQi, highlights) => {
      sfx.win();
      playPlayerMangaClimax(attacks, totalQi, highlights);
      setHint(`我方先手爆发！总攻击值 ${totalQi}，即将全军齐射！`);
    },
    onPlayerSalvoFire: (attacks, _totalQi, highlights, strike) => {
      hideMangaClimax();
      firePlayerSalvo(attacks, highlights, strike);
    },
    onFoeClimaxStart: (foeSim, foe) => {
      sfx.thunder();
      playFoeMangaClimax(foeSim, foe);
      setHint(`${foe.name} 正在催动魔阵反攻！`);
    },
    onFoeSalvoFire: (foeSim, strike) => {
      hideMangaClimax();
      fireFoeSalvo(foeSim, strike);
    },
    onHudUpdate: updateHud,
    onCultivationChanged: animateTotalCultivation,
    onPlaybackComplete: (finalQi, outcome) => {
      finishComboCounter(lastReleaseStreak); lastReleaseStreak = 0;
      const power = stackedInitialPower(getBattleState().stageIndex);
      updateHud(power.base, power.mult, finalQi);
      renderHand();
      if (outcome === 'ASCENDED') {
        sfx.win();
        openEndModal(true, startNewRun);
      } else if (outcome === 'REWARD') {
        sfx.win();
        openRewardModal(startNewRun);
      } else if (outcome === 'FALLEN') {
        sfx.fail();
        openEndModal(false, startNewRun);
      } else {
        toast('本轮交锋已毕，可更换道法后继续斗法。', 2800);
        setHint('点击道法更换运用，点「窥探魔修」查看对手阵盘。');
      }
    },
  });
  updateVisuals(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
