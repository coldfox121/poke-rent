# 版本与缓存约定（poke-rent）

## 缓存版本号 `?v=N`

所有静态资源引用必须带 `?v=N`，且 `index.html` 与 JS 内部动态拼接的版本号必须一致：

- `index.html` 中 `style.css?v=19`、`js/data.js?v=19`、`js/dex-data.js?v=19`、`js/engine.js?v=19`、`js/ui.js?v=19`、`assets/items/poke-ball.png?v=19`
- `ability-design.html` 中 `js/data.js?v=19`（在线能力设计页从数据层动态生成 50 只清单，也要跟同一版本号）
- `js/ui.js` 中 `CACHE_V = D.CONFIG.cacheVersion`，与上面保持同步（精灵图、道具图均由 `v()` 动态拼接，无需手写版本号）
- `js/data.js` 中 `CONFIG.cacheVersion = 19`
- `tools/live-check.mjs` 顶部 `const V` 必须与上面保持一致（线上验收靠它拼接资源 URL，落后会造成误报）
- 新增静态文件（`js/dex-data.js`）也必须带同一个 `?v=N`，并加入 `tools/live-check.mjs` 校验

**改任何静态文件必须同步递增所有 `?v=N`**，否则浏览器缓存会导致用户看到旧版本。

**v1.9.1（`?v=17`）**：稀有度静态化，改动了 `js/data.js`、`index.html`、`ability-design.html`、`tools/live-check.mjs` 与三份文档，故 16→17；`SAVE_VERSION` 保持 7（rarity 不写入存档，零迁移）。

**v1.9.2（`?v=18`）**：调试窗口新增拖动移动 / 交换 / 拖回宝可梦池删除单格与结算算式明细，改动了 `js/engine.js`、`js/ui.js`、`style.css`、`index.html`、`tools/live-check.mjs` 与测试文档，故 17→18；`SAVE_VERSION` 保持 7（纯 UI 改动 + 只读分解字段，零迁移）。

**v1.10.0（`?v=19`）**：特殊能力按 12 属性方向系统性重做（一个属性一个独占机制，跨属性零重复），引擎新增 `selfCounterFlat` / `preyFlat` / `crowdFlat` / `nearbyDiversityFlat` 四个效果，岩石改用 `auraFlat`，改动了 `js/data.js`、`js/engine.js`、`index.html`、`ability-design.html`、`tools/live-check.mjs`、`tools/simulate.mjs`、`tools/e2e.mjs` 与三份文档，故 18→19；`SAVE_VERSION` 保持 7（能力定义与 rarity 都不入存档，纯数据替换，零迁移）。

## 存档版本 `SAVE_VERSION`

`js/data.js` 中 `CONFIG.saveVersion`，当前为 **7**。历史：v1.1.0 新增 `contrib`；v1.3.0 新增 `postRentOffer`；v1.4.0 `itemOffer` 由单 id 改为数组；v1.5.0~v1.5.3 均为 UI/流程改动，未升级；**v1.5.4 新增 `lastContrib`（上一转按物种贡献）**，故 4→5；**v1.8.0 进化改为「每只独立计数」，新增 4 个字段**，故 5→6；**v1.9.0 宝可梦扩到 50 只全部出自初代 151，361 雪童子（第三世代）退役**，故 6→7（见下节）；**v1.9.1 稀有度改为写死常量，`rarity` 不入库、存档结构不变，保持 7 不升级**：

- `uids`：与 `pool` 等长，第 i 张卡的独立身份（`'u1'`、`'u2'`…）
- `gridUids`：与 `lastGrid`（20 格）对齐，每格属于哪只
- `evoByUid`：`uid -> 该只累计上屏次数`，取代旧的 `evolveCount[物种]`
- `nextUid`：下一个可分配 uid 序号

`pool` / `lastGrid` 仍保持物种 id 数组，UI 与存档读写不变，兼容性最好。旧 `evolveCount` 字段**原样保留不删不改**（纯加法），只用于在迁移时让同种每只继承旧进度。迁移流程：`migrate()` 先原样继承旧档所有字段（含未知字段）；对非 v6 旧档清掉 `createGame()` 带来的默认 uid 字段，再调 `E.ensureUidState(g)` 补齐并按旧进度初始化；旧档无 `gridUids` 时调 `E.rebuildGridUids(g)` 按物种顺序对齐 `lastGrid`。新档的 4 个字段一律原样保留，绝不重建覆盖。

**v1.9.0 的 6→7 迁移（纯加法，不删任何字段）**：宝可梦表扩到 50 只、全部出自初代 151 后，原来的 `361`（雪童子，第三世代）从 `POKEMON` 中移除，替换为 `131`（拉普拉斯，同为冰属性、同为 `typeCountFlat` 环境能力，数值完全一致）。旧存档若卡池里存着 `361`，加载后会因 `POKEMON[361]` 不存在而渲染异常，因此必须升版本并写映射迁移，不能只当「纯数据增加」处理：

- `migrate()` 在继承旧档全部字段后，把 `pool` / `lastGrid` / `offer` 三个数组里的 `361` 逐项替换为 `131`
- `contrib` / `lastContrib` / `evolveCount` 按 key 映射 `'361' → '131'`；若新旧 key 同时存在则**金额相加**，绝不覆盖丢钱
- `loadDex()` 同样把跨局图鉴记录里的 `361` 映射为 `131`（去重），已点亮的条目不丢
- `uids` / `gridUids` / `evoByUid` 是 uid 而非物种 id，完全不动；每只卡已攒的进化次数原样保留
- 新档（本来就没有 `361`）经过同一段代码是幂等空操作，不受影响

图鉴进度单独存在 `poke-rent-dex` 这个 localStorage key（跨局保留），不属于单局存档结构，重开不清零。新手引导完成标记单独存在 `poke-rent-tutorial`（跨局只显示一次，可从规则页重看），同样不属于单局存档。播放速度偏好存在 `poke-rent-speed`（1/2/3/0，跨局保留），也属于 UI 偏好，不进单局存档、不影响 `SAVE_VERSION`。

升级规则：

- 只有**存档结构真的改变**才 +1（新增/删除字段、字段类型变化）
- 纯 UI/CSS 修复不升级
- 升级时必须写**纯加法迁移**：`js/ui.js` 的 `migrate()` 先原样继承旧档所有字段（含未知字段），再补齐缺失字段
- 禁止 DROP、清空、不兼容字段改名
- 每次升级必须跑 `node tools/migrate-test.mjs` 验证旧档可迁移

## 发版流程

1. `git pull --ff-only origin main` 记基线提交
2. 改动完成后跑全部本地测试：`node tools/simulate.mjs`、`node tools/migrate-test.mjs`、`node tools/e2e.mjs`（需 puppeteer-core，缺失时用 `PUPPETEER_PATH` 指向其入口文件）
3. 测试全绿后 commit + push
4. 等 Cloudflare Pages 部署完成
5. 跑 `node tools/live-check.mjs https://poke-rent.pages.dev` 做线上资源与版本验收，并在线上打开页面真实点一遍
6. 如需 git 仓库：`gh repo create coldfox121/poke-rent --public --source=. --remote=origin --push`
