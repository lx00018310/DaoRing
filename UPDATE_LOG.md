# DaoRing 更新日志

## 2026-12-01 · 十二关机制复核

- 按正式阵盘的输出重校十二关魔修威压和修为。坊市价格和遁走成本随关卡递增。
- 玩家先手，魔修存活才反攻。实时攻击值累计已触发招式，暴击、升维和分光演出使用引擎实际属性。
- 免费战利品来自魔修阵盘与携带的宝物。没有可新增的宝物时仍可领道韵；领取成功后才能进阶。
- `npm run balance -- 160 1000` 改用正式斗法入口，以速布且只领免费战利品的打法统计，160 局中 135 局飞升。

## 2026-11-30 · v0.5 斗法场景数值膨胀、主角演出与构图重构

### Phase 0 · 代码体检与模块拆分
- 清理 8 个无引用的旧实验与废弃模块（`scene.ts`、`session.ts`、`geometry.ts`、`battleConfig.ts`、`daoArts.ts`、`daoArtEngine.ts`、`daoArtScene.ts`、`balatroShader.ts`）及 `tests/daoArts.test.ts`；保留教学关 `src/main.ts` 仍在使用的 `orbJuice.ts`。
- 从 `daoArts.ts` 提取道韵意象与国漫招式命名素材迁移至 `src/battle/heroArts.ts`。
- 将原 60KB 的 `src/battle/main.ts` 按职责拆分为 `state.ts`、`render.ts`、`input.ts`、`hud.ts` 与瘦身入口 `main.ts`（< 150 行），重写 `tests/battle.test.ts` 保留时间轴 600 随机阵盘一致性与敌方特写校验。

### Phase 1 · 数值膨胀与跨局成长
- HUD 新增永不清零的「本世总修为」累计数字，带 `requestAnimationFrame` 滚动动画与跨越 1万/10万/100万/1000万 门槛金色放大强调。
- 新增可收起/展开的「周天连携账本」抽屉，逐枪记录每步 `+` / `×` / 释放来源与最终汇总。
- 正式接入 `src/karma.ts`、`src/storage.ts`、`karma_talents.json` 与 `relics.json`：开局读取天赋加成、大境界突破（筑基/金丹/元婴/化神）弹出灵宝三选一并真实传入 `simulateBoardTick`、单局飞升/陨落结算功德并开放「参悟天赋」面板。
- 扩展 `daoVisual.ts` 的 `formatQi()` 支持「万亿」量级与非有限值保护。

### Phase 2 · 主角演出与连携叠加系统
- 新增 21:9 国漫风主角出招特写图 `public/assets/battle/cutin_hero.webp`，并在 `heroArts.ts` 定义全部 8 种道韵对应的招式名与配色。
- 新增 `src/battle/combo.ts` 实现 `resolveReleaseTier()`（1 档 8 剑 / 2 档 12 剑金光强化 / 3 档封顶 18 剑 + 主角 21:9 特写 + 泛白闪光 + 0.4× 慢动作）与非释放类触发次数递增放大及节点 `×N` 连击角标。
- 新增屏幕右上角格斗风格「连击计数器」UI，随连击数动态放大变色（白 → 金 → 赤红），3 连以上显示「连携终结！」。
- `render.ts` 接入独立主角立绘层 `hero_cultivator.webp`，支持呼吸动画与出招发光/高光反馈。

### Phase 3 · 阵盘与主角构图对齐
- 新增 `src/battle/layout.ts` 定义主角锚点 `HERO_ANCHOR` 并以相对偏移推导阵盘中心 `RING_CX`/`RING_CY`，三环全展开完整落于 1600×900 安全区且不遮挡主角面部。
- 新增 0.38s 缓出「法阵从主角身前升起/展开」开场动效与青金气机牵引丝，仅在点击「周天」运转瞬间触发。

### 验证
- `npm test` 通过，15 个测试文件共 72 项测试（新增 `battleProgress.test.ts`、`combo.test.ts`、`layout.test.ts`、`regression12.test.ts`）。
- `npm run build` 通过（`tsc --noEmit` + Vite 双入口构建 `index.html` 与 `battle.html`）。

## 2026-11-24 · 演武巨殿后肩视角与敌方招式特写

### 场景与阵盘

- 五个境界的斗法统一使用 `bg_martial_plaza_ots.webp`。主角绘入左下后肩前景，五名对手换用更新后的远景立绘，站在石台上并带有脚底接触阴影和暮色长影。六处火盆叠加动态火光与余烬。
- 五环阵盘下移并收扁，贴合地面石阵透视。全开时 40 个阵眼的点击区域通过重叠和舞台边界检查。

### 攻防演出

- 万剑诀和灵爆术从阵眼向远景对手飞行，投射物随距离缩小。
- 五名对手各有一张漫画特写图，并配有专属招式名、配色和速度线。反击先播放特写，再让魔焰雷球由远及近扑向主角。绝杀特写之后衔接连续雷击。

### 文件变更

- 新增 6 个素材文件，包括 `public/assets/battle/bg_martial_plaza_ots.webp` 和 5 张 `cutin_*.webp`。
- 修改 12 个文件，包括 `battle.html`、`src/battle/` 下的 `battle.css`、`foes.ts`、`geometry.ts`、`main.ts`、`scene.ts`，以及 5 张 `foe_*.webp` 和本日志。

### 验证

- `npm test` 通过，10 个测试文件共 70 项测试。
- `npm run build` 通过，确认新背景和 5 张特写图均进入构建产物。

## 2026-11-24 · 周天斗法与道韵灵印

### 道韵灵印

- 斗法的手牌、阵眼和战利品改用圆形道韵灵印。聚灵玉匣收纳待布阵的灵印，通过类别配色、品阶标记和流光区分道韵。手牌支持悬停倾斜和高光反馈。
- 炼气教学关的手牌和阵眼更新为同一套灵印贴图。两种模式共新增 8 张道韵贴图，位于 `public/assets/daos/`。

### 周天算分与打击演出

- 斗法加入 WebGL 道韵漩涡底景，灯色和动效响应境界、天劫与周天运转。
- 新算分台在演出期间显示基础气、倍率以及累计产气与破障门槛。数值变化和释招通过弹跳提示，达到破障门槛时高亮。
- 更新灵气流转、释招与命中演出，加入破障顿帧、冲击闪光和镜头反馈。

### 演武巨殿与角色美术

- 五个境界目前统一使用暮色演武巨殿背景 `bg_martial_plaza.webp`。场景采用左下方主角过肩构图，加入角色落地投影、七处火盆光晕和飘动余烬。
- 更新主角与五名魔修立绘的边缘和暮色逆光。移除 5 张尚未接入的境界背景。

### 验证

- `npm test` 通过，10 个测试文件共 70 项测试。
- `npm run build` 通过，完成 TypeScript 检查及两种模式的 Vite 构建。
