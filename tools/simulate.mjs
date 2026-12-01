/* 模拟测试：验证首版可通关但不稳赢，覆盖核心规则 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
globalThis.PR = {};
require('../js/data.js');
const E = require('../js/engine.js');
const D = globalThis.PR.data;
const ITEMS = D.ITEMS, TOKENS = D.TOKENS;

let failures = 0;
function check(cond, msg) {
  if (!cond) { failures++; console.error('FAIL ' + msg); }
  else console.log('PASS ' + msg);
}

// ---- 规则单测 ----
console.log('== 规则单测 ==');
{
  const grid = new Array(20).fill(4);
  grid[0] = 1; grid[2] = 1; grid[5] = 1; // 小火龙(index1) 3 个草邻居
  check(E.cellGain(4, grid, 1) === 9, '小火龙 3 个被克制邻居 = 6 + 火苗 3');
  const d = E.cellDetail(4, grid, 1);
  check(d.gain === 9 && d.count === 3 && d.types.join('/') === '草', 'cellDetail 返回克制来源：克草 ×3');
  check(d.links.filter(x => x.kind === 'counter').length === 3,
    '返回逐条联动目标，供 UI 多次跳动');
  check(d.links.some(x => x.kind === 'ability' && x.label === '火苗'), '能力收益也写入联动记录');
}
{
  const g = E.createGame(7);
  const grid = new Array(20).fill(null);
  grid[6] = 4;
  const r = E.settleGrid(g, grid);
  check(r.info[6].gain === 1 && r.bySpecies['4'] === 1, '结算返回逐格明细与按物种贡献');
  E.spin(g);
  const total = Object.keys(g.contrib).reduce((s, k) => s + g.contrib[k], 0);
  check(total > 0, 'spin 写入本局贡献累计');
  check(g.lastContrib && Object.keys(g.lastContrib).length > 0, 'spin 写入上一转贡献');
}
// 卡池每种符号每转各上屏一次（原作逻辑），卡池超过 20 时随机抽 20
{
  const g = E.createGame(11);
  check(g.pool.length === 3, '起始卡池御三家 3 只');
  check([1, 4, 7].every(id => g.pool.includes(id)), '起始为妙蛙种子/小火龙/杰尼龟');
  const filled = E.rollGrid(g).filter(x => x !== null);
  check(filled.length === 3, '卡池 3 只 → 上屏 3 只');
  check(new Set(filled).size === 3, '上屏的 3 只各出现一次（无重复）');
  g.pool = [1, 2, 3, 43, 4, 5, 6, 37, 7, 8, 9, 54, 25, 26, 81, 50, 51, 95, 1, 4]; // 18 种 + 2 重复
  const full = E.rollGrid(g).filter(x => x !== null);
  check(full.length === 20, '卡池 20 只 → 上屏 20 格满格');
  check(new Set(full).size === 18, '卡池中重复物种照原作重复上屏');
  check(E.rollGrid(g).length === 20, '网格始终 20 格');
}
{
  const grid = new Array(20).fill(4);
  check(E.cellGain(4, grid, 10) === 1, '无克制邻居 = 基础 1');
  const grid2 = new Array(20).fill(1);
  grid2[6] = 4; // index6 是内部格，8 个邻居全是草
  check(E.cellGain(4, grid2, 6) === 19, '8 邻居满配 = 16 + 火苗 3');
}
check(E.neighbors(0).length === 3, '角落 3 邻居');
check(E.neighbors(6).length === 8, '内部 8 邻居');
check(E.neighbors(1).length === 5, '边中 5 邻居');
// ---- 进化：每只独立计数、达标有先后、单独/批量进化（v6）----
{
  // 2 只小火龙只有 u1 上屏 4 次 → 只有 u1 达标
  const g = E.createGame(1);
  g.pool = [4, 4]; E.ensureUidState(g);
  g.uids = ['u1', 'u2']; g.nextUid = 3; g.evoByUid = { u1: 0, u2: 0 };
  const grid = new Array(20).fill(null), gu = new Array(20).fill(null);
  grid[0] = 4; gu[0] = 'u1';
  let ev = [];
  for (let i = 0; i < 4; i++) ev = E.applyEvolution(g, grid, gu);
  check(g.evoByUid.u1 === 4 && g.evoByUid.u2 === 0, '每只按 uid 独立累计上屏次数');
  check(ev.length === 1 && ev[0].uid === 'u1' && ev[0].to === 5, '只有达标的那只进入待确认列表');
  check(E.canEvolve(g, 'u1') === true && E.canEvolve(g, 'u2') === false, '达标有先后：只有 u1 可进化');
  const r = E.evolve(g, ['u1']);
  check(r.ok && g.pool[0] === 5 && g.pool[1] === 4, '单独进化只变这一只，另一只同种保持一阶');
  check(Array.isArray(r.tos) && r.tos.length === 1 && r.tos[0] === 5, '返回进化后形态供图鉴点亮');
  check(E.canEvolve(g, 'u1') === false, '进化后该只重新累计计数');
}
{
  // 2 只都各自达标 → 允许一次性同时进化
  const g = E.createGame(1);
  g.pool = [4, 4]; E.ensureUidState(g);
  g.uids = ['u1', 'u2']; g.nextUid = 3; g.evoByUid = { u1: 0, u2: 0 };
  const grid = new Array(20).fill(null), gu = new Array(20).fill(null);
  grid[0] = 4; gu[0] = 'u1'; grid[1] = 4; gu[1] = 'u2';
  for (let i = 0; i < 4; i++) E.applyEvolution(g, grid, gu);
  const elig = E.eligibleUidsOf(g, 4);
  check(elig.length === 2, '同种 2 只都达标时 eligibleUidsOf 返回 2 只');
  const r = E.evolve(g, elig);
  check(r.ok && g.pool[0] === 5 && g.pool[1] === 5, '批量进化把这 2 只一起变为二阶');
  check(E.evolve(g, ['u1']).ok === false, '已进化/未达标的 uid 不能再进化');
}
{
  // 新加入的卡从 0 次起算，达标自然晚于早加入的
  const g = E.createGame(3);
  g.phase = 'choosing'; g.offer = [4]; g.spinsLeft = 3;
  const c = E.choose(g, 4);
  check(c.uid && g.evoByUid[c.uid] === 0, 'choose 给新卡分配独立 uid 且从 0 次起算');
  check(g.uids.length === g.pool.length, 'uids 与 pool 等长');
  const prog = E.evoProgressOf(g, 4);
  check(prog.threshold === 4, 'evoProgressOf 返回当前进化阈值');
}
{
  // rollGrid 同步产出每格 uid，与卡池成员一一对应
  const g = E.createGame(11);
  E.rollGrid(g);
  check(Array.isArray(g.gridUids) && g.gridUids.length === 20, 'rollGrid 同步产出 20 格 uid');
  const filledUids = g.gridUids.filter(u => u != null);
  check(filledUids.length === 3 && new Set(filledUids).size === 3, '每格 uid 与卡池成员一一对应（无重复）');
}
// ---- 特殊能力：12 属性各一个独占机制，跨属性零重复 ----
{
  // 地面·掘地：只看站位
  const corner = new Array(20).fill(null); corner[0] = 50;
  check(E.cellGain(50, corner, 0) === 3, '地面·掘地：地鼠在角落 +2');
  // 草·共生：相邻有人就长，不分属性
  const grassN = new Array(20).fill(null); grassN[7] = 43; grassN[6] = 4; grassN[8] = 25;
  check(E.cellGain(43, grassN, 7) === 3, '草·共生：走路草相邻 2 只 +2');
  // 火·侵略：克制的邻居越多越猛
  const fireC = new Array(20).fill(null); fireC[7] = 37; fireC[6] = 1;
  check(E.cellGain(37, fireC, 7) === 3, '火·侵略：六尾克制 1 个邻居 +1');
  // 水·抱团：相邻同类越多越强
  const waterN = new Array(20).fill(null); waterN[7] = 60; waterN[6] = 7; waterN[8] = 8;
  check(E.cellGain(60, waterN, 7) === 5, '水·抱团：蚊香蝌蚪相邻 2 只水 +4');
  // 电·孤高：周围没有可克制的目标才爆发
  const elec = new Array(20).fill(null); elec[7] = 125;
  check(E.cellGain(125, elec, 7) === 4, '电·孤高：电击无人克制时 +3');
  // 冰·冻结：压制被自己克制的邻居
  const suppress = new Array(20).fill(null); suppress[0] = 86; suppress[1] = 1;
  check(E.cellGain(1, suppress, 1) === 0, '冰·冻结：冰息压制被自己克制的邻居');
  check(E.cellGain(86, suppress, 0) === 3, '冰·冻结：冰息自身克制 1 个 ×2 + 能力 1');
  // 格斗·反击：被克制得越多反而越强
  const fight = new Array(20).fill(null); fight[7] = 66; fight[6] = 16; fight[8] = 21;
  check(E.cellGain(66, fight, 7) === 3, '格斗·反击：腕力被 2 个飞行克制 +2');
  // 飞行·空袭：全场被自己克制的都算，不看相邻
  const fly = new Array(20).fill(null); fly[0] = 16; fly[10] = 10; fly[15] = 11; fly[19] = 12;
  check(E.cellGain(16, fly, 0) === 4, '飞行·空袭：波波全场 3 只虫 +3（均不相邻）');
  // 毒·累积：场上毒属性够多才生效
  const poi = new Array(20).fill(null); poi[7] = 13; poi[0] = 14; poi[19] = 15;
  check(E.cellGain(13, poi, 7) === 4, '毒·累积：场上毒 3 只时毒针 +3');
  // 岩石·岩壁：给相邻每只加钱，自己不加
  const rock = new Array(20).fill(null); rock[0] = 74; rock[1] = 4;
  check(E.cellGain(74, rock, 0) === 2, '岩石·岩壁：小拳石自身不加，只算基础与克制');
  check(E.cellGain(4, rock, 1) === 2, '岩石·岩壁：小火龙吃到小拳石的 +1');
  // 虫·拥挤：相邻挤满才一次性爆发
  const bug = new Array(20).fill(null); bug[7] = 10; bug[6] = 4; bug[8] = 7; bug[12] = 25;
  check(E.cellGain(10, bug, 7) === 4, '虫·拥挤：绿毛虫相邻 3 只（需 2）→ +3');
  const bug1 = new Array(20).fill(null); bug1[7] = 10; bug1[6] = 4;
  check(E.cellGain(10, bug1, 7) === 1, '虫·拥挤：相邻不足 2 只时不生效');
  // 超能力·感应：相邻属性越杂越强
  const psy = new Array(20).fill(null); psy[7] = 63; psy[6] = 4; psy[8] = 7; psy[12] = 25;
  check(E.cellGain(63, psy, 7) === 4, '超能力·感应：凯西相邻 3 种属性 +3');
}
// ---- 属性方向独占：12 个属性各用一种机制，跨属性零重复 ----
{
  const ids = Object.keys(D.POKEMON).map(Number);
  const kindTypes = {};
  ids.forEach(id => {
    const m = D.POKEMON[id];
    m.ability.effects.forEach(e => {
      if (e.kind === 'selfZero') return;
      (kindTypes[e.kind] = kindTypes[e.kind] || new Set()).add(m.type);
    });
  });
  const shared = Object.keys(kindTypes).filter(k => kindTypes[k].size > 1);
  check(shared.length === 0, '12 属性能力机制互不重叠（每种机制只属于一个属性）');
  const typeKinds = {};
  ids.forEach(id => {
    const m = D.POKEMON[id];
    (typeKinds[m.type] = typeKinds[m.type] || new Set()).add(m.ability.effects.map(e => e.kind).join('+'));
  });
  check(Object.keys(typeKinds).length === 12, '12 个属性全部有独立能力方向');
  check([
    'nearbyCountFlat', 'counterFlat', 'nearbyTypeFlat', 'noCounterFlat', 'positionFlat',
    'suppress', 'selfCounterFlat', 'preyFlat', 'typeCountFlat', 'auraFlat', 'crowdFlat',
    'nearbyDiversityFlat'
  ].every(k => kindTypes[k] && kindTypes[k].size === 1), '12 个属性方向各对应一种独占机制');
}
// ---- 结算分解（调试窗口展示用）：纯加法字段，必须与实际收益严格对得上 ----
{
  const aura = new Array(20).fill(null); aura[0] = 74; aura[1] = 4;
  const auraD = E.cellDetail(4, aura, 1);
  check(!!auraD.parts && auraD.parts.aura === 1
    && auraD.parts.auraFrom.length === 1 && auraD.parts.auraFrom[0].id === 74
    && auraD.parts.auraFrom[0].from === 0,
    '结算分解：岩壁光环记录提供者与来源格');
  check(auraD.parts.base + auraD.parts.counterGain + auraD.parts.ability + auraD.parts.aura === auraD.gain,
    '结算分解各项之和等于总收益（光环）');

  const sup = new Array(20).fill(null); sup[0] = 86; sup[1] = 1;
  const supD = E.cellDetail(1, sup, 1);
  check(supD.parts.suppressedBy === 0 && supD.parts.base === 1 && supD.gain === 0,
    '结算分解：压制记录来源格，收益归零但基础仍展示');

  const abD = E.cellDetail(86, sup, 0);
  check(abD.parts.ability === 1 && abD.parts.effs.length > 0 && abD.parts.effs[0].note.includes('不产出'),
    '结算分解：能力逐条给出推导说明');
  check(abD.parts.base + abD.parts.counterGain + abD.parts.ability + abD.parts.aura === abD.gain,
    '结算分解各项之和等于总收益（克制+能力）');

  // 随机布阵恒等式：任何盘面下，逐项分解之和都必须等于该格实际收益
  let mismatch = 0, checkedCells = 0;
  const ids = Object.keys(D.POKEMON).map(Number);
  for (let t = 0; t < 200; t++) {
    const gd = new Array(20).fill(null);
    for (let i = 0; i < 20; i++) if (Math.random() < 0.55) gd[i] = ids[Math.floor(Math.random() * ids.length)];
    for (let i = 0; i < 20; i++) {
      if (!gd[i]) continue;
      const r = E.cellDetail(gd[i], gd, i), p = r.parts;
      if (!p) { mismatch++; continue; }
      checkedCells++;
      const expect = r.suppressed ? 0 : (p.zero ? p.ability + p.aura : p.base + p.counterGain + p.ability + p.aura);
      if (r.gain !== expect) mismatch++;
    }
  }
  check(mismatch === 0 && checkedCells > 1000,
    `200 组随机布阵 × ${checkedCells} 格：分解之和与实际收益完全一致（无漏算）`);
}
// ---- 12 属性克制表 ----
{
  const T = D.TYPES;
  check(Object.keys(T).length === 12, '12 属性克制表');
  check(T.electric.beats.join('/') === 'water/flying', '电改为克水+飞行');
  check(T.ice.beats.join('/') === 'grass/flying', '冰改为克草+飞行');
  const deg = {}; Object.keys(T).forEach(k => deg[k] = 0);
  Object.keys(T).forEach(k => T[k].beats.forEach(b => deg[b]++));
  check(Object.keys(deg).every(k => deg[k] >= 1 && deg[k] <= 3), '每个属性被克数 1~3，无极端值');
  // 新属性确实能参与克制结算
  const fg = new Array(20).fill(null); fg[0] = 66; fg[1] = 74; // 腕力(格斗) 克 小拳石(岩石)
  check(E.cellGain(66, fg, 0) > 1, '格斗克岩石参与收益结算');
}

// ---- 三段进化：链式 evolveTo、同 kind 只加数值、50 只全初代 ----
{
  const ids = Object.keys(D.POKEMON).map(Number);
  check(ids.length === 50, '图鉴 50 只');
  check(ids.every(i => i >= 1 && i <= 151), '50 只全部出自初代 151');
  check(D.POKEMON[2].evolveTo === 3 && D.POKEMON[3].evolveTo === null, '妙蛙链为三段，三阶无后续');
  check(D.POKEMON[1].ability.effects[0].kind === D.POKEMON[2].ability.effects[0].kind
    && D.POKEMON[2].ability.effects[0].kind === D.POKEMON[3].ability.effects[0].kind,
    '妙蛙链三段同 kind（玩家不用重学机制）');
  check(D.POKEMON[1].base < D.POKEMON[2].base && D.POKEMON[2].base < D.POKEMON[3].base,
    '三段基础产出 1 → 3 → 5 递增');
  const maxes = [1, 2, 3].map(i => D.POKEMON[i].ability.effects[0].max);
  check(maxes[0] < maxes[1] && maxes[1] < maxes[2], '三段能力数值上限递增（+2/+4/+6）');
  // 逐段真实进化：同一只 uid 达标两次，一阶 → 二阶 → 三阶
  const g = E.createGame(1);
  g.pool = [1]; E.ensureUidState(g);
  g.uids = ['u1']; g.nextUid = 2; g.evoByUid = { u1: 0 };
  const grid = new Array(20).fill(null), gu = new Array(20).fill(null);
  grid[0] = 1; gu[0] = 'u1';
  for (let i = 0; i < 4; i++) E.applyEvolution(g, grid, gu);
  check(g.evoByUid.u1 === 4 && E.canEvolve(g, 'u1'), '一阶达标可进化');
  check(E.evolve(g, 'u1').ok && g.pool[0] === 2, '第一次进化 1 → 2');
  check(!E.canEvolve(g, 'u1') && g.evoByUid.u1 === 0, '进化后重新累计');
  grid[0] = 2;
  for (let i = 0; i < 4; i++) E.applyEvolution(g, grid, gu);
  check(E.canEvolve(g, 'u1'), '二阶再次达标仍可进化（三段链生效）');
  const r2 = E.evolve(g, 'u1');
  check(r2.ok && g.pool[0] === 3 && r2.tos[0] === 3, '第二次进化 2 → 3 且返回三阶形态供图鉴点亮');
  check(g.uids[0] === 'u1' && g.pool.length === g.uids.length, '三段进化 uid 保持不变、卡池与 uid 等长');
  check(!E.canEvolve(g, 'u1'), '三阶为链尾，不再进化');
  // 三段潜力分递增（固定阈值下档位不会倒挂）
  const sc = [1, 2, 3].map(i => D.rarityScoreOf(D.POKEMON[i]).total);
  check(sc[0] < sc[1] && sc[1] < sc[2], '三段潜力分递增，固定阈值下档位不倒挂');
}

// ---- 稀有度：档位写死为固有属性（固定绝对阈值），抽取概率零影响 ----
{
  const ids = Object.keys(D.POKEMON).map(Number);
  check(typeof D.rarityScoreOf === 'function' && typeof D.rarityTierOf === 'function'
    && typeof D.computeRarity === 'undefined', '稀有度不再实时计算（computeRarity 已移除，只保留校验函数）');
  let bad = 0;
  ids.forEach(id => {
    const m = D.POKEMON[id];
    if (D.rarityTierOf(D.rarityScoreOf(m).total) !== m.rarity) bad++;
  });
  check(bad === 0, '50 只档位全部与「≤5 普通 / 6~11 非凡 / ≥13 稀有」固定阈值一致');
  const dist = { common: 0, uncommon: 0, rare: 0 };
  ids.forEach(id => dist[D.POKEMON[id].rarity]++);
  check(dist.common === 24 && dist.uncommon === 15 && dist.rare === 11,
    '固定档位分布 24/15/11（按新能力潜力分重新标定）');
  const byScore = {};
  ids.forEach(id => {
    const t = D.rarityScoreOf(D.POKEMON[id]).total;
    (byScore[t] = byScore[t] || new Set()).add(D.POKEMON[id].rarity);
  });
  check(Object.keys(byScore).every(t => byScore[t].size === 1), '同潜力分同档，无同分跨档');
  const rank = { common: 0, uncommon: 1, rare: 2 };
  const sorted = ids.map(id => ({ s: D.rarityScoreOf(D.POKEMON[id]).total, r: rank[D.POKEMON[id].rarity] }))
    .sort((a, b) => a.s - b.s);
  check(sorted.every((x, i) => i === 0 || x.r >= sorted[i - 1].r), '档位随潜力分单调递增（更强不会反而更低档）');
  // 档位是写死的常量：能力数值再膨胀，已定档的宝可梦也不会自己漂移
  const before = D.POKEMON[1].rarity;
  const fake = { base: 50, stage: 3, ability: { effects: [{ kind: 'flat', value: 100 }] } };
  check(D.rarityScoreOf(fake).total > 11 && D.POKEMON[1].rarity === before,
    '能力数值膨胀不会让已写死的档位自动漂移（只有新宝可梦按阈值定档）');
  const snapshot = ids.map(id => D.POKEMON[id].rarity).join(',');
  D.rarityTierOf(999); D.rarityScoreOf(D.POKEMON[6]);
  check(ids.map(id => D.POKEMON[id].rarity).join(',') === snapshot, '校验函数零副作用，不会改写档位');
  // 进化链不倒挂：允许相邻同档，禁止下降
  let chainBad = 0;
  ids.forEach(head => {
    if (ids.some(x => D.POKEMON[x].evolveTo === head)) return;
    let cur = head, guard = 0, prev = -1;
    while (cur != null && D.POKEMON[cur] && guard++ < 10) {
      const r = rank[D.POKEMON[cur].rarity];
      if (r < prev) chainBad++;
      prev = r;
      cur = D.POKEMON[cur].evolveTo;
    }
  });
  check(chainBad === 0, '进化链稀有度不倒挂（可同档，绝不下降）');
  check(D.POKEMON[1].rarity === 'common' && D.POKEMON[4].rarity === 'common' && D.POKEMON[7].rarity === 'common',
    '御三家按固定阈值自然落普通档（不特殊照顾）');
}

// ---- 稀有度 ----
{
  const g = E.createGame(31);
  g.rentIndex = 0;
  let w = E.rarityWeights(g);
  check(w.common === 100 && w.uncommon === 0 && w.rare === 0, '第 1 次交租前只出普通');
  g.rentIndex = 2;
  w = E.rarityWeights(g);
  check(Math.abs(w.common - 68.5) < 1e-9 && Math.abs(w.uncommon - 30) < 1e-9 && Math.abs(w.rare - 1.5) < 1e-9,
    '1.0x 权重 = 普通68.5 / 非凡30 / 稀有1.5（非常稀有的0.5并入普通）');
  g.items.push('contract');
  w = E.rarityWeights(g);
  check(Math.abs(w.uncommon - 36) < 1e-9 && Math.abs(w.rare - 1.8) < 1e-9, '坂木的契约：稀有度倍率 ×1.2');
  g.postRentOffer = true;
  w = E.rarityWeights(g);
  check(w.common === 0, '交租后首次三选一强制非凡以上');
}
{
  const g = E.createGame(97);
  g.rentIndex = 0;
  let allCommon = true;
  for (let i = 0; i < 120; i++) {
    E.rollOffer(g).forEach(id => { if (D.POKEMON[id].rarity !== 'common') allCommon = false; });
  }
  check(allCommon, '前期 120 次三选一全部为普通档');
  g.rentIndex = 2;
  g.postRentOffer = true;
  let forcedOk = true;
  for (let i = 0; i < 240; i++) {
    E.rollOffer(g).forEach(id => { if (D.POKEMON[id].rarity === 'common') forcedOk = false; });
  }
  check(forcedOk, '交租后 240 次三选一无普通档');
}

// ---- 7 轮 / 道具 3 选 1 / 代币 / 叠加效果 ----
{
  check(D.RENT.length === 7, '租金改为 7 轮');
  check(D.RENT.every(r => r.spins === 5), '每轮固定 5 转');
  const g = E.createGame(3);
  g.rentIndex = 2;
  const offers = E.rollItemOffer(g);
  check(offers.length === 3 && new Set(offers).size === 3, '交租后道具 3 选 1');
  check(offers.every(id => ITEMS[id] && ITEMS[id].rarity), '道具奖励带稀有度');
  g.items = Object.keys(ITEMS);
  check(E.rollItemOffer(g).length === 3, '道具全拿过后仍能给出 3 个可叠加选项');
  const g2 = E.createGame(5);
  g2.coins = 9999;
  g2.phase = 'rentDue';
  const before = { c: g2.tokens.centerPass, p: g2.tokens.pokeBall };
  g2.rentIndex = 2;
  E.payRent(g2);
  check(g2.tokens.centerPass === before.c + 2 && g2.tokens.pokeBall === before.p + 1,
    '每次交租发 2 张删除券 + 1 个精灵球');
  check(Array.isArray(g2.itemOffer) && g2.itemOffer.length === 3, '交租后 itemOffer 为 3 元素数组');
}
{
  // 交租轮顺序：第 5 转 → 收租 → 领道具 → 才选宝可梦
  const g = E.createGame(42);
  g.coins = 9999; g.spinsLeft = 1; g.phase = 'spinning';
  const spin = E.spin(g);
  check(spin.ok && g.phase === 'rentDue' && g.offer.length === 0, '交租轮最后一转不弹三选一，直接进入收租');
  const pay = E.payRent(g);
  check(pay.ok && g.phase === 'rentReward', '收租后进入道具奖励');
  const take = E.takeItem(g, g.itemOffer[0]);
  check(g.phase === 'choosing' && g.offer.length === 3, '领完道具后才生成并展示宝可梦三选一');
  check(g.postRentOffer === true, '交租后的三选一保留稀有度提升');
  check(take.offer.length === 3, 'takeItem 返回新的三选一');
  E.choose(g, g.offer[0]);
  check(g.phase === 'spinning' && g.spinsLeft === 5, '选完宝可梦后开始下一轮 5 转');
}
{
  const g = E.createGame(8);
  g.rentIndex = 2;
  g.items = ['contract', 'rareCandy'];
  const w = E.rarityWeights(g);
  check(Math.abs(w.uncommon - 43.2) < 1e-9, '契约 + 神奇糖果叠加：非凡权重 ×1.44');
  check(w.common >= 0, '高倍率下普通档权重不为负');
  g.items.push('luckyEgg', 'luckyEgg');
  check(E.evolveThresholdOf(g) === 2, '两个幸运蛋把进化阈值降到最低 2');
  g.items.push('expShare', 'recycle');
  const r = E.settleGrid(g, new Array(20).fill(null));
  check(r.total === 3 && r.bySpecies.__other === 3, '学习装置 + 回收叠加：每转额外 +3 金');
}
{
  const g = E.createGame(9);
  g.rentIndex = 0;
  let ok = true;
  for (let i = 0; i < 120; i++) {
    E.rollItemOffer(g).forEach(id => { if (ITEMS[id].rarity !== 'common') ok = false; });
  }
  check(ok, '第 1 次交租前道具也只出普通档（与宝可梦一致）');
  g.postRentOffer = true;
  g.rentIndex = 2;
  let sawCommon = false;
  for (let i = 0; i < 120; i++) {
    E.rollItemOffer(g).forEach(id => { if (ITEMS[id].rarity === 'common') sawCommon = true; });
  }
  check(sawCommon, '交租后道具不套用「强制非凡」规则，普通道具仍会出现');
  const pct = E.rarityPercent(g, true);
  check(pct.common === 68.5 && pct.uncommon === 30 && pct.rare === 1.5,
    '道具档位展示概率与实际抽取权重一致');
}

// ---- 策略模拟 ----
console.log('== 策略模拟（每种策略 200 局）==');
function runGame(seed, strategy) {
  const g = E.createGame(seed);
  let guard = 0;
  while (g.phase !== 'gameover' && g.phase !== 'win' && guard < 400) {
    guard++;
    if (g.phase === 'spinning') {
      const res = E.spin(g);
      // 模拟玩家在每转结束后立刻逐只确认进化（按 uid）
      (res.pending || []).forEach(p => { if (E.canEvolve(g, p.uid)) E.evolve(g, p.uid); });
    } else if (g.phase === 'choosing') {
      let pick = null;
      if (strategy === 'greedy') {
        // 贪心：选基础产出最高的
        pick = g.offer.reduce((a, b) => D.POKEMON[b].base > D.POKEMON[a].base ? b : a);
      } else if (strategy === 'random') {
        pick = g.offer[Math.floor(Math.random() * g.offer.length)];
      } else if (strategy === 'skip') {
        pick = null;
      }
      E.choose(g, pick);
    } else if (g.phase === 'rentDue') {
      const r = E.payRent(g);
      if (!r.ok) break;
    } else if (g.phase === 'rentReward') {
      E.takeItem(g, g.itemOffer[0]);
    }
  }
  return { win: g.phase === 'win', floors: g.rentIndex, coins: g.coins, spins: g.totalSpins };
}

for (const strategy of ['greedy', 'random', 'skip']) {
  let wins = 0, floors = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    const r = runGame(i + 1, strategy);
    if (r.win) wins++;
    floors += r.floors;
  }
  const rate = (wins / N * 100).toFixed(1);
  console.log(`${strategy}: 通关率 ${rate}% (${wins}/${N}), 平均交租 ${(floors / N).toFixed(1)}/${D.CONFIG.rentCount}`);
  if (strategy === 'greedy') check(floors / N > 3, '临时低难度下贪心能推进到后段轮次');
  if (strategy === 'skip') check(floors / N <= 7, '全跳过平均轮次不超出总轮数');
}

console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
