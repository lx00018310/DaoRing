# DaoRing 斗法场景优化计划（交给 Gemini 执行）

**基准提交**：`main` @ `f1d58fe`（"青竹星轨五重进阶十二关、凝聚核心锁定、高速暗亮触发反馈与对手特写"）
**编写者**：AWS Quick（代码分析 + 方案设计）
**执行者**：Gemini（请严格按阶段顺序执行，每阶段末尾有验收关卡，未通过不得进入下一阶段）
**最终验收**：AWS Quick 会在你完成后做代码审查，请保留每阶段的测试输出和截图供审查

---

## 0. 必读：工作方式与红线

### 0.1 分支与提交纪律
- **禁止直接提交到 `main`**。请先创建分支 `feat/battle-juice-overhaul`，所有阶段都在这个分支上提交。
- 每个阶段结束后提交一次，commit message 用 `feat(battle): [阶段X] <本阶段做了什么>` 的格式，不要把多个阶段混进一次提交。
- **不要**出现 `wip: checkpoint ...` 这种未完成状态的提交停留在分支历史的"最新"位置——如果某个阶段做了一半需要中断，要在 commit message 里写清楚"未完成：剩余 xxx"，并且不能让它成为下一阶段开始前分支的最终状态。
- 全部阶段完成后，**不要自己合并到 main**，保留在分支上等待人工审查后合并。

### 0.2 每阶段强制验收关卡（Definition of Done）
每个阶段完成后，必须**全部满足**才能进入下一阶段：
1. `npm test` 全部通过，且**明确列出**本阶段新增/修改了哪些测试文件、新增了多少个测试用例。
2. `npm run build` 通过（包含 `tsc --noEmit` 严格类型检查 + Vite 构建两种模式：`index.html` 教学关 + `battle.html` 正式模式）。
3. 用 `npm run dev` 实际跑一遍受影响的流程，在本阶段总结里描述"我实际点击/操作了什么，看到了什么"（不能只说"代码写好了"）。
4. 列出本阶段**新增、修改、删除**的文件清单（路径 + 一句话说明）。
5. 如果某个任务做不到或者需要偏离本计划，必须在总结里明确写出"为什么做不到"和"我做了什么替代方案"，不能悄悄跳过。

### 0.3 范围纪律
- **严禁**在未声明的情况下引入本计划之外的新机制、新页面、新依赖库。如果执行过程中发现需要新库（比如为了做更好的粒子效果），先在当前阶段末尾提出来，不要先用后说。
- **严禁**为了"方便"而重写已经工作正常的无关模块（例如 `twelveStages.ts` 里的 12 关数值规则、`timeline.ts` 的日志转换逻辑、`engine.ts`/`game.ts` 核心引擎）。本计划涉及的改动已经精确到文件级别，不在清单里的文件默认不动。
- 所有新文案、新道韵名、新招式名，**统一使用现有的修仙/国漫风格措辞**（参考 `daoArts.ts` 里已经写好的"青竹蜂云剑阵""万剑归宗·分光""极境赤雷印"这类命名风格），不要出现现代/西式网游用语。

---

## 1. 现状体检（执行前必须先理解这些事实）

### 1.1 当前"活代码"与"死代码"清单

| 文件 | 状态 | 说明 |
| --- | --- | --- |
| `battle.html` | **活** | 斗法模式页面骨架 |
| `src/battle/main.ts` | **活（但臃肿，60KB）** | 唯一真正跑在线上的控制器：状态、渲染、输入、DOM 全部写在一个文件里 |
| `src/battle/twelveStages.ts` | **活** | 十二关规则（炼气1环→筑基+2环→金丹凝聚+3环→元婴凝聚+3环→化神凝聚+3环），当前唯一的关卡系统 |
| `src/battle/foes.ts` + `src/data/foes.json` | **活** | 敌人配置、立绘、cut-in 特写配置 |
| `src/battle/timeline.ts` | **活** | 引擎日志 → 演出时间轴转换（`buildTimeline`/`pulseStateAt`），main.ts 仍在用 |
| `src/battle/daoVisual.ts` | **活** | 道韵简称/配色/formatQi |
| `src/battle/sfx.ts` | **活** | 音效 |
| `src/engine.ts` / `src/game.ts` / `src/config.ts` / `src/types.ts` | **活（核心引擎，不要动）** | 运转结算、对局状态、关卡配置、类型定义 |
| `src/karma.ts` + `src/storage.ts` + `src/data/relics.json` + `src/data/karma_talents.json` | **存在但未接入斗法模式** | 功德结算、天赋升级、灵宝配置、本地存档——这套系统完整存在于 `src/` 根目录，只是 `src/battle/main.ts` 调用 `simulateBoardTick` 时硬编码了 `{ relics: [] }`（第 519 行附近），灵宝/天赋/功德在斗法模式里完全不生效 |
| `src/battle/scene.ts` | **死代码** | 我早期做的 Canvas 渲染器，现在没有任何文件 import 它 |
| `src/battle/session.ts` | **死代码** | 我早期做的对局会话封装，没有文件 import 它 |
| `src/battle/geometry.ts` | **死代码** | 我早期做的阵盘几何计算，没有文件 import 它 |
| `src/battle/battleConfig.ts` | **死代码** | 没有文件 import 它（除了上面三个死文件互相引用）|
| `src/battle/daoArts.ts` | **死代码（但数据有价值）** | Gemini 实验性的"抽卡自动凝练连招"配置：里面的 `RHYME_META`（6 种道韵基础意象：剑韵/云韵/雷韵/分韵/逆韵/锋韵）、`COMBO_RECIPES`（组合招式名称、配色、台词）是很好的素材，但这套系统没有接入 `main.ts` |
| `src/battle/daoArtEngine.ts` / `src/battle/daoArtScene.ts` | **死代码** | 配合上面那套实验系统的引擎和渲染，完全没被引用 |
| `src/battle/balatroShader.ts` / `src/battle/orbJuice.ts` | **死代码** | 没有文件引用 |
| `tests/battle.test.ts` | **部分失效** | 测试的是 `session.ts`/`geometry.ts`/`scene.ts`（死代码）+ `foes.ts`/`timeline.ts`（活代码）的混合，必须在 Phase 0 拆分处理 |
| `tests/daoArts.test.ts` | **测试死代码** | 测的是 `daoArts.ts`，必须在 Phase 0 处理 |
| `tests/twelveStages.test.ts` | **活，有效** | 测的是当前真正在跑的十二关规则，保留不动 |

### 1.2 当前斗法模式的三个核心缺陷（用户与 AWS Quick 共同确认）
1. **没有累计增长的大数字**：当前 HUD 只显示"当前这一枪"的 base/mult/total，回合结束就清零重算，没有贯穿全局、持续暴涨的数字；也没有跨局的功德/天赋成长（系统存在但没接入）。
2. **主角没有出招演出**：敌人有专属 21:9 cut-in 立绘 + 专属招式名 + 专属配色，主角完全没有对应的演出——`main.ts` 里甚至没有绘制主角的代码（主角是画死在背景图里的静态图）。而且现有的敌方反击演出不会因为"触发次数"而升级，同一套特效每次长得一样。
3. **构图上阵盘和主角没有关系**：阵盘中心点 `(RING_CX=795, RING_CY=576)` 是独立设定的，和背景图里主角的站位、手势没有对齐，看起来像两个互不相关的图层叠在一起，而不是"法阵由主角身前升起"。

---

## 2. Phase 0 — 代码体检与架构清理（预计 1～1.5 天）

**目标**：在不改变任何玩法行为的前提下，把"活代码"和"死代码"分开，把 60KB 的 `main.ts` 拆成可维护的模块，为后面三个阶段的新功能打好地基。**本阶段结束时，游戏的外部行为必须和 Phase 0 开始前完全一致**（像素级一致，这是一次纯重构）。

### 2.1 任务清单

#### 任务 0-A：删除/归档死代码
1. 从 `src/battle/daoArts.ts` 中提取以下内容，整理进新文件 `src/battle/heroArts.ts`（Phase 2 会用到）：
   - `RHYME_META`（6 种道韵的意象名称：剑韵/云韵/雷韵/分韵/逆韵/锋韵，及其 `glyph`/`rgb`/`hex`/`flavor`）
   - `COMBO_RECIPES` 里的 `name`/`shortName`/`glyph`/`summary`/`comboTip` 字段（招式命名素材，不要迁移 `ingredients`/`procChance` 等与"抽卡自动合成"玩法绑定的字段，那套玩法本计划不使用）
2. 删除以下文件（已确认无任何活代码引用）：
   - `src/battle/scene.ts`
   - `src/battle/session.ts`
   - `src/battle/geometry.ts`
   - `src/battle/battleConfig.ts`
   - `src/battle/daoArts.ts`（数据已迁移到 `heroArts.ts`）
   - `src/battle/daoArtEngine.ts`
   - `src/battle/daoArtScene.ts`
   - `src/battle/balatroShader.ts`
   - `src/battle/orbJuice.ts`
3. 删除 `tests/daoArts.test.ts`（测的是已删除的 `daoArts.ts`）。
4. 重写 `tests/battle.test.ts`：
   - 移除对 `session.ts`/`geometry.ts`/`scene.ts` 的测试（对应的类/函数已删除）。
   - 保留并迁移对 `foes.ts`（含 `FOE_CUTIN_FILES`/`FOE_CUTIN_STYLE` 的完整性检查）和 `timeline.ts`（引擎日志→时间轴一致性，特别是"600 个随机阵盘，演出伤害总和 = 引擎产气总和"这类测试，这是保证"演出不自带规则、只读引擎日志"这条设计原则的关键测试，务必保留）的测试。
   - 如果嫌文件名混乱，可以拆成 `tests/foes.test.ts` + `tests/timeline.test.ts` 两个文件，各自聚焦一个模块，这样更清晰。
5. 搜索整个仓库确认没有任何地方（包括 `battle.html`、`vite.config.ts`、文档）还引用上述已删除文件的路径。

#### 任务 0-B：拆分 `src/battle/main.ts`
当前 `main.ts`（约 1700+ 行）按职责拆成以下文件，**每个文件只做一件事**：

```
src/battle/
  state.ts     — 纯状态与状态转换（无 DOM、无 Canvas 依赖，可独立单测）
  render.ts    — 所有 Canvas 绘制函数
  input.ts     — 指针事件、缩放、hitTest、拖拽平移
  hud.ts       — 所有 DOM 文本更新（updateHud / renderHand / toast / setHint）
  main.ts      — 瘦身后的入口：只做 DOM 引用获取、实例化上面几个模块、绑定按钮事件、启动渲染循环
```

**`state.ts` 应包含**（从现有 `main.ts` 迁移，逻辑不变）：
- 模块级状态：`stageIndex` / `qi` / `maxQi` / `maxSingleQi` / `runStatus` / `board` / `hand` / `selectedCardUid` / `inspectedSlot`
- 函数：`startNewRun()` / `jumpToStagePreview()` / `findTripleFusion()` / `runZhouTian()` / `finishTurnResolution()` / `getSlotPaths()`
- `Playback` 接口与 `playback` 变量，以及 `update(dt)` 里和状态相关的部分（回合播放时钟推进、`onBeat` 调用）
- 导出所有其他模块需要读取的状态（用 getter 函数而不是直接导出可变变量，方便以后加测试，例如 `export function getBattleState(): Readonly<{...}>`）

**`render.ts` 应包含**：
- `drawFloatingStarRings` / `drawCondensedCore` / `drawPreviewPaths` / `drawStarNode` / `drawActivePulses` / `drawCallouts` / `render()` / `artifactSvg()` / `makeBolt()`
- 所有 Canvas/Image 相关的模块级变量（`ctx` / `bgImg` / `foeImgs` / 各种粒子数组 `callouts`/`volleys`/`ripples`/`bolts`/`beams`/`motes`）
- `update(dt)` 里和纯视觉动效相关的部分（粒子衰减、相机缓动）

**`input.ts` 应包含**：
- `stageToWorld` / `hitTest` / `setZoom` / 所有 `canvas.addEventListener(...)` 和 `window.addEventListener('mousemove'/'mouseup', ...)` 的注册逻辑
- 相机状态 `camZoom`/`targetZoom`/`camPanX`/`targetPanX`/`isZoomedIn`（如果渲染层也需要读这些值，在 `state.ts` 或单独的 `camera.ts` 里存一份，`render.ts` 和 `input.ts` 都从那里读写，不要互相直接 import 对方的模块变量）

**`hud.ts` 应包含**：
- `updateHud()` / `renderHand()` / `toast()` / `setHint()` / `openRewardModal()` / `openEndModal()`

**拆分原则**：
- `state.ts` 不能 import `render.ts`/`input.ts`/`hud.ts`（避免循环依赖），它是最底层。
- `render.ts`、`hud.ts`、`input.ts` 可以 import `state.ts` 读状态，但修改状态要通过 `state.ts` 导出的函数，不要直接改导出的变量。
- 拆完之后 `main.ts` 应该缩小到 150 行以内，只剩下"把积木拼起来"的逻辑。

#### 任务 0-C：验证零回归
拆分过程中**严禁改变任何对外行为**（数值、动画时长、触发条件全部保持原样）。拆完后：
1. `npm run build` 必须通过。
2. `npm test` 必须全部通过（含重写后的 `tests/battle.test.ts`、拆分出的 `foes.test.ts`/`timeline.test.ts`、原有的 `twelveStages.test.ts`）。
3. 在浏览器里手动走一遍：开局 → 布阵 → 运转 → 未破关看反击 → 破关看奖励 → 一路推进到金丹凝聚（第4关）确认核心凝聚演出正常 → 重开。截图或描述每一步看到的内容。

### 2.2 Phase 0 验收标准
- [ ] 9 个死文件已删除，`daoArts.ts` 的命名/配色数据已迁移到 `heroArts.ts`
- [ ] `tests/daoArts.test.ts` 已删除，`tests/battle.test.ts` 已重写（或拆分），不再测试已删除模块
- [ ] `main.ts` 拆分为 `state.ts`/`render.ts`/`input.ts`/`hud.ts`/`main.ts` 五个文件，`main.ts` 本身 < 150 行
- [ ] `npm test` 全部通过，`npm run build` 通过
- [ ] 手动回归测试确认行为与拆分前完全一致

---

## 3. Phase 1 — 数值膨胀与跨局成长系统（预计 1.5～2 天）

**目标**：让玩家在单局内看到持续暴涨、不清零的大数字；恢复跨局的功德/天赋/灵宝成长，让"数字一直在涨"这件事延伸到玩家的整个游玩历程。

### 3.1 任务清单

#### 任务 1-A：单局内的"总修为"累计数字
1. 在 `state.ts` 的 `GameState`（或等价的模块状态）里新增一个**永不在回合间清零**的累计值：
   ```ts
   let totalCultivation = 0; // 本局累计总产气，只会增不会减，直到重开新的一局
   ```
2. 每次 `finishTurnResolution(totalQi)` 结算时，无论本回合是否破关，都执行 `totalCultivation += totalQi`。
3. 在 `battle.html` 的 HUD 区域新增一个醒目的数字展示位（放在当前"破关"血条上方或侧边，不要挤占现有布局，具体位置自行设计但必须在首屏可见、不需要滚动）：
   - 标签："本世总修为" 或 "周天总产气"（二选一，保持修仙措辞）
   - 数字用 `formatQi()`（`daoVisual.ts` 已有）格式化
   - 每次数字增加时，播放一个数字滚动动画（从旧值滚动到新值，用 `requestAnimationFrame` 在 200~400ms 内插值即可，不需要引入新库）
4. 当 `totalCultivation` 突破历史新纪录区间（例如跨越 1万/10万/100万/1000万这些整数量级门槛）时，触发一次额外的强调动画：数字短暂放大 1.3 倍再弹回原大小，颜色短暂变为金色再恢复，可以配合一次 `sfx.chime()`。

#### 任务 1-B：连携账本（可读的加减乘除顺序）
1. 当前 HUD 只有 `calc-base` / `calc-mult` / `total-qi` 三个孤立数字，看不出"倍率是怎么叠起来的"。新增一个"连携账本"面板（可以做成默认收起、点击展开的小抽屉，不强制常驻占屏）：
   - 每次 `onBeat()` 触发一个有数值变化的效果时（`amplify`/`crit`/`synergy`/`split`/`jump`/`reverse`/`release`），往账本列表 push 一行：`{ seq, label, delta, kind }`，例如 `"第①枪 · 聚灵 +26 基础气"`、`"第②枪 · 锋芒 ×1.75 倍率（暴击！）"`。
   - 回合结束时账本列表完整保留到下一回合开始前（这样玩家有时间看完），下一次 `runZhouTian()` 调用时清空重建。
   - 账本最下面一行汇总："本回合总产气 = 基础气 × 倍率 × 释放系数 = **+1,234**"，这个最终数字字号最大。

#### 任务 1-C：恢复功德与天赋系统（跨局持久化）
现有的 `src/karma.ts` + `src/storage.ts` + `src/data/karma_talents.json` 已经实现了完整的功德结算与天赋升级逻辑，**不要重写这套逻辑**，只需要把它接入 `src/battle/` 目录下的十二关流程：

1. 在 `state.ts` 的 `startNewRun()` 里：
   ```ts
   import { loadKarmaProfile } from '../storage';
   import { getAppliedTalentBonuses } from '../karma';
   // ...
   const profile = loadKarmaProfile();
   const bonuses = getAppliedTalentBonuses(profile.unlockedTalents);
   maxQi = 100 + bonuses.initialQi; // 叠加天赋加成
   // hand 的初始张数也要叠加 bonuses.initialHand
   ```
2. 在 `openEndModal(ascended)` （无论是飞升还是陨落，单局结束都要结算）里：
   ```ts
   import { settleRunKarma } from '../karma';
   import { loadKarmaProfile, saveKarmaProfile } from '../storage';
   // 需要先确保 state.ts 维护的运行统计字段与 src/types.ts 的 RunStats 接口一致：
   // stagesCleared, totalQiGenerated, highestSingleQi, turnsPlayed, daosFused
   const profile = loadKarmaProfile();
   const { karmaGained, updatedProfile } = settleRunKarma(gameStateForKarma, profile);
   saveKarmaProfile(updatedProfile);
   // 结算弹窗里展示 "本世获得功德 +{karmaGained}，累计功德 {updatedProfile.totalKarma}"
   ```
   注意：`calculateRunKarma`（`src/karma.ts`）需要的 `GameState.runStats` 字段，要在 `state.ts` 里补齐对应的累计统计（`stagesCleared` 每破一关 +1，`totalQiGenerated` 每回合累加，`highestSingleQi` 取历史最大单回合产气，`turnsPlayed` 每次运转 +1，`daosFused` 每次三合一成功 +1）。这些统计正好也是任务 1-A"总修为"数字的数据来源，可以合并实现。
3. 新增一个"参悟天赋"面板（复用我之前做的设计思路：消耗功德点升级，下一局开局生效），入口放在 `battle.html` 顶部工具栏（参考现有的 ⚔/🔊/📜/🔄 按钮风格加一个新图标按钮），面板内容从 `src/data/karma_talents.json` 读取（`talent_qi_foundation` 真气底蕴 / `talent_hand_capacity` 袖里乾坤 / `talent_free_fuel` 炉火纯青），每项显示当前等级、下一级所需功德、"参悟"按钮。
4. 恢复灵宝系统：
   - 在 `openRewardModal()`（突破大境界——即进入筑基/金丹/元婴/化神凝聚核心的那一刻，对应 `twelveStages.ts` 里 `condenseNotice !== null` 的那 4 关）额外弹出"灵宝认主"三选一（从 `src/data/relics.json` 里随机不重复抽 3 个），选中后 `state.relics.push(relicId)`。
   - `runZhouTian()` 调用 `simulateBoardTick(board, Math.random, { relics: state.relics })` 时，把硬编码的 `{ relics: [] }` 改成真实的 `state.relics`，让灵宝真正生效。
   - HUD 上展示已装备的灵宝图标（圆形小图标+首字，hover 显示效果说明，参考我之前 `v0.2` 版本里 `.relic-chip` 的做法）。

#### 任务 1-D：大数字的显示规则
- `formatQi()` 现有逻辑（万/亿缩写）继续使用，但请检查其上限：十二关门槛最高到 8 万（第12关），但叠加大倍率后单回合产气可能远超这个量级（尤其装备灵宝、数轮强化后）。请验证 `formatQi()` 对 10亿、1万亿级别的数字依然能正确显示（不要出现 `NaN` 或超长数字挤爆 UI），如果现有实现在万亿以上失真，扩展为"亿"后再加一级"万亿"缩写。

### 3.2 Phase 1 验收标准
- [ ] HUD 新增"总修为"累计数字，单局内持续增长不清零，跨越量级门槛有强调动画
- [ ] 新增"连携账本"，可以看到本回合每一步 +/× 的来源和顺序
- [ ] 功德结算在单局结束时正确触发并写入本地存档（`localStorage`），下一局能读到天赋加成
- [ ] 新增"参悟天赋"面板，可消耗功德升级 3 项天赋
- [ ] 突破大境界时弹出灵宝三选一，装备后真正影响 `simulateBoardTick` 的结算结果（不再是硬编码空数组）
- [ ] 新增测试：至少覆盖"功德结算公式""天赋加成生效""灵宝真正传入引擎"这三点（可以直接复用/适配 `tests/karma.test.ts`、`tests/relics.test.ts` 里已有的断言风格，针对斗法模式的新接入点补测试）
- [ ] `npm test` / `npm run build` 通过

---

## 4. Phase 2 — 主角演出与连携叠加系统（预计 2～3 天，是本计划的核心）

**目标**：主角拥有和敌人对等的出招演出；同一招式在一回合内触发次数越多，画面叠加越强、越爽。

### 4.1 任务清单

#### 任务 2-A：主角素材补齐
1. 新生成一张**主角出招 cut-in 立绘**（参考现有 `cutin_demon_elder.webp` 等敌方特写图的尺寸比例 21:9 和构图逻辑：人物在画面一侧，速度线/光效铺满背景），文件命名建议 `public/assets/battle/cutin_hero.webp`。
   - 出图提示词方向：国漫修仙男/女主角（与现有 `hero_cultivator.webp` 的服饰、发型保持一致，避免前后不连贯），正面半身，手持/周身环绕青色剑光或道韵符文，眼神坚定，背景留空供叠加特效。
   - 如果 Gemini 没有图像生成工具权限，**必须在总结里明确说明"此素材未生成，需要人工补充"**，不能用占位图悄悄过关。
2. 在 `heroArts.ts` 里定义主角招式配置（结构参考 `foes.ts` 里 `FoeCutInStyle` 的写法）：
   ```ts
   export interface HeroArtStyle {
     skill: string;       // 招式名，如 "青竹剑阵"
     rgb: string;
     accent: string;
   }
   // 按 configId（dao_sword/dao_burst/dao_chain/dao_jump/dao_reverse/dao_crit/dao_gather/dao_resonance）
   // 映射到招式名，直接复用 Phase 0 从 daoArts.ts 迁移过来的 COMBO_RECIPES / RHYME_META 命名素材
   export const HERO_ART_STYLE: Record<string, HeroArtStyle> = { ... };
   ```

#### 任务 2-B：连携计数系统（这是本阶段的核心机制）
1. 在 `state.ts` 的 `Playback` 接口里新增一个"本回合各道韵触发次数"的计数器：
   ```ts
   interface Playback {
     // ...现有字段
     triggerCounts: Map<string, number>; // key 为 configId（如 'dao_sword'），value 为本回合已触发次数
     releaseStreak: number; // 本回合已经触发了几次"释放"类道韵（万剑诀/灵爆术），用于判断连携等级
   }
   ```
2. 在 `onBeat(beat)` 处理 `release` 类型时（这是任务的关键改动点）：
   - 先 `playback.releaseStreak += 1`，再根据 `releaseStreak` 的值决定本次演出的**叠加等级**：

   | releaseStreak | 等级 | 演出表现 |
   | --- | --- | --- |
   | 1 | 普通 | 现有的 8 剑齐射 / 单发雷球，正常音效，正常震屏幅度 |
   | 2 | 强化 | 剑光数量 ×1.5（8→12 把），颜色从青色过渡到金色，震屏幅度 +50%，音效音调升高一个小三度 |
   | 3 及以上 | **终结** | 触发主角 cut-in（复用任务 2-A 的 `cutin_hero.webp`，播放方式与现有 `playFoeCounterCutIn()` 的敌方 cut-in 完全对称：从右侧或左侧滑入，显示招式名大字），全屏短暂泛白闸光，剑光数量封顶在 18～20 把（性能保护），音效加一层混响，画面短暂进入 0.4× 慢动作（可以直接复用 `update(dt)` 里已有的 `dt` 缩放机制，如果没有则新增一个 `slowmoFactor` 全局变量） |

   - 这个"等级 1/2/3"的判定和对应的粒子数量、颜色插值、震屏强度，建议写成一个纯函数方便单测：
     ```ts
     // combo.ts（新文件）
     export interface ReleaseTier {
       tier: 1 | 2 | 3;
       volleyCount: number;
       colorRgb: string;
       shakeMultiplier: number;
       triggerCutIn: boolean;
       slowmoFactor: number; // 1 = 不减速
     }
     export function resolveReleaseTier(releaseStreak: number): ReleaseTier { ... }
     ```
3. **非释放类道韵（增幅/传导）也要有叠加表现**，不只是释放类：
   - 同一张牌（同 `configId`）本回合第 N 次触发时，浮字的字号、发光强度按 `1 + 0.15 * (N-1)`（上限 1.6 倍）线性放大，颜色饱和度同步提升，让玩家能"看出"这张牌这回合已经连续生效好几次了。
   - 在牌面本身（阵眼上显示的道韵图标）触发时，加一个"连击计数小标"浮在图标右上角（例如一个小圆点里写数字"×3"），触发间隙 < 0.5 秒时才显示（避免跨回合错误累加）。

#### 任务 2-C：屏幁角落的连击计数器 UI
1. 新增一个常驻但仅在回合播放期间显示的 UI 组件（格斗游戏 Combo 计数风格）：放在屏幕右上角或左上角（避开现有 HUD 元素），显示 `releaseStreak`（本回合释放连击数）。
2. 数字本身要有"动态感"：每次 `+1` 时数字从下方弹入、短暂放大再回位，并且数字本身随 `releaseStreak` 增大而字号递增（1 次时字号 32px，3 次及以上时字号 56px）、颜色从白→黄→赤红渐变。
3. 回合结束后，如果 `releaseStreak >= 3`，额外在计数器下方显示一行小字"连携终结！"，停留 1.5 秒后随整个 HUD 淡出。

#### 任务 2-D：主角位置与招式的绑定
1. 在 `render.ts` 里新增主角的渲染逻辑（当前完全没有）：主角不再只是画死在背景图里，而是作为一个独立的 Image 图层绘制（复用 `hero_cultivator.webp`），位置、呼吸动画（参考我 v0.2 版本 `scene.ts` 里 `drawHero()` 的呼吸摆动实现思路：`Math.sin(time * 1.6) * 0.006` 级别的轻微缩放呼吸）由 `render.ts` 统一管理。
2. 每次 `releaseStreak` 触发时，主角身上要有对应反馈：手部/周身短暂发光（强度随 `tier` 提升），`tier === 3` 时主角图层本身短暂泛白高光（和敌人受击时的 `foeHit` 泛白处理保持同一套视觉语言，做到攻防双方的受击/出招反馈视觉一致）。

### 4.2 Phase 2 验收标准
- [ ] 主角 cut-in 立绘已生成或明确标注"待人工补充"
- [ ] `heroArts.ts` 完成，每张释放类/增幅类/传导类道韵都有对应的招式名与配色
- [ ] `combo.ts` 的 `resolveReleaseTier()` 纯函数完成并有单测（至少测试 tier 1/2/3 三种边界、`releaseStreak` 为 0/1/2/3/10 时的返回值）
- [ ] 同一回合内连续触发释放类道韵时，剑光数量、颜色、震屏强度、是否触发 cut-in 均按 tier 表递增，**不是每次都长一样**
- [ ] 非释放类道韵的浮字/图标也有连击递增表现（字号、发光、连击角标）
- [ ] 新增屏幕角落连击计数器 UI，数字随连击数变大变色
- [ ] 主角作为独立图层渲染，有呼吸动画，触发连击时有对应发光反馈
- [ ] `npm test` / `npm run build` 通过，并在浏览器里实际打出一次 3 连击以上的回合，描述/截图看到的叠加效果

---

## 5. Phase 3 — 构图重整：阵盘与主角对齐（预计 0.5～1 天）

**目标**：让阵盘在视觉上从"主角身前/丹田处升起"，而不是两个互不相关的图层叠在一起。

### 5.1 任务清单

#### 任务 3-A：确定主角锚点
1. 在当前背景图 `bg_martial_plaza_ots.webp` 里，确定主角在画面中的大致站位坐标（双手/丹田位置的像素坐标，截图测量或询问美术素材的原始生成参数）。
2. 在 `render.ts` 或新建的 `layout.ts` 里定义一个常量 `HERO_ANCHOR: Pt`，表示主角双手/丹田在舞台坐标系（`STAGE_W=1600, STAGE_H=900`）里的位置。

#### 任务 3-B：阵盘中心对齐
1. 将 `RING_CX`/`RING_CY` 的取值改为基于 `HERO_ANCHOR` 做相对偏移计算（而不是像现在这样独立写死的 `795, 576`），确保阵盘视觉上"扣在"主角身前方，不是悬浮在无关位置。
2. 如果对齐后发现现有阵盘半径（`BASE_R=132` / `RING_GAP=94`）在新位置下会超出画面或遮挡主角头部，相应缩小半径或整体下移阵盘重心，直到在 1600×900 画布内，三环（最大 27 位时）都能完整显示且不遮挡主角面部。

#### 任务 3-C：法阵"升起"开场动效
1. 每次点击"周天"按钮触发 `runZhouTian()` 时，在阵盘开始显示脈冲动画之前，先播放一个 0.3～0.5 秒的"法阵从主角身前升起/展开"动效：阵盘整体从 `HERO_ANCHOR` 位置以缩放 0→1、透明度 0→1 的方式展开到最终位置（可以用简单的 ease-out 插值，不需要引入动画库）。
2. 这个动效只在**运转瞬间**播放一次，不要在布阵/浏览阶段反复触发（否则会很烦人）。

### 5.2 Phase 3 验收标准
- [ ] 阵盘中心与主角身前/丹田位置形成明确的视觉关联（截图证明：阵盘底部边缘与主角双手位置基本重合或呈合理透视关系）
- [ ] 三环全部展开时不遮挡主角面部，不超出画布边界
- [ ] 运转时阵盘有"从主角身前升起"的开场动效，且只在运转瞬间触发一次
- [ ] `npm test` / `npm run build` 通过

---

## 6. Phase 4 — 整合、回归测试与文档（预计 0.5 天）

### 6.1 任务清单
1. **全量回归测试**：从头打一局，走完全部 12 关直到飞升（或故意打到走火入魔），记录：
   - 每个大境界凝聚（金丹/元婴/化神）时，核心锁定演出是否正常
   - 灵宝三选一是否在正确的时机弹出（4 次：进入金丹/元婴/化神/以及最初筑基，具体以 `twelveStages.ts` 里 `condenseNotice !== null` 的关卡为准）
   - 至少打出 2 次"3 连击以上"的回合，确认 Phase 2 的叠加演出触发正常
   - 身死道消、飞升两种结局都要走一遍，确认功德结算正确写入存档，且下一局能读到天赋加成
2. **性能检查**：在最高倍率、最多连携（12 关后期，灵宝叠加后）的场景下，确认帧率没有明显卡顿（飞剑数量已在任务 2-B 里设了封顶 18~20 把，这是性能保护，不要去掉）。
3. **更新 `UPDATE_LOG.md`**：按现有格式（日期 + 分类小标题）补充本次改动的完整记录，分 Phase 0~3 四段写清楚。
4. **更新 `docs/斗法场景视觉方案.md`**：追加一节"v0.5 数值与演出重构"，说明本次新增的总修为计数、连携等级表、功德天赋接入、阵盘-主角对齐方案，供后续维护者查阅。
5. **交付清单**（供 AWS Quick 审查用，请在 PR/分支描述里列出）：
   - 本次改动涉及的全部文件（新增/修改/删除三类分别列出）
   - `npm test` 最终输出（测试文件数、用例总数、通过率）
   - `npm run build` 的最终输出（确认两种模式都构建成功）
   - 至少 4 张截图：①总修为数字+连携账本 HUD ②3 连击触发主角 cut-in 的瞬间 ③阵盘与主角对齐后的全局构图 ④天赋面板

### 6.2 Phase 4 验收标准
- [ ] 全量回归测试完成，12 关全部可正常推进
- [ ] 帧率检查通过，无明显卡顿
- [ ] `UPDATE_LOG.md`、`docs/斗法场景视觉方案.md` 已更新
- [ ] 交付清单已整理完毕，分支已推送（未合并到 main）

---

## 7. 总验收清单（AWS Quick 审查时会逐项核对）

- [ ] 工作在 `feat/battle-juice-overhaul` 分支，未合并到 `main`
- [ ] Phase 0：死代码清理完毕，`main.ts` 拆分为 5 个模块，零行为回归
- [ ] Phase 1：总修为累计数字、连携账本、功德/天赋/灵宝系统全部接入并生效
- [ ] Phase 2：主角出招演出完整，连携叠加系统按 tier 表生效，有连击计数器 UI
- [ ] Phase 3：阵盘与主角构图对齐，有法阵升起开场动效
- [ ] Phase 4：全量回归通过，文档更新，交付清单完整
- [ ] 每个阶段的 `npm test` / `npm run build` 都有记录在案的通过证据
- [ ] 没有偏离本计划范围的额外改动（如有，已在总结里明确说明原因）

---

## 附录 A：涉及文件的"改动类型"速查表

| 路径 | Phase | 改动类型 |
| --- | --- | --- |
| `src/battle/scene.ts`, `session.ts`, `geometry.ts`, `battleConfig.ts`, `daoArts.ts`, `daoArtEngine.ts`, `daoArtScene.ts`, `balatroShader.ts`, `orbJuice.ts` | 0 | 删除 |
| `tests/daoArts.test.ts` | 0 | 删除 |
| `tests/battle.test.ts` | 0 | 重写/拆分 |
| `src/battle/heroArts.ts` | 0（创建）/ 2（使用） | 新增 |
| `src/battle/state.ts`, `render.ts`, `input.ts`, `hud.ts` | 0 | 新增（从 main.ts 拆出） |
| `src/battle/main.ts` | 0 | 大幅简化 |
| `src/battle/twelveStages.ts` | — | **不动** |
| `src/engine.ts`, `game.ts`, `config.ts`, `types.ts` | — | **不动** |
| `src/karma.ts`, `storage.ts`, `src/data/karma_talents.json`, `src/data/relics.json` | 1 | 接入斗法模式（内部逻辑不改） |
| `battle.html` | 1, 2, 3 | 新增 HUD 元素（总修为、连携账本、天赋面板、连击计数器） |
| `src/battle/battle.css` | 1, 2, 3 | 新增对应样式 |
| `src/battle/combo.ts` | 2 | 新增 |
| `public/assets/battle/cutin_hero.webp` | 2 | 新增素材 |
| `src/battle/foes.ts`, `foes.json` | — | **不动** |
| `src/battle/timeline.ts`, `daoVisual.ts`, `sfx.ts` | — | **不动**（Phase 2 可能需要在 `daoVisual.ts` 扩展 `formatQi` 的量级上限，见任务 1-D） |
| `UPDATE_LOG.md`, `docs/斗法场景视觉方案.md` | 4 | 更新 |

## 附录 B：关键数据结构参考（供 Gemini 直接复用签名）

```ts
// src/battle/combo.ts
export interface ReleaseTier {
  tier: 1 | 2 | 3;
  volleyCount: number;      // 飞剑/弹幕数量
  colorRgb: string;         // 本次演出主色
  shakeMultiplier: number;  // 震屏强度倍数
  triggerCutIn: boolean;    // 是否触发主角 cut-in
  slowmoFactor: number;     // 1 = 正常速度，<1 = 慢动作
}
export function resolveReleaseTier(releaseStreak: number): ReleaseTier;

// src/battle/heroArts.ts
export interface HeroArtStyle {
  skill: string;
  rgb: string;
  accent: string;
}
export const HERO_ART_STYLE: Record<string, HeroArtStyle>; // key = dao configId

// 账本条目（供 Phase 1 任务 1-B）
export interface LedgerEntry {
  seq: number;
  label: string;   // 如 "第②枪 · 锋芒 ×1.75（暴击）"
  delta: string;   // 如 "×1.75" 或 "+26"
  kind: 'add' | 'mult' | 'release';
}
```

## 附录 C：命名与措辞规范
- 所有新增 UI 文案使用修仙/国漫措辞，参考现有风格："周天运转""斩敌所得""护体魔光""连携终结""参悟天赋""灵宝认主"。
- 招式命名直接复用或改编 `daoArts.ts`（迁移后的 `heroArts.ts`）里已经写好的素材，如"青竹蜂云剑阵""万剑归宗·分光""极境赤雷印""九霄天劫雷海""生死轮回意境"，不要自己发明风格不统一的新名字。
- 数字标签统一用"修为""真气""功德""产气"这几个词，不要混用"分数""点数""score"等现代游戏用语。

---

*本计划由 AWS Quick 基于对 `main` 分支 `f1d58fe` 提交的实际代码分析编写。执行过程中如遇到本计划未覆盖的情况，请在对应阶段总结里明确提出，不要自行决定后不说明。*
