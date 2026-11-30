// ============================================================
// 仙侠浮空道法 · Canvas 意境舞台渲染器
// 特点：
//   - 去除地面棋盘椭圆槽，在主角身前半空呈现无边框浮空道法意象（云雾、飞剑、雷印、符阵、生死轮）
//   - 手动点选连招后，道法之间以飘逸灵丝按 壹→贰→叁 顺序勾连并流动气机
//   - 出招演出：逐招化形轰击远方魔修 + 破障瞬间「0.35秒水墨留白顿帧」 + 魔修 21:9 特写反击
// ============================================================
import type { CastOutcome, ComboStepLog, FloatingDaoArt } from './daoArtEngine';
import { FOE_CUTIN_STYLE, type FoeArt, type FoeConfig } from './foes';
import { sfx } from './sfx';

export const STAGE_W = 1600;
export const STAGE_H = 900;

export interface Point {
  x: number;
  y: number;
}

export interface DaoSceneAssets {
  bg: string;
  foes: Record<FoeArt, string>;
  cutins: Record<FoeArt, string>;
}

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  rgb: string;
  phase: number;
}

interface CloudWisp {
  x: number;
  y: number;
  rx: number;
  ry: number;
  vx: number;
  alpha: number;
}

interface Projectile {
  kind: 'sword' | 'thunder' | 'mist' | 'domain' | 'foe';
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  t: number;
  dur: number;
  rgb: string;
  size: number;
  trail: Point[];
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  max: number;
  rgb: string;
}

interface Bolt {
  pts: Point[];
  life: number;
  max: number;
  rgb: string;
  width: number;
}

interface FloatCallout {
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  life: number;
  max: number;
}

const FOE_POS: Point = { x: 1090, y: 300 };
const HERO_ORIGIN: Point = { x: 350, y: 690 };

/** 计算 N 个浮空道法在主角身前半空中的弧形散落坐标 */
export function layoutFloatingArts(count: number): Point[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 820, y: 515 }];
  const pts: Point[] = [];
  const leftX = count >= 5 ? 430 : 495;
  const rightX = count >= 5 ? 1230 : 1165;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const x = leftX + (rightX - leftX) * u;
    // 中间微沉、两侧微扬的缥缈弧线，避开左下主角肩部与远端魔修
    const arc = Math.sin(u * Math.PI);
    const y = 555 - arc * 68 + (i % 2 === 0 ? -12 : 14);
    pts.push({ x, y });
  }
  return pts;
}

export class DaoArtScene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bgImg = new Image();
  private readonly foeImgs: Record<FoeArt, HTMLImageElement>;
  private readonly cutinSrcs: Record<FoeArt, string>;
  private readonly cutinEl: HTMLElement | null;

  public foe: FoeConfig | null = null;
  public arts: FloatingDaoArt[] = [];
  public selectedUids: string[] = [];
  public hoveredUid: string | null = null;
  public activeStepArtUid: string | null = null;

  private time = 0;
  private lastTs = 0;
  private rafId = 0;

  private foeAlpha = 1;
  private foeHit = 0;
  private foeDead = false;
  private inkFreeze = 0;
  private shake = 0;
  private mistIntensity = 0.25;
  private domainFlash = 0;
  private domainRgb = '160,248,232';

  private readonly motes: Mote[] = [];
  private readonly clouds: CloudWisp[] = [];
  private readonly projectiles: Projectile[] = [];
  private readonly waves: Shockwave[] = [];
  private readonly bolts: Bolt[] = [];
  private readonly callouts: FloatCallout[] = [];

  constructor(canvas: HTMLCanvasElement, assets: DaoSceneAssets, cutinEl: HTMLElement | null) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    this.cutinEl = cutinEl;
    this.cutinSrcs = assets.cutins;

    this.bgImg.src = assets.bg;
    this.foeImgs = {
      elder: this.loadImg(assets.foes.elder),
      corpse: this.loadImg(assets.foes.corpse),
      lord: this.loadImg(assets.foes.lord),
      bone: this.loadImg(assets.foes.bone),
      god: this.loadImg(assets.foes.god),
    };

    for (let i = 0; i < 48; i++) {
      this.motes.push({
        x: Math.random() * STAGE_W,
        y: Math.random() * STAGE_H,
        vx: (Math.random() - 0.5) * 14,
        vy: -8 - Math.random() * 18,
        r: 1.5 + Math.random() * 2.8,
        alpha: 0.2 + Math.random() * 0.45,
        rgb: i % 3 === 0 ? '255,222,138' : '152,248,236',
        phase: Math.random() * Math.PI * 2,
      });
    }
    for (let i = 0; i < 10; i++) {
      this.clouds.push({
        x: Math.random() * STAGE_W,
        y: 260 + Math.random() * 440,
        rx: 220 + Math.random() * 240,
        ry: 48 + Math.random() * 58,
        vx: 8 + Math.random() * 12,
        alpha: 0.05 + Math.random() * 0.07,
      });
    }
  }

  private loadImg(src: string): HTMLImageElement {
    const img = new Image();
    img.src = src;
    return img;
  }

  public start(): void {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public setFoe(foe: FoeConfig): void {
    this.foe = foe;
    this.foeDead = false;
    this.foeAlpha = 1;
    this.foeHit = 0;
  }

  public setBoardState(arts: FloatingDaoArt[], selectedUids: string[]): void {
    this.arts = arts;
    this.selectedUids = selectedUids;
  }

  public pulseSelect(artUid: string): void {
    const idx = this.arts.findIndex((a) => a.uid === artUid);
    if (idx < 0) return;
    const pts = layoutFloatingArts(this.arts.length);
    const p = pts[idx];
    const art = this.arts[idx];
    this.waves.push({ x: p.x, y: p.y, r: 16, maxR: 110, life: 0.45, max: 0.45, rgb: art.rgb });
  }

  /** 播放完整连招演出（按顺位逐招释放 + 水墨留白顿帧 + 破障或反击） */
  public async playCast(
    outcome: CastOutcome,
    onStep: (step: ComboStepLog) => void,
  ): Promise<void> {
    const pts = layoutFloatingArts(this.arts.length);
    const posOf = (uid: string): Point => {
      const idx = this.arts.findIndex((a) => a.uid === uid);
      return idx >= 0 && pts[idx] ? pts[idx] : { x: 780, y: 520 };
    };

    this.mistIntensity = 0.28;
    for (const step of outcome.steps) {
      this.activeStepArtUid = step.art.uid;
      const origin = posOf(step.art.uid);
      onStep(step);

      // 发射对应意象特效
      this.spawnStepVfx(step, origin);
      if (step.art.tags.includes('mist')) {
        this.mistIntensity = Math.min(0.72, this.mistIntensity + 0.22);
      }

      // 飘出共鸣或天机词条
      let offsetY = 0;
      for (const r of step.resonances) {
        this.callouts.push({
          x: origin.x,
          y: origin.y - 68 - offsetY,
          text: r.name,
          color: r.color,
          size: 24,
          life: 1.25,
          max: 1.25,
        });
        offsetY += 30;
      }
      if (step.randomProc) {
        this.callouts.push({
          x: FOE_POS.x,
          y: FOE_POS.y - 115,
          text: step.randomProc,
          color: '#ffe28a',
          size: 23,
          life: 1.4,
          max: 1.4,
        });
      }

      await this.wait(280);
      this.foeHit = 1.0;
      this.shake = Math.max(this.shake, step.isCrit ? 12 : 6);
      sfx.hit();

      this.callouts.push({
        x: FOE_POS.x + (Math.random() - 0.5) * 90,
        y: FOE_POS.y - 40,
        text: `${step.isEcho ? '回溯 ' : ''}+${step.stepDamage}`,
        color: step.isCrit ? '#ffd972' : step.art.hex,
        size: step.isCrit ? 38 : 30,
        life: 1.15,
        max: 1.15,
      });

      // 破障一瞬：触发 0.35 秒水墨留白顿帧！
      if (step.crossedThreshold) {
        this.inkFreeze = 0.38;
        this.domainFlash = 0.75;
        this.domainRgb = '230,248,242';
        this.shake = 18;
        this.waves.push({ x: FOE_POS.x, y: FOE_POS.y, r: 24, maxR: 380, life: 0.7, max: 0.7, rgb: '190,255,238' });
        sfx.win();
        await this.wait(420);
      } else {
        await this.wait(220);
      }
    }

    this.activeStepArtUid = null;

    if (outcome.broken) {
      this.foeDead = true;
      this.waves.push({ x: FOE_POS.x, y: FOE_POS.y, r: 10, maxR: 420, life: 0.8, max: 0.8, rgb: '255,222,126' });
      await this.wait(580);
    } else if (outcome.foeCounterDamage > 0) {
      await this.playFoeCounter(outcome.foeBefore, outcome.foeCounterDamage);
    }
    this.mistIntensity = 0.25;
  }

  private spawnStepVfx(step: ComboStepLog, origin: Point): void {
    const { art } = step;
    this.waves.push({ x: origin.x, y: origin.y, r: 14, maxR: 135, life: 0.5, max: 0.5, rgb: art.rgb });

    if (art.visual === 'swords') {
      const count = art.isComboArt ? 9 : 4;
      sfx.sword();
      for (let i = 0; i < count; i++) {
        const spread = (i - (count - 1) / 2) * 38;
        this.projectiles.push({
          kind: 'sword',
          x0: origin.x + (Math.random() - 0.5) * 40,
          y0: origin.y + (Math.random() - 0.5) * 26,
          cx: (origin.x + FOE_POS.x) * 0.5 + spread,
          cy: Math.min(origin.y, FOE_POS.y) - 90 - Math.random() * 80,
          x1: FOE_POS.x + (Math.random() - 0.5) * 60,
          y1: FOE_POS.y + (Math.random() - 0.5) * 50,
          t: -i * 0.04,
          dur: 0.34,
          rgb: art.rgb,
          size: art.isComboArt ? 16 : 12,
          trail: [],
        });
      }
    } else if (art.visual === 'thunder') {
      sfx.thunder();
      const bolts = art.isComboArt ? 4 : 2;
      for (let i = 0; i < bolts; i++) {
        this.bolts.push(this.makeBolt(FOE_POS.x + (i - 1) * 46, 20, FOE_POS.x + (Math.random() - 0.5) * 50, FOE_POS.y + 40, art.rgb, art.isComboArt ? 4.5 : 3));
      }
      this.domainFlash = 0.45;
      this.domainRgb = art.rgb;
    } else if (art.visual === 'domain' || art.visual === 'formation') {
      sfx.chime(4);
      this.domainFlash = 0.65;
      this.domainRgb = art.rgb;
      this.waves.push({ x: FOE_POS.x, y: FOE_POS.y, r: 20, maxR: 320, life: 0.65, max: 0.65, rgb: art.rgb });
      this.bolts.push(this.makeBolt(origin.x, origin.y, FOE_POS.x, FOE_POS.y, art.rgb, 3.2));
    } else {
      sfx.chime(2);
      for (let i = 0; i < 3; i++) {
        this.projectiles.push({
          kind: art.visual === 'mist' ? 'mist' : 'domain',
          x0: origin.x,
          y0: origin.y,
          cx: (origin.x + FOE_POS.x) * 0.5 + (i - 1) * 80,
          cy: (origin.y + FOE_POS.y) * 0.5 - 80,
          x1: FOE_POS.x,
          y1: FOE_POS.y,
          t: -i * 0.05,
          dur: 0.38,
          rgb: art.rgb,
          size: 15,
          trail: [],
        });
      }
    }
  }

  private async playFoeCounter(foe: FoeConfig, dmg: number): Promise<void> {
    const style = FOE_CUTIN_STYLE[foe.art];
    const cutin = this.cutinEl;
    if (cutin) {
      const img = cutin.querySelector('#cutin-img') as HTMLImageElement | null;
      const foeEl = cutin.querySelector('#cutin-foe');
      const skillEl = cutin.querySelector('#cutin-skill');
      if (img) img.src = this.cutinSrcs[foe.art];
      if (foeEl) foeEl.textContent = foe.name;
      if (skillEl) skillEl.textContent = style.skill;
      cutin.style.setProperty('--cutin-rgb', style.rgb);
      cutin.style.setProperty('--cutin-accent', style.accent);
      cutin.hidden = false;
      cutin.classList.add('active');
      sfx.thunder();
      await this.wait(680);
      cutin.classList.remove('active');
      cutin.hidden = true;
    }

    this.bolts.push(this.makeBolt(FOE_POS.x, FOE_POS.y, HERO_ORIGIN.x + 110, HERO_ORIGIN.y - 40, style.rgb, 5));
    this.shake = 14;
    this.domainFlash = 0.5;
    this.domainRgb = style.rgb;
    this.callouts.push({
      x: HERO_ORIGIN.x + 130,
      y: HERO_ORIGIN.y - 110,
      text: `真气 -${dmg}`,
      color: '#ff6e5a',
      size: 32,
      life: 1.2,
      max: 1.2,
    });
    await this.wait(440);
  }

  private makeBolt(x0: number, y0: number, x1: number, y1: number, rgb: string, width: number): Bolt {
    const pts: Point[] = [];
    const segs = 9;
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const jitter = i === 0 || i === segs ? 0 : (Math.random() - 0.5) * 44;
      pts.push({ x: x0 + (x1 - x0) * k + jitter, y: y0 + (y1 - y0) * k + jitter * 0.4 });
    }
    return { pts, life: 0.34, max: 0.34, rgb, width };
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private update(dt: number): void {
    this.time += dt;
    if (this.inkFreeze > 0) this.inkFreeze = Math.max(0, this.inkFreeze - dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 34);
    if (this.foeHit > 0) this.foeHit = Math.max(0, this.foeHit - dt * 3.4);
    if (this.domainFlash > 0) this.domainFlash = Math.max(0, this.domainFlash - dt * 2.1);
    if (this.foeDead && this.foeAlpha > 0) {
      this.foeAlpha = Math.max(0, this.foeAlpha - dt * 2.2);
    }

    for (const m of this.motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -20) {
        m.y = STAGE_H + 20;
        m.x = Math.random() * STAGE_W;
      }
      if (m.x < -20) m.x = STAGE_W + 20;
      if (m.x > STAGE_W + 20) m.x = -20;
    }

    for (const c of this.clouds) {
      c.x += c.vx * dt;
      if (c.x - c.rx > STAGE_W + 60) c.x = -c.rx - 40;
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.t += dt / p.dur;
      if (p.t >= 0 && p.t <= 1) {
        const u = 1 - p.t;
        const x = u * u * p.x0 + 2 * u * p.t * p.cx + p.t * p.t * p.x1;
        const y = u * u * p.y0 + 2 * u * p.t * p.cy + p.t * p.t * p.y1;
        p.trail.push({ x, y });
        if (p.trail.length > 10) p.trail.shift();
      }
      if (p.t >= 1.05) this.projectiles.splice(i, 1);
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.life -= dt;
      w.r = w.maxR * (1 - Math.max(0, w.life / w.max));
      if (w.life <= 0) this.waves.splice(i, 1);
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      c.y -= dt * 36;
      if (c.life <= 0) this.callouts.splice(i, 1);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, STAGE_W, STAGE_H);

    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    // 1. 背景演武巨殿 + 缥缈青墨雾气层
    if (this.bgImg.complete && this.bgImg.naturalWidth > 0) {
      ctx.save();
      if (this.inkFreeze > 0) {
        ctx.filter = 'grayscale(92%) contrast(135%) brightness(112%)';
      }
      ctx.drawImage(this.bgImg, 0, 0, STAGE_W, STAGE_H);
      ctx.restore();
    } else {
      ctx.fillStyle = '#0c151c';
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }

    // 柔和的仙侠青墨暮霭氛围罩（弱化生硬暖橘，突出缥缈空灵）
    const veil = ctx.createLinearGradient(0, 0, 0, STAGE_H);
    veil.addColorStop(0, `rgba(12, 26, 36, ${0.36 + this.mistIntensity * 0.25})`);
    veil.addColorStop(0.55, `rgba(18, 36, 44, ${0.18 + this.mistIntensity * 0.2})`);
    veil.addColorStop(1, 'rgba(8, 16, 22, 0.52)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // 2. 漂浮云雾
    for (const c of this.clouds) {
      const g = ctx.createRadialGradient(c.x, c.y, 10, c.x, c.y, c.rx);
      g.addColorStop(0, `rgba(196, 238, 242, ${c.alpha * (1 + this.mistIntensity)})`);
      g.addColorStop(1, 'rgba(196, 238, 242, 0)');
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(1, c.ry / c.rx);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, c.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. 远端魔修立绘 + 护体魔光
    this.drawFoe(ctx);

    // 4. 连招灵丝（按玩家点击顺位把悬空道法用气机丝线相连）
    this.drawSpiritThreads(ctx);

    // 5. 主角身前悬空道法意象（纯 Canvas 缥缈光效层，与透明交互层完美对齐）
    this.drawFloatingArtAuras(ctx);

    // 6. 弹道 / 雷霆 / 冲击波
    this.drawProjectiles(ctx);
    this.drawBolts(ctx);
    this.drawWaves(ctx);

    // 7. 漂浮灵气微尘
    for (const m of this.motes) {
      const a = m.alpha * (0.55 + 0.45 * Math.sin(this.time * 2.2 + m.phase));
      ctx.fillStyle = `rgba(${m.rgb},${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8. 意境闪光与飘字
    if (this.domainFlash > 0.01) {
      ctx.fillStyle = `rgba(${this.domainRgb},${(this.domainFlash * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
    }
    this.drawCallouts(ctx);

    ctx.restore();
  }

  private drawFoe(ctx: CanvasRenderingContext2D): void {
    if (!this.foe || this.foeAlpha <= 0.01) return;
    const img = this.foeImgs[this.foe.art];
    const scale = 0.42 * (this.foe.scale ?? 1);
    const bob = Math.sin(this.time * 2.1) * 5;
    const recoil = this.foeHit * 18;
    const x = FOE_POS.x + recoil;
    const y = FOE_POS.y + bob;

    // 护体魔光环
    ctx.save();
    ctx.globalAlpha = this.foeAlpha * 0.65;
    const style = FOE_CUTIN_STYLE[this.foe.art];
    const halo = ctx.createRadialGradient(x, y, 18, x, y, 140);
    halo.addColorStop(0, `rgba(${style.rgb}, 0.28)`);
    halo.addColorStop(0.65, `rgba(${style.rgb}, 0.12)`);
    halo.addColorStop(1, `rgba(${style.rgb}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, 140, 0, Math.PI * 2);
    ctx.fill();

    if (img && img.complete && img.naturalWidth > 0) {
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      ctx.globalAlpha = this.foeAlpha;
      if (this.foeHit > 0.2) {
        ctx.filter = `brightness(${1 + this.foeHit * 1.4}) hue-rotate(${this.foe.hue}deg)`;
      } else if (this.foe.hue) {
        ctx.filter = `hue-rotate(${this.foe.hue}deg)`;
      }
      ctx.drawImage(img, x - w / 2, y - h * 0.58, w, h);
    }
    ctx.restore();
  }

  private drawSpiritThreads(ctx: CanvasRenderingContext2D): void {
    if (this.selectedUids.length < 2) return;
    const pts = layoutFloatingArts(this.arts.length);
    const selectedPts: { p: Point; rgb: string }[] = [];
    for (const uid of this.selectedUids) {
      const idx = this.arts.findIndex((a) => a.uid === uid);
      if (idx >= 0 && pts[idx]) selectedPts.push({ p: pts[idx], rgb: this.arts[idx].rgb });
    }
    if (selectedPts.length < 2) return;

    ctx.save();
    for (let i = 0; i < selectedPts.length - 1; i++) {
      const a = selectedPts[i];
      const b = selectedPts[i + 1];
      const mx = (a.p.x + b.p.x) * 0.5;
      const my = (a.p.y + b.p.y) * 0.5 - 48;

      const grad = ctx.createLinearGradient(a.p.x, a.p.y, b.p.x, b.p.y);
      grad.addColorStop(0, `rgba(${a.rgb}, 0.85)`);
      grad.addColorStop(1, `rgba(${b.rgb}, 0.85)`);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.6;
      ctx.shadowColor = `rgba(${b.rgb}, 0.8)`;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.quadraticCurveTo(mx, my, b.p.x, b.p.y);
      ctx.stroke();

      // 沿灵丝流动的气机光点
      const u = (this.time * 0.85 + i * 0.3) % 1;
      const inv = 1 - u;
      const bx = inv * inv * a.p.x + 2 * inv * u * mx + u * u * b.p.x;
      const by = inv * inv * a.p.y + 2 * inv * u * my + u * u * b.p.y;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFloatingArtAuras(ctx: CanvasRenderingContext2D): void {
    const pts = layoutFloatingArts(this.arts.length);
    for (let i = 0; i < this.arts.length; i++) {
      const art = this.arts[i];
      const base = pts[i];
      const bob = Math.sin(this.time * 2.2 + i * 1.15) * 9;
      const x = base.x;
      const y = base.y + bob;
      const selected = this.selectedUids.includes(art.uid);
      const hovered = this.hoveredUid === art.uid;
      const active = this.activeStepArtUid === art.uid;
      const scale = active ? 1.28 : selected ? 1.12 : hovered ? 1.07 : 1.0;

      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      // 缥缈柔光晕（无方框边框）
      const rOuter = art.isComboArt ? 92 : 74;
      const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, rOuter);
      aura.addColorStop(0, `rgba(${art.rgb}, ${selected || active ? 0.44 : 0.25})`);
      aura.addColorStop(0.55, `rgba(${art.rgb}, ${selected ? 0.16 : 0.08})`);
      aura.addColorStop(1, `rgba(${art.rgb}, 0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
      ctx.fill();

      // 按意象类型绘制仙侠虚影（云雾 / 悬空飞剑 / 雷纹 / 分光双环 / 逆流轮 / 生死轮）
      this.drawArtManifestation(ctx, art, i, selected);
      ctx.restore();
    }
  }

  private drawArtManifestation(
    ctx: CanvasRenderingContext2D,
    art: FloatingDaoArt,
    seed: number,
    selected: boolean,
  ): void {
    const t = this.time + seed * 1.4;
    ctx.strokeStyle = `rgba(${art.rgb}, ${selected ? 0.92 : 0.62})`;
    ctx.fillStyle = `rgba(${art.rgb}, ${selected ? 0.9 : 0.65})`;

    if (art.visual === 'swords') {
      const count = art.isComboArt ? 5 : 3;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + t * 0.7;
        const ox = Math.cos(ang) * 30;
        const oy = Math.sin(ang) * 16 - 10;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(-0.45 + Math.sin(t * 2 + k) * 0.08);
        ctx.beginPath();
        ctx.moveTo(0, -24);
        ctx.lineTo(4, 14);
        ctx.lineTo(0, 20);
        ctx.lineTo(-4, 14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (art.visual === 'mist') {
      for (let k = 0; k < 4; k++) {
        const ang = t * 0.55 + k * 1.57;
        const ox = Math.cos(ang) * 20;
        const oy = Math.sin(ang) * 11;
        const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, 36);
        g.addColorStop(0, `rgba(${art.rgb}, 0.45)`);
        g.addColorStop(1, `rgba(${art.rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, oy, 36, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (art.visual === 'thunder') {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 3; k++) {
        const a = t * 2.2 + k * 2.09;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 14, Math.sin(a) * 14);
        ctx.lineTo(Math.cos(a + 0.35) * 32, Math.sin(a + 0.35) * 32);
        ctx.lineTo(Math.cos(a + 0.1) * 44, Math.sin(a + 0.1) * 44);
        ctx.stroke();
      }
    } else if (art.visual === 'domain' || art.visual === 'formation') {
      ctx.lineWidth = 2;
      ctx.save();
      ctx.rotate(t * 0.6);
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, Math.PI * 2);
      ctx.setLineDash([10, 8]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.rotate(-t * 1.2);
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.lineWidth = 1.9;
      ctx.save();
      ctx.rotate(t * (art.visual === 'reverse' ? -0.9 : 0.9));
      ctx.beginPath();
      ctx.ellipse(0, 0, 38, 18, 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, 38, 18, -0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.projectiles) {
      if (p.trail.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = `rgba(${p.rgb}, 0.85)`;
      ctx.lineWidth = p.kind === 'sword' ? 3.2 : 6;
      ctx.lineCap = 'round';
      ctx.shadowColor = `rgba(${p.rgb}, 0.95)`;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(p.trail[0].x, p.trail[0].y);
      for (let i = 1; i < p.trail.length; i++) ctx.lineTo(p.trail[i].x, p.trail[i].y);
      ctx.stroke();
      const head = p.trail[p.trail.length - 1];
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(head.x, head.y, p.size * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawBolts(ctx: CanvasRenderingContext2D): void {
    for (const b of this.bolts) {
      const a = Math.max(0, b.life / b.max);
      ctx.save();
      ctx.strokeStyle = `rgba(${b.rgb}, ${a.toFixed(3)})`;
      ctx.lineWidth = b.width;
      ctx.shadowColor = `rgba(${b.rgb}, 1)`;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      b.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawWaves(ctx: CanvasRenderingContext2D): void {
    for (const w of this.waves) {
      const a = Math.max(0, w.life / w.max);
      ctx.save();
      ctx.strokeStyle = `rgba(${w.rgb}, ${(a * 0.85).toFixed(3)})`;
      ctx.lineWidth = 3 * a + 1;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCallouts(ctx: CanvasRenderingContext2D): void {
    for (const c of this.callouts) {
      const a = Math.min(1, (c.life / c.max) * 1.5);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `700 ${c.size}px "Ma Shan Zheng", "Noto Serif SC", serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = c.color;
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 10;
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }
  }
}
