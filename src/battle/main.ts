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
  startNewRunState();
  clearVisualEffects();
  resetDisplayedCultivation();
  resetComboCounter();
  resetLiveAttackHud();
  hideMangaClimax();
  $('modal').hidden = true;
  jumpSelect.value = '0';
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  renderHand();
  // 法阵升起开场动效：仅在本局棋盘首次出现时播放一次，不随每回合「周天」重放
  triggerFormationRise();
  setHint('第 1 关·炼气开脉（1 环 9 位）：选下方道韵布阵，空位默认可传导，点「周天」破障！');
}

function onRunClick(): void {
  sfx.unlock();
  const pb = startZhouTianPlayback();
  if (!pb) return;
  renderHand();
  setZoom(false, updateZoomButtonLabel);
  clearVisualEffects();
  resetComboCounter();
  resetLiveAttackHud();
  hideMangaClimax();
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  setHint('周天流光运转中：主动技先蓄势暂存，收官瞬间漫画分镜全军齐射！');
  sfx.chime(2);
}

bindCanvasInput(canvas, {
  onZoomLabel: updateZoomButtonLabel,
  onRenderHand: renderHand,
  onHint: setHint,
  onToast: toast,
});

$('btn-run').addEventListener('click', onRunClick);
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
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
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
  updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, 0);
  renderHand();
  // 跳关（仅 QA/调试下拉框）同样会重建全新棋盘，补放一次升起冨效
  triggerFormationRise();
  setHint(`${rule.stageTitle} · 跳关预览，此局不计功德。`);
  if (rule.coreName) toast(`已切至第 ${rule.stageNumber} 关：前 ${rule.lockedRings} 环已凝聚为「${rule.coreName}」（不可更改）`);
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
    },
    onAttackBuffered: (_att, all) => {
      lastReleaseStreak = all.length;
      const sumQi = all.reduce((acc, a) => acc + a.qi, 0);
      updateComboCounter(all.length, sumQi);
    },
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
      updateHud(BOARD.initialBaseQi, BOARD.initialMultiplier, finalQi);
      if (outcome === 'ASCENDED') {
        sfx.win();
        openEndModal(true, startNewRun);
      } else if (outcome === 'REWARD') {
        sfx.win();
        openRewardModal();
      } else if (outcome === 'FALLEN') {
        sfx.fail();
        openEndModal(false, startNewRun);
      } else {
        toast('本轮交锋已毕！可调整阵盘位置，再催「周天」斩杀夺宝。', 2800);
        setHint('点「👁 窥探魔修」可随时查看对手阵盘与天材地宝，微调道韵顺序后再战！');
      }
    },
  });
  updateVisuals(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
