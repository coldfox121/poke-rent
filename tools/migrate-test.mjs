/* 存档迁移测试：验证旧档/缺字段/未知字段都能被安全继承 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
globalThis.PR = {};
require('../js/data.js');
const E = require('../js/engine.js');

let failures = 0;
function check(c, m) { if (!c) { failures++; console.error('FAIL ' + m); } else console.log('PASS ' + m); }

// 直接复用 ui.js 的迁移逻辑测试（用 vm 提取函数）
import fs from 'fs';
import vm from 'vm';
const uiSrc = fs.readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');
const migrateMatch = uiSrc.match(/function migrate\(raw\) \{[\s\S]*?\n  \}/);
check(!!migrateMatch, '提取到 migrate 函数');

// 构造保存的接口
const sandbox = {
  window: { PR: globalThis.PR }, document: {}, localStorage: {},
  console, setTimeout, alert: () => {}, confirm: () => true,
  E: E, D: globalThis.PR.data
};
vm.createContext(sandbox);
// 注入测试钩子：把 migrate 暴露出来
const hook = migrateMatch[0] + '\nglobalThis.__migrate = migrate;';
vm.runInContext(hook, sandbox);
const migrate = sandbox.__migrate;

// 测试1：空档返回 null
check(migrate(null) === null, '空档返回 null');
check(migrate({}) !== null, '空对象可迁移');

// 测试2：旧档缺字段自动补齐
const old = { seed: 999, coins: 100, pool: [1, 4, 7], rentIndex: 3 };
const migrated = migrate(old);
check(migrated.coins === 100, '保留旧档金币');
check(migrated.pool.length === 3, '保留旧档卡池');
check(migrated.rentIndex === 3, '保留旧档进度');
check(migrated.tokens && migrated.tokens.pokeBall === 0, '补齐 tokens 字段');
check(Array.isArray(migrated.items) && migrated.items.length === 0, '补齐 items 字段');
check(typeof migrated.evolveCount === 'object', '补齐 evolveCount 字段');
check(migrated.contrib && Object.keys(migrated.contrib).length === 0, '旧档补齐 contrib 空对象');
check(migrated.lastContrib && Object.keys(migrated.lastContrib).length === 0, 'v4 旧档纯加法补齐 lastContrib 空对象');
check(migrated.postRentOffer === false, '旧档补齐 postRentOffer 字段');
check(migrated.phase === 'spinning', '旧档 choosing/rentReward 状态回退到 spinning');

// 测试3：未知字段原样保留
const withUnknown = { seed: 1, coins: 5, pool: [1], futureField: { a: 1 }, legacyData: 'xyz' };
const m2 = migrate(withUnknown);
check(m2.futureField && m2.futureField.a === 1, '未知对象字段原样保留');
check(m2.legacyData === 'xyz', '未知字符串字段原样保留');

// 测试3b：已有贡献榜原样保留
const withContrib = { seed: 1, coins: 3, contrib: { '4': 12, '7': 5 } };
const m4 = migrate(withContrib);
check(m4.contrib['4'] === 12 && m4.contrib['7'] === 5, '已有 contrib 原样保留');
const withLast = { seed: 1, lastContrib: { '4': 2, '7': 1 } };
const m8 = migrate(withLast);
check(m8.lastContrib['4'] === 2 && m8.lastContrib['7'] === 1, '已有 lastContrib 原样保留');

// 测试3c：v3 单物品奖励迁移为数组
const withItem = { seed: 2, itemOffer: 'coffee' };
const m5 = migrate(withItem);
check(Array.isArray(m5.itemOffer) && m5.itemOffer[0] === 'coffee', '旧档 itemOffer 字符串转数组');
const withNoItem = { seed: 2 };
check(Array.isArray(migrate(withNoItem).itemOffer), '旧档补齐 itemOffer 空数组');
const withItemArr = { seed: 2, itemOffer: ['a', 'b', 'c'] };
check(migrate(withItemArr).itemOffer.length === 3, '已有 itemOffer 数组原样保留');

// 测试3d：旧版 12 轮进度不超过 7 轮时保留，超出按通关处理（不越界）
const m6 = migrate({ seed: 3, rentIndex: 3 });
check(m6.rentIndex === 3 && m6.phase === 'spinning', '7 轮内进度原样保留');
const m7 = migrate({ seed: 3, rentIndex: 9 });
check(m7.rentIndex === 9 && m7.phase === 'win', '旧版超长进度保留数值并安全转为通关');

// 测试4：损坏数据回退
const broken = { seed: 1, pool: [], tokens: { pokeBall: undefined } };
const m3 = migrate(broken);
check(m3.pool.length === 3, '空卡池回退到起始御三家 3 只');
check(m3.tokens.pokeBall === 0, 'undefined 代币补 0');

// 测试5：v6 每只独立 uid 计数，纯加法迁移（旧档无 uid 字段）
const v5 = {
  seed: 7, coins: 50, pool: [1, 4, 4, 7], evolveCount: { '4': 3 },
  lastGrid: [1, 4, 4, 7].concat(new Array(16).fill(null)), rentIndex: 2
};
const mv6 = migrate(v5);
check(Array.isArray(mv6.uids) && mv6.uids.length === 4, '旧档补齐 uids 且与卡池等长');
check(new Set(mv6.uids).size === 4, '旧档每只分配到互不相同的 uid');
check(typeof mv6.evoByUid === 'object' && typeof mv6.nextUid === 'number', '旧档补齐 evoByUid / nextUid');
check(mv6.evolveCount['4'] === 3, '旧 evolveCount 字段原样保留（不删不改）');
// 旧 evolveCount[物种] 的进度让该物种的每只都继承，已攒次数不丢
const fireUids = mv6.uids.filter((u, i) => mv6.pool[i] === 4);
check(fireUids.length === 2 && fireUids.every(u => mv6.evoByUid[u] === 3), '旧物种进度由同种每只继承（不丢数据）');
check(mv6.evoByUid[mv6.uids[0]] === 0, '无旧进度的物种从 0 起算');
check(Array.isArray(mv6.gridUids) && mv6.gridUids.length === 20, '旧档补齐 20 格 gridUids');
check(mv6.gridUids.filter(u => u != null).length === 4, '旧 lastGrid 按物种顺序对齐到 uid');
check(mv6.coins === 50 && mv6.rentIndex === 2, '迁移不影响旧档金币与轮次');

// 测试6：新档已有 uid 字段时原样保留，不被重建覆盖
const v6 = {
  seed: 8, pool: [1, 4, 7], uids: ['u1', 'u2', 'u3'], nextUid: 4,
  evoByUid: { u1: 2, u2: 4, u3: 1 },
  gridUids: ['u2', null, 'u1'].concat(new Array(17).fill(null)),
  lastGrid: [4, null, 1].concat(new Array(17).fill(null)), evolveCount: {}
};
const mv6b = migrate(v6);
check(mv6b.uids.join(',') === 'u1,u2,u3', '新档 uids 原样保留');
check(mv6b.nextUid === 4 && mv6b.evoByUid.u2 === 4, '新档 nextUid / 各只累计次数原样保留');
check(mv6b.gridUids[0] === 'u2' && mv6b.gridUids[2] === 'u1', '新档 gridUids 原样保留（不按物种重建覆盖）');

// 测试7：未知字段在 v6 迁移后仍原样保留
const mv6c = migrate({ seed: 9, pool: [1], futureField: { deep: 1 } });
check(mv6c.futureField.deep === 1, 'v6 迁移后未知字段仍原样保留');

// 测试8：v7 纯加法迁移 —— 361 雪童子（第三世代）退役映射为 131 拉普拉斯（初代）
const v6legacy = {
  saveVersion: 6, seed: 55, coins: 77,
  pool: [1, 4, 361, 7], uids: ['u1', 'u2', 'u3', 'u4'], nextUid: 5,
  evoByUid: { u1: 1, u2: 2, u3: 3, u4: 0 },
  gridUids: [null, null, 'u3'].concat(new Array(17).fill(null)),
  lastGrid: [1, 4, 361].concat(new Array(17).fill(null)),
  offer: [361, 4],
  evolveCount: { '361': 2 },
  contrib: { '361': 40, '4': 12 },
  lastContrib: { '361': 7 },
  itemOffer: ['coffee'], rentIndex: 2,
  futureField: { keep: 1 }
};
const mv7 = migrate(v6legacy);
check(mv7.pool.join(',') === '1,4,131,7', 'v7 卡池 361 → 131，其余原样');
check(mv7.lastGrid[2] === 131 && mv7.lastGrid[0] === 1, 'v7 lastGrid 361 → 131，其它格不变');
check(mv7.offer.join(',') === '131,4', 'v7 三选一 offer 中的 361 → 131');
check(mv7.evolveCount['131'] === 2 && mv7.evolveCount['361'] === undefined, 'v7 旧进化计数迁移到新 id');
check(mv7.contrib['131'] === 40 && mv7.contrib['4'] === 12, 'v7 贡献榜迁移且不覆盖其它物种');
check(mv7.lastContrib['131'] === 7, 'v7 上一转贡献迁移');
check(mv7.coins === 77 && mv7.rentIndex === 2, 'v7 迁移不动金币与轮次');
check(mv7.uids.join(',') === 'u1,u2,u3,u4' && mv7.evoByUid.u3 === 3, 'v7 不动 uid 与各自累计次数');
check(mv7.itemOffer[0] === 'coffee' && mv7.futureField.keep === 1, 'v7 道具奖励与未知字段原样保留');
// 新旧 key 同时存在时金额相加，绝不覆盖
const mv7b = migrate({ seed: 1, pool: [1], contrib: { '361': 30, '131': 5 } });
check(mv7b.contrib['131'] === 35, 'v7 新旧 id 贡献同时存在时相加（不丢钱）');
// 新档（v7）不含 361 时完全原样
const mv7c = migrate({ saveVersion: 7, seed: 2, pool: [131, 4], uids: ['u1', 'u2'], nextUid: 3,
  evoByUid: { u1: 1, u2: 0 }, contrib: { '131': 9 } });
check(mv7c.pool.join(',') === '131,4' && mv7c.contrib['131'] === 9, 'v7 新档原样保留，不重复映射');

console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
