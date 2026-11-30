# 版本与缓存约定（poke-rent）

## 缓存版本号 `?v=N`

所有静态资源引用必须带 `?v=N`，且 `index.html` 与 JS 内部动态拼接的版本号必须一致：

- `index.html` 中 `style.css?v=15`、`js/data.js?v=15`、`js/dex-data.js?v=15`、`js/engine.js?v=15`、`js/ui.js?v=15`、`assets/items/poke-ball.png?v=15`
- `js/ui.js` 中 `CACHE_V = D.CONFIG.cacheVersion`，与上面保持同步（精灵图、道具图均由 `v()` 动态拼接，无需手写版本号）
- `js/data.js` 中 `CONFIG.cacheVersion = 15`
- `tools/live-check.mjs` 顶部 `const V` 必须与上面保持一致（线上验收靠它拼接资源 URL，落后会造成误报）
- 新增静态文件（`js/dex-data.js`）也必须带同一个 `?v=N`，并加入 `tools/live-check.mjs` 校验

**改任何静态文件必须同步递增所有 `?v=N`**，否则浏览器缓存会导致用户看到旧版本。

## 存档版本 `SAVE_VERSION`

`js/data.js` 中 `CONFIG.saveVersion`，当前为 **6**。历史：v1.1.0 新增 `contrib`；v1.3.0 新增 `postRentOffer`；v1.4.0 `itemOffer` 由单 id 改为数组；v1.5.0~v1.5.3 均为 UI/流程改动，未升级；**v1.5.4 新增 `lastContrib`（上一转按物种贡献）**，属于结构变化，故 4→5；**v1.8.0 进化改为「每只独立计数」，新增 4 个字段**，故 5→6：

- `uids`：与 `pool` 等长，第 i 张卡的独立身份（`'u1'`、`'u2'`…）
- `gridUids`：与 `lastGrid`（20 格）对齐，每格属于哪只
- `evoByUid`：`uid -> 该只累计上屏次数`，取代旧的 `evolveCount[物种]`
- `nextUid`：下一个可分配 uid 序号

`pool` / `lastGrid` 仍保持物种 id 数组，UI 与存档读写不变，兼容性最好。旧 `evolveCount` 字段**原样保留不删不改**（纯加法），只用于在迁移时让同种每只继承旧进度。迁移流程：`migrate()` 先原样继承旧档所有字段（含未知字段）；对非 v6 旧档清掉 `createGame()` 带来的默认 uid 字段，再调 `E.ensureUidState(g)` 补齐并按旧进度初始化；旧档无 `gridUids` 时调 `E.rebuildGridUids(g)` 按物种顺序对齐 `lastGrid`。新档的 4 个字段一律原样保留，绝不重建覆盖。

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
