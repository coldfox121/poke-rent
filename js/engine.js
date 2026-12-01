/* poke-rent 核心引擎：纯逻辑，可在 Node 与浏览器共用，便于模拟测试 */
(function (global) {
  'use strict';

  var D = (global.PR && global.PR.data) || require('./data.js'),
      TYPES = D.TYPES, POKEMON = D.POKEMON, RENT = D.RENT,
      RARITY = D.RARITY, ITEMS = D.ITEMS, CONFIG = D.CONFIG;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // 确定性随机：传入 seed 可复现，便于测试
  function makeRng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return ((s >>> 0) % 1000000) / 1000000;
    };
  }

  function createGame(seed) {
    var pool = D.STARTER_POOL.slice(); // 卡池：可重复的物种 id 列表
    // 每只卡池成员一个独立 uid：进化按「各自累计上屏次数」判定，达标自然有先后
    var uids = [], evoByUid = {};
    pool.forEach(function (_, i) { var u = 'u' + (i + 1); uids.push(u); evoByUid[u] = 0; });
    return {
      seed: seed || (Date.now() >>> 0),
      rng: null,
      coins: CONFIG.startCoins,
      pool: pool,
      uids: uids,                  // 与 pool 等长：第 i 张卡的独立身份
      evoByUid: evoByUid,          // uid -> 该只累计上屏次数
      nextUid: pool.length + 1,    // 下一个可分配 uid 序号
      gridUids: new Array(CONFIG.cellCount).fill(null), // 与 lastGrid 对齐：每格属于哪只
      evolveCount: {},            // 旧字段：物种 -> 累计上屏次数（v6 起不再使用，保留兼容旧档）
      items: [],                  // 已拥有的永久物品 id
      contrib: {},                // 本局贡献金币：物种 id -> 累计金币（__other 为物品等来源）
      lastContrib: {},            // 上一转贡献金币：物种 id -> 该转金币（__other 为物品等来源）
      tokens: { pokeBall: 0, centerPass: 0 },
      rentIndex: 0,               // 当前第几轮租金（0-based）
      spinsLeft: RENT[0].spins,
      totalSpins: 0,
      coffeeUsed: false,
      postRentOffer: false,       // 交租后的首次三选一强制非凡以上
      phase: 'spinning',          // spinning | choosing | rentDue | gameover | win
      offer: [],                  // 当前宝可梦 3 选 1
      itemOffer: [],              // 交租后的道具 3 选 1
      lastGrid: [],               // 上一转的 20 格
      lastGain: 0,
      log: []
    };
  }

  function rng(g) {
    if (!g.rng) g.rng = makeRng(g.seed);
    return g.rng;
  }

  function pickFromPool(g) {
    var p = g.pool;
    return p[Math.floor(rng(g)() * p.length)];
  }

  // ---- 每只独立身份（v6）----
  // 幂等兜底：旧档 / 缺字段 / 长度不齐都能补出合法 uid 状态，不覆盖已有进度
  function ensureUidState(g) {
    if (!Array.isArray(g.pool)) g.pool = [];
    var uids = Array.isArray(g.uids) ? g.uids : null;
    var rebuild = !uids || uids.length !== g.pool.length;
    if (!rebuild) {
      for (var i = 0; i < uids.length; i++) {
        if (uids[i] == null || uids[i] === '') { rebuild = true; break; }
      }
    }
    if (!g.evoByUid || typeof g.evoByUid !== 'object') g.evoByUid = {};
    if (typeof g.nextUid !== 'number' || !isFinite(g.nextUid) || g.nextUid < 1) {
      var max = 0;
      (uids || []).forEach(function (u) {
        var n = typeof u === 'string' && u.charAt(0) === 'u' ? parseInt(u.slice(1), 10) : 0;
        if (isFinite(n) && n > max) max = n;
      });
      g.nextUid = max + 1;
    }
    if (rebuild) {
      // 旧档 evolveCount[物种] 的进度让该物种每只都继承，保证已攒次数不丢
      var next = g.nextUid, out = [], keep = uids || [];
      for (var k = 0; k < g.pool.length; k++) {
        var uid = (k < keep.length && keep[k] != null && keep[k] !== '') ? keep[k] : ('u' + next++);
        out.push(uid);
        if (!(uid in g.evoByUid)) {
          var legacy = g.evolveCount && Number(g.evolveCount[g.pool[k]]);
          g.evoByUid[uid] = (isFinite(legacy) && legacy > 0) ? legacy : 0;
        }
      }
      g.uids = out;
      g.nextUid = next;
    }
    if (!Array.isArray(g.gridUids) || g.gridUids.length !== CONFIG.cellCount) {
      var gu = Array.isArray(g.gridUids) ? g.gridUids.slice(0, CONFIG.cellCount) : [];
      while (gu.length < CONFIG.cellCount) gu.push(null);
      g.gridUids = gu;
    }
  }

  // 旧档 lastGrid 按物种顺序对齐 uid（新档已有真实 gridUids，不该调用）
  function rebuildGridUids(g) {
    ensureUidState(g);
    var arr = new Array(CONFIG.cellCount).fill(null), used = {};
    if (Array.isArray(g.lastGrid)) {
      for (var q = 0; q < g.lastGrid.length && q < CONFIG.cellCount; q++) {
        var sid = g.lastGrid[q];
        if (sid == null) continue;
        var k = used[sid] || 0, matches = [];
        for (var z = 0; z < g.pool.length; z++) if (g.pool[z] === sid) matches.push(g.uids[z]);
        if (matches[k] !== undefined) arr[q] = matches[k];
        used[sid] = k + 1;
      }
    }
    g.gridUids = arr;
  }

  // 三选一选中的新卡立即填入一个空格上屏（复用刚分配的 uid，保持身份一致）
  function fillEmptyCell(g, speciesId, uid) {
    if (!Array.isArray(g.lastGrid) || !g.lastGrid.length) return -1;
    ensureUidState(g);
    var empty = [];
    for (var i = 0; i < g.lastGrid.length; i++) if (g.lastGrid[i] == null) empty.push(i);
    if (!empty.length) return -1;
    var pos = empty[Math.floor(rng(g)() * empty.length)];
    g.lastGrid[pos] = speciesId;
    if (pos < g.gridUids.length) g.gridUids[pos] = uid;
    return pos;
  }

  // 该物种里已各自达标的 uid 列表（供「同时进化 N 只」提示）
  function eligibleUidsOf(g, speciesId) {
    ensureUidState(g);
    var out = [];
    for (var i = 0; i < g.pool.length; i++) {
      if (g.pool[i] === speciesId && canEvolve(g, g.uids[i])) out.push(g.uids[i]);
    }
    return out;
  }

  // 卡池 chip 的进化进度：该物种中累计上屏次数最高的那只
  function evoProgressOf(g, speciesId) {
    ensureUidState(g);
    var max = 0;
    for (var i = 0; i < g.pool.length; i++) {
      if (g.pool[i] !== speciesId) continue;
      var c = g.evoByUid[g.uids[i]] || 0;
      if (c > max) max = c;
    }
    return { max: max, threshold: evolveThresholdOf(g) };
  }

  // 生成 20 格：卡池里每种符号每转各上屏一次，随机铺位；卡池 > 20 时随机抽 20 个
  // 例：卡池 6 只 → 上屏 6 只 + 14 个空格（对齐原作：牌组即卡池，空格随构筑逐步填满）
  function rollGrid(g) {
    ensureUidState(g);
    // 洗牌的是 pool 的「索引」，这样每格能带上对应那只的 uid
    var order = [];
    for (var n = 0; n < g.pool.length; n++) order.push(n);
    for (var s = order.length - 1; s > 0; s--) {
      var j = Math.floor(rng(g)() * (s + 1));
      var tmp = order[s]; order[s] = order[j]; order[j] = tmp;
    }
    var place = order.slice(0, CONFIG.cellCount);
    var grid = new Array(CONFIG.cellCount).fill(null);
    var gridUids = new Array(CONFIG.cellCount).fill(null);
    var positions = [];
    for (var p = 0; p < CONFIG.cellCount; p++) positions.push(p);
    for (var k = positions.length - 1; k > 0; k--) {
      var q = Math.floor(rng(g)() * (k + 1));
      var t = positions[k]; positions[k] = positions[q]; positions[q] = t;
    }
    for (var i = 0; i < place.length; i++) {
      grid[positions[i]] = g.pool[place[i]];
      gridUids[positions[i]] = g.uids[place[i]];
    }
    if (g.items.indexOf('conveyor') >= 0 && grid.length > 0) {
      var last = grid[grid.length - 1], lastUid = gridUids[gridUids.length - 1];
      for (var m = grid.length - 1; m > 0; m--) {
        grid[m] = grid[m - 1];
        gridUids[m] = gridUids[m - 1];
      }
      grid[0] = last; gridUids[0] = lastUid;
    }
    g.gridUids = gridUids;
    return grid;
  }

  // 行优先遍历，8 邻域（含斜角）
  function neighbors(idx) {
    var r = Math.floor(idx / CONFIG.cols), c = idx % CONFIG.cols, out = [];
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        var nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < CONFIG.rows && nc >= 0 && nc < CONFIG.cols) out.push(nr * CONFIG.cols + nc);
      }
    }
    return out;
  }

  // ---- 特殊能力 ----
  function hasEffect(ability, kind) {
    if (!ability || !ability.effects) return null;
    for (var i = 0; i < ability.effects.length; i++) {
      if (ability.effects[i].kind === kind) return ability.effects[i];
    }
    return null;
  }

  function isCorner(idx) {
    var r = Math.floor(idx / CONFIG.cols), c = idx % CONFIG.cols;
    return (r === 0 || r === CONFIG.rows - 1) && (c === 0 || c === CONFIG.cols - 1);
  }

  function isEdge(idx) {
    if (isCorner(idx)) return false;
    var r = Math.floor(idx / CONFIG.cols), c = idx % CONFIG.cols;
    return r === 0 || r === CONFIG.rows - 1 || c === 0 || c === CONFIG.cols - 1;
  }

  // 预扫描全盘能力：先标记压制，再汇总光环与目标增益，保证结算顺序不影响结果
  // auraFrom / suppressBy 只记录「这份加成是谁给的」，仅供调试窗口展示，不参与任何计算
  function buildAbilityCtx(grid) {
    var n = grid.length;
    var aura = new Array(n).fill(0);
    var suppressed = new Array(n).fill(false);
    // 先一次性初始化全部格子的来源容器，避免「先给后面的格子记了来源、再被后续初始化覆盖」
    var auraFrom = new Array(n), suppressBy = new Array(n);
    for (var q = 0; q < n; q++) { auraFrom[q] = []; suppressBy[q] = -1; }

    // 1. 控制类先标记被压制的格子（被压制者不产出，也不提供增益）
    for (var i = 0; i < n; i++) {
      var id = grid[i], mon = POKEMON[id];
      if (!id || !mon || !mon.ability || !hasEffect(mon.ability, 'suppress')) continue;
      var nb = neighbors(i);
      for (var k = 0; k < nb.length; k++) {
        var other = POKEMON[grid[nb[k]]];
        if (other && TYPES[mon.type].beats.indexOf(other.type) >= 0) {
          suppressed[nb[k]] = true;
          if (suppressBy[nb[k]] < 0) suppressBy[nb[k]] = i;
        }
      }
    }

    // 2. 光环与目标增益汇总；同名光环按 max 截断，不链式触发
    for (var s = 0; s < n; s++) {
      var sid = grid[s], smon = POKEMON[sid];
      if (!sid || !smon || !smon.ability || suppressed[s]) continue;
      var effects = smon.ability.effects || [];
      for (var e = 0; e < effects.length; e++) {
        var eff = effects[e];
        if (eff.kind === 'neighborFlat') {
          var targets = eff.scope === 'leftRight'
            ? [(s % CONFIG.cols > 0 ? s - 1 : -1), (s % CONFIG.cols < CONFIG.cols - 1 ? s + 1 : -1)]
            : neighbors(s);
          var added = 0, cap = eff.max != null ? eff.max : Infinity;
          for (var t = 0; t < targets.length && added < cap; t++) {
            var ti = targets[t];
            if (ti < 0) continue;
            var tmon = POKEMON[grid[ti]];
            if (!tmon) continue;
            if (eff.targetType && tmon.type !== eff.targetType) continue;
            var add = Math.min(eff.value, cap - added);
            aura[ti] += add; added += add;
            if (add > 0) auraFrom[ti].push({ from: s, id: sid, name: smon.ability.name, value: add });
          }
        } else if (eff.kind === 'counterTargetFlat') {
          var cnb = neighbors(s);
          for (var c = 0; c < cnb.length; c++) {
            var cmon = POKEMON[grid[cnb[c]]];
            if (cmon && TYPES[smon.type].beats.indexOf(cmon.type) >= 0) {
              aura[cnb[c]] += eff.value;
              auraFrom[cnb[c]].push({ from: s, id: sid, name: smon.ability.name, value: eff.value });
            }
          }
        } else if (eff.kind === 'auraFlat') {
          // 岩石·岩壁：给相邻每一只宝可梦都加，自己不加
          var anb = neighbors(s);
          for (var af = 0; af < anb.length; af++) {
            if (!POKEMON[grid[anb[af]]]) continue;
            aura[anb[af]] += eff.value;
            auraFrom[anb[af]].push({ from: s, id: sid, name: smon.ability.name, value: eff.value });
          }
        }
      }
    }
    return { aura: aura, auraFrom: auraFrom, suppressed: suppressed, suppressBy: suppressBy };
  }

  // 自身能力加金；返回 { gain, zero, labels, items }
  // labels 供演出逐条跳动（只记生效的）；items 记录每条效果的数值与推导说明，供调试窗口展示完整算式
  function selfAbilityGain(mon, grid, idx, count) {
    var out = { gain: 0, zero: false, labels: [], items: [] };
    var effects = (mon.ability && mon.ability.effects) || [];
    var nb = neighbors(idx), name = mon.ability ? mon.ability.name : '能力';
    var r = Math.floor(idx / CONFIG.cols);
    var myType = TYPES[mon.type];
    for (var i = 0; i < effects.length; i++) {
      var eff = effects[i], v = 0, note = '';
      if (eff.kind === 'flat') {
        v = eff.value;
        note = '自身固定 +' + eff.value;
      } else if (eff.kind === 'counterFlat') {
        v = Math.min(eff.value * count, eff.max != null ? eff.max : Infinity);
        note = '每克制 1 个 +' + eff.value + '，本格克制 ' + count + ' 个'
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'suppress') {
        v = eff.value;
        note = '克制 ' + count + ' 个邻居使其本转不产出，自身 +' + eff.value;
      } else if (eff.kind === 'noCounterFlat') {
        v = count === 0 ? eff.value : 0;
        note = count === 0 ? '没有被任何邻居克制 → +' + eff.value : '被 ' + count + ' 个邻居克制，不生效';
      } else if (eff.kind === 'selfZero') {
        out.zero = true;
        note = '自身产出归零';
      } else if (eff.kind === 'positionFlat') {
        var pos;
        if (eff.bottomRow != null && r === CONFIG.rows - 1) { v = eff.bottomRow; pos = '底行'; }
        else if (isCorner(idx)) { v = eff.corner || 0; pos = '角落'; }
        else if (isEdge(idx)) { v = eff.edge || 0; pos = '边缘'; }
        else { v = eff.inner || 0; pos = '内部'; }
        note = '位于' + pos + ' → +' + v;
      } else if (eff.kind === 'nearbyCountFlat') {
        var cnt = 0;
        for (var a = 0; a < nb.length; a++) if (POKEMON[grid[nb[a]]]) cnt++;
        v = Math.min(eff.value * cnt, eff.max != null ? eff.max : Infinity);
        note = '相邻 ' + cnt + ' 只宝可梦 × ' + eff.value
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'nearbyTypeFlat') {
        var tc = 0, tn = TYPES[eff.type] ? TYPES[eff.type].name : eff.type;
        for (var b = 0; b < nb.length; b++) {
          var om = POKEMON[grid[nb[b]]];
          if (om && om.type === eff.type) tc++;
        }
        v = Math.min(eff.value * tc, eff.max != null ? eff.max : Infinity);
        note = '相邻 ' + tc + ' 只' + tn + '属性 × ' + eff.value
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'typeCountFlat') {
        var total = 0, tn2 = TYPES[eff.type] ? TYPES[eff.type].name : eff.type;
        for (var d = 0; d < grid.length; d++) {
          var dm = POKEMON[grid[d]];
          if (dm && dm.type === eff.type) total++;
        }
        v = total >= eff.n ? eff.value : 0;
        note = '场上' + tn2 + '属性 ' + total + ' 只（需 ' + eff.n + ' 只）→ ' + (v ? '+' + v : '不生效');
      } else if (eff.kind === 'neighborFlat') {
        note = '给相邻' + (eff.targetType ? (TYPES[eff.targetType] ? TYPES[eff.targetType].name + '属性' : '') : '')
          + '宝可梦各 +' + eff.value + (eff.max != null ? '（合计上限 +' + eff.max + '）' : '') + '，自身不加';
      } else if (eff.kind === 'counterTargetFlat') {
        note = '给被自己克制的邻居各 +' + eff.value + '，自身不加';
      } else if (eff.kind === 'selfCounterFlat') {
        // 格斗·反击：被几个邻居克制，就按这个数量加钱
        var sc = 0;
        for (var f = 0; f < nb.length; f++) {
          var fm = POKEMON[grid[nb[f]]];
          if (fm && TYPES[fm.type].beats.indexOf(mon.type) >= 0) sc++;
        }
        v = Math.min(eff.value * sc, eff.max != null ? eff.max : Infinity);
        note = '被 ' + sc + ' 个邻居克制 × ' + eff.value
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'preyFlat') {
        // 飞行·空袭：全场被自己克制的宝可梦都算，不限相邻
        var pc = 0;
        for (var g2 = 0; g2 < grid.length; g2++) {
          if (g2 === idx) continue;
          var pm = POKEMON[grid[g2]];
          if (pm && myType.beats.indexOf(pm.type) >= 0) pc++;
        }
        v = Math.min(eff.value * pc, eff.max != null ? eff.max : Infinity);
        note = '全场 ' + pc + ' 只被克制的宝可梦（不限相邻）× ' + eff.value
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'crowdFlat') {
        // 虫·拥挤：相邻数量达到阈值才一次性爆发，不随数量线性涨
        var cc = 0;
        for (var h = 0; h < nb.length; h++) if (POKEMON[grid[nb[h]]]) cc++;
        v = cc >= eff.n ? eff.value : 0;
        note = '相邻 ' + cc + ' 只（需 ' + eff.n + ' 只）→ ' + (v ? '+' + v : '不生效');
      } else if (eff.kind === 'nearbyDiversityFlat') {
        // 超能力·感应：相邻出现几种不同属性
        var kinds = {}, dc = 0;
        for (var j = 0; j < nb.length; j++) {
          var jm = POKEMON[grid[nb[j]]];
          if (jm && !kinds[jm.type]) { kinds[jm.type] = 1; dc++; }
        }
        v = Math.min(eff.value * dc, eff.max != null ? eff.max : Infinity);
        note = '相邻 ' + dc + ' 种属性 × ' + eff.value
          + (eff.max != null ? '（上限 +' + eff.max + '）' : '') + ' = +' + v;
      } else if (eff.kind === 'auraFlat') {
        // 岩石·岩壁：增益给邻居，自己这格不加
        var ac = 0;
        for (var aa = 0; aa < nb.length; aa++) if (POKEMON[grid[nb[aa]]]) ac++;
        note = '给相邻 ' + ac + ' 只各 +' + eff.value + '（合计 +' + (ac * eff.value) + '），自身不加';
      }
      out.items.push({ kind: eff.kind, value: v, note: note });
      if (v > 0) { out.gain += v; out.labels.push(name); }
    }
    return out;
  }

  // 结算单格：克制收益 + 特殊能力收益 + 光环收益；被压制格本转归零
  function cellDetail(speciesId, grid, idx, ctx) {
    var mon = POKEMON[speciesId];
    if (!mon) return { gain: 0, count: 0, types: [], links: [], parts: null };
    ctx = ctx || buildAbilityCtx(grid);
    var type = TYPES[mon.type], count = 0, types = [], links = [], nb = neighbors(idx);
    for (var i = 0; i < nb.length; i++) {
      var other = POKEMON[grid[nb[i]]];
      if (other && type.beats.indexOf(other.type) >= 0) {
        count++;
        // 通用联动记录：UI 会让源格与该目标格一起跳，并显示这条联动的收益。
        links.push({ kind: 'counter', target: nb[i], type: other.type, label: '克' + TYPES[other.type].name });
        var nm = TYPES[other.type].name;
        if (types.indexOf(nm) < 0) types.push(nm);
      }
    }
    // parts：完整算式分解，纯加法字段，只有调试窗口读取，不参与任何计算
    var parts = {
      base: mon.base,
      count: count,
      baseGain: 0,
      counterGain: 0,
      ability: 0,
      abilityName: mon.ability ? mon.ability.name : '',
      abilityText: mon.ability ? mon.ability.text : '',
      effs: [],
      aura: 0,
      auraFrom: [],
      zero: false,
      suppressedBy: -1
    };
    if (ctx.suppressed[idx]) {
      parts.suppressedBy = ctx.suppressBy ? ctx.suppressBy[idx] : -1;
      parts.baseGain = count === 0 ? mon.base : mon.base * CONFIG.bonusMultiplier * count;
      parts.counterGain = parts.baseGain - mon.base;
      return { gain: 0, count: count, types: types, links: [], suppressed: true, parts: parts };
    }
    var gain = count === 0 ? mon.base : mon.base * CONFIG.bonusMultiplier * count;
    parts.baseGain = gain;
    parts.counterGain = gain - mon.base;
    if (mon.ability) {
      var ab = selfAbilityGain(mon, grid, idx, count);
      if (ab.zero) { gain = 0; parts.zero = true; }
      gain += ab.gain;
      parts.ability = ab.gain;
      parts.effs = ab.items;
      for (var l = 0; l < ab.labels.length; l++) {
        links.push({ kind: 'ability', target: idx, label: ab.labels[l] });
      }
    }
    if (ctx.aura[idx] > 0) {
      gain += ctx.aura[idx];
      parts.aura = ctx.aura[idx];
      parts.auraFrom = (ctx.auraFrom && ctx.auraFrom[idx]) || [];
      links.push({ kind: 'ability', target: idx, label: '光环' });
      // 通用联动：光环提供者跟着被加成格一起跳，表现「这份收益是谁给的」
      for (var au = 0; au < parts.auraFrom.length; au++) {
        links.push({ kind: 'ability', target: parts.auraFrom[au].from, label: '光环' });
      }
    }
    return { gain: gain, count: count, types: types, links: links, parts: parts };
  }

  function cellGain(speciesId, grid, idx) {
    return cellDetail(speciesId, grid, idx).gain;
  }

  // 整转结算：行优先遍历 20 格，同时按物种累计贡献
  function settleGrid(g, grid) {
    var total = 0, detail = [], info = [], bySpecies = {};
    var ctx = buildAbilityCtx(grid);
    for (var idx = 0; idx < grid.length; idx++) {
      var id = grid[idx];
      if (id === null || !POKEMON[id]) {
        detail.push(0);
        info.push({ id: id, gain: 0, count: 0, types: [], links: [] });
        continue;
      }
      var d = cellDetail(id, grid, idx, ctx);
      total += d.gain;
      detail.push(d.gain);
      info.push({ id: id, gain: d.gain, count: d.count, types: d.types, links: d.links });
      bySpecies[id] = (bySpecies[id] || 0) + d.gain;
    }
    var bonus = g.items.filter(function (id) { return id === 'recycle'; }).length * 2
      + g.items.filter(function (id) { return id === 'expShare'; }).length * 1;
    if (bonus > 0) {
      total += bonus;
      bySpecies.__other = (bySpecies.__other || 0) + bonus;
    }
    return { total: total, detail: detail, info: info, bySpecies: bySpecies };
  }

  // 进化阈值：幸运蛋每层 -1，最低 2
  function evolveThresholdOf(g) {
    var n = g.items.filter(function (id) { return id === 'luckyEgg'; }).length;
    return Math.max(2, CONFIG.evolveThreshold - n);
  }

  // 每只按 uid 各自累计上屏次数（达到阈值后封顶），返回本转达标的待确认列表
  // 不做自动替换：等玩家点击该只的进化标识后再调用 evolve()
  function applyEvolution(g, grid, gridUids) {
    ensureUidState(g);
    var pending = [], threshold = evolveThresholdOf(g);
    var uids = gridUids || g.gridUids || [];
    for (var i = 0; i < grid.length; i++) {
      var id = grid[i], mon = POKEMON[id];
      if (id == null || !mon || !mon.evolveTo) continue;
      var uid = uids[i];
      if (uid == null) continue;
      var c = g.evoByUid[uid] || 0;
      if (c < threshold) { c++; g.evoByUid[uid] = c; }
      if (c >= threshold && !pending.some(function (p) { return p.uid === uid; })) {
        pending.push({ uid: uid, from: id, to: mon.evolveTo, position: i });
      }
    }
    return pending;
  }

  // 某一只是否各自达成了进化条件（按 uid，不再按物种）
  function canEvolve(g, uid) {
    if (uid == null) return false;
    ensureUidState(g);
    var idx = g.uids.indexOf(uid);
    if (idx < 0) return false;
    var mon = POKEMON[g.pool[idx]];
    if (!mon || !mon.evolveTo) return false;
    return (g.evoByUid[uid] || 0) >= evolveThresholdOf(g);
  }

  // 玩家确认进化：只替换指定的那些 uid（单只或多只一起），其余同种保持原样
  // uid 不变、只换形态；进化后该只重新累计，若二阶还能进化需再次达标
  function evolve(g, uidList) {
    var list = Array.isArray(uidList) ? uidList.slice() : [uidList];
    if (!list.length) return { ok: false, reason: 'notReady' };
    for (var i = 0; i < list.length; i++) {
      if (!canEvolve(g, list[i])) return { ok: false, reason: 'notReady' };
    }
    var changed = [], tos = [];
    list.forEach(function (uid) {
      var idx = g.uids.indexOf(uid);
      if (idx < 0) return;
      var from = g.pool[idx], to = POKEMON[from].evolveTo;
      if (!to) return;
      g.pool[idx] = to;
      // 场上属于这一只的格子同步换形态（uid 保持不变）
      if (Array.isArray(g.lastGrid)) {
        for (var j = 0; j < g.gridUids.length; j++) {
          if (g.gridUids[j] === uid && j < g.lastGrid.length && g.lastGrid[j] === from) g.lastGrid[j] = to;
        }
      }
      g.evoByUid[uid] = 0;
      changed.push({ uid: uid, from: from, to: to });
      if (tos.indexOf(to) < 0) tos.push(to);
      g.log.push('进化：' + POKEMON[from].name + ' → ' + POKEMON[to].name);
    });
    if (!changed.length) return { ok: false, reason: 'notReady' };
    return { ok: true, changed: changed, from: changed[0].from, to: changed[0].to, tos: tos };
  }

  // 稀有度档位权重：原作简化版 1.0x = 常见68.5% / 非凡30% / 稀有1.5%
  // 第 1 次交租前只出普通，之后解锁非凡，第 2 次交租后解锁稀有；
  // 交租后的首次三选一强制非凡以上；
  // 坂木的契约、神奇糖果每层 ×1.2（可叠加），普通档权重压到 0 后不再为负
  // forItem=true 时不套用「交租后强制非凡」：那是宝可梦三选一的专用规则，
  // 道具每轮交租后都选，若强制高阶会因高阶道具不足而回退，导致显示概率与结果不符
  function rarityWeights(g, forItem) {
    var layers = g.items.filter(function (id) { return id === 'contract' || id === 'rareCandy'; }).length;
    var boost = Math.pow(CONFIG.rarityBoost, layers);
    var w = {
      common:   Math.max(0, 100 - RARITY.uncommon.weight * boost - RARITY.rare.weight * boost),
      uncommon: RARITY.uncommon.weight * boost,
      rare:     RARITY.rare.weight * boost
    };
    if (g.rentIndex < 1) { w.common += w.uncommon + w.rare; w.uncommon = 0; w.rare = 0; }
    else if (g.rentIndex < 2) { w.common += w.rare; w.rare = 0; }
    if (!forItem && g.postRentOffer) w.common = 0;
    return w;
  }

  // 供 UI 展示的档位百分比（与抽取权重同源）
  function rarityPercent(g, forItem) {
    var w = rarityWeights(g, forItem), total = w.common + w.uncommon + w.rare;
    if (total <= 0) return { common: 0, uncommon: 100, rare: 0 };
    return {
      common:   Math.round(w.common / total * 1000) / 10,
      uncommon: Math.round(w.uncommon / total * 1000) / 10,
      rare:     Math.round(w.rare / total * 1000) / 10
    };
  }

  function pickTier(g, w) {
    var total = w.common + w.uncommon + w.rare;
    if (total <= 0) return 'uncommon';
    var r = rng(g)() * total;
    if (r < w.common) return 'common';
    if (r < w.common + w.uncommon) return 'uncommon';
    return 'rare';
  }

  // 生成三选一：先按权重抽稀有度档，再从该档里抽具体宝可梦
  function rollOffer(g) {
    var n = g.items.indexOf('brokenBall') >= 0 ? CONFIG.baseOfferCount - 1 : CONFIG.baseOfferCount;
    if (g.items.indexOf('brokenBall') >= 0) g.coins += 2;
    var byTier = { common: [], uncommon: [], rare: [] };
    Object.keys(POKEMON).forEach(function (k) {
      var mon = POKEMON[k];
      byTier[mon.rarity].push(mon.id);
    });
    var w = rarityWeights(g), out = [], guard = 0;
    while (out.length < n && guard < 300) {
      guard++;
      var tier = pickTier(g, w);
      var arr = byTier[tier];
      if (!arr || arr.length === 0) continue;
      var id = arr[Math.floor(rng(g)() * arr.length)];
      if (out.indexOf(id) >= 0) continue;
      out.push(id);
    }
    return out;
  }

  // 交租后的道具 3 选 1：与宝可梦同一套「先抽稀有度档、再抽具体项」逻辑
  // 不可叠加的拿到后不再出现；可叠加的仍可出现，保证 7 轮每轮都有 3 个选项
  function rollItemOffer(g) {
    var n = CONFIG.itemOfferCount, out = [], guard = 0;
    var byTier = { common: [], uncommon: [], rare: [] };
    Object.keys(ITEMS).forEach(function (id) {
      if (g.items.indexOf(id) >= 0 && !ITEMS[id].stackable) return;
      byTier[ITEMS[id].rarity].push(id);
    });
    var w = rarityWeights(g, true);
    while (out.length < n && guard < 300) {
      guard++;
      var tier = pickTier(g, w), arr = byTier[tier];
      if (!arr || arr.length === 0) continue;
      var id = arr[Math.floor(rng(g)() * arr.length)];
      if (out.indexOf(id) >= 0) continue;
      out.push(id);
    }
    if (out.length < n) {
      // 极端情况下（道具拿完）用剩余可选项补齐
      var rest = Object.keys(byTier).reduce(function (a, k) { return a.concat(byTier[k]); }, []);
      for (var i = 0; i < rest.length && out.length < n; i++) {
        if (out.indexOf(rest[i]) < 0) out.push(rest[i]);
      }
    }
    return out;
  }

  // 执行一次转动
  function spin(g) {
    if (g.phase !== 'spinning') return { ok: false, reason: 'phase' };
    if (g.coins < CONFIG.spinCost) return { ok: false, reason: 'coins' };
    g.coins -= CONFIG.spinCost;
    var startCoins = g.coins;
    var grid = rollGrid(g);
    var result = settleGrid(g, grid);
    g.coins += result.total;
    g.lastGain = result.total;
    g.lastGrid = grid;
    g.totalSpins++;
    g.spinsLeft--;
    if (!g.contrib || typeof g.contrib !== 'object') g.contrib = {};
    Object.keys(result.bySpecies).forEach(function (k) {
      g.contrib[k] = (g.contrib[k] || 0) + result.bySpecies[k];
    });
    g.lastContrib = result.bySpecies;
    var pendingEvo = applyEvolution(g, grid, g.gridUids);
    g.log.push('第 ' + g.totalSpins + ' 转：+' + result.total + ' 金');
    if (g.spinsLeft <= 0) {
      // 交租轮：本转不再选宝可梦，先去交租 → 领道具 → 交租后再选
      g.offer = [];
      g.phase = 'rentDue';
    } else {
      g.offer = rollOffer(g);
      g.phase = 'choosing';
    }
    return {
      ok: true, grid: grid, gain: result.total, detail: result.detail,
      info: result.info, bySpecies: result.bySpecies, startCoins: startCoins, offer: g.offer,
      pending: pendingEvo
    };
  }

  // 三选一（或跳过）
  function choose(g, speciesId) {
    if (g.phase !== 'choosing') return { ok: false, reason: 'phase' };
    var newUid = null;
    if (speciesId !== null && speciesId !== undefined) {
      if (g.offer.indexOf(speciesId) < 0) return { ok: false, reason: 'notInOffer' };
      ensureUidState(g);
      g.pool.push(speciesId); // 卡池污染：选中的符号加入卡池
      newUid = 'u' + g.nextUid++;
      g.uids.push(newUid);
      g.evoByUid[newUid] = 0; // 新加入的这只从 0 次开始累计，达标自然比早加入的晚
      g.log.push('加入卡池：' + POKEMON[speciesId].name + '（' + RARITY[POKEMON[speciesId].rarity].name + '）');
    }
    g.postRentOffer = false; // 强制稀有度的三选一已用完
    if (g.spinsLeft <= 0) {
      g.phase = 'rentDue';
    } else {
      g.phase = 'spinning';
    }
    return { ok: true, uid: newUid };
  }

  // 使用精灵球刷新 3 选 1
  function usePokeBall(g) {
    if (g.phase !== 'choosing') return { ok: false, reason: 'phase' };
    if (g.tokens.pokeBall <= 0) return { ok: false, reason: 'noToken' };
    g.tokens.pokeBall--;
    g.offer = rollOffer(g);
    return { ok: true, offer: g.offer };
  }

  // 使用精灵中心券：移除卡池中一个符号（不能移空）
  function useCenterPass(g, speciesId) {
    if (g.tokens.centerPass <= 0) return { ok: false, reason: 'noToken' };
    if (g.pool.length <= 1) return { ok: false, reason: 'poolTooSmall' };
    var idx = g.pool.indexOf(speciesId);
    if (idx < 0) return { ok: false, reason: 'notInPool' };
    ensureUidState(g);
    g.pool.splice(idx, 1);
    if (idx < g.uids.length) g.uids.splice(idx, 1); // 同步移除该只的身份与计数
    g.tokens.centerPass--;
    g.log.push('移除卡池：' + POKEMON[speciesId].name);
    return { ok: true };
  }

  // 交租
  function payRent(g) {
    if (g.phase !== 'rentDue') return { ok: false, reason: 'phase' };
    var rent = RENT[g.rentIndex];
    var pay = rent.rent;
    if (g.items.indexOf('contract') >= 0) pay = Math.max(0, pay - 6);

    if (g.coins < pay) {
      if (g.items.indexOf('coffee') >= 0 && !g.coffeeUsed) {
        g.coffeeUsed = true;
        g.spinsLeft = 2;
        g.phase = 'spinning';
        g.log.push('提神咖啡：额外 2 转');
        return { ok: true, saved: true, rent: rent.rent };
      }
      g.phase = 'gameover';
      g.log.push('交不起房租，被赶出公寓');
      return { ok: false, reason: 'gameover', rent: rent.rent };
    }

    g.coins -= pay;
    g.rentIndex++;
    // 交完租刚好 0 金币则补 1，防止卡死
    if (g.coins === 0) g.coins = 1;
    g.log.push('交租 ' + rent.rent + '，剩余 ' + g.coins + ' 金');

    if (g.rentIndex >= CONFIG.rentCount) {
      g.phase = 'win';
      return { ok: true, win: true };
    }

    // 每次交租后固定发放代币：2 张精灵中心券（删牌）+ 1 个精灵球（刷新）
    g.tokens.centerPass += CONFIG.removalPerRent;
    g.tokens.pokeBall += CONFIG.rerollPerRent;
    g.log.push('收到邮件：精灵中心券 ×' + CONFIG.removalPerRent + ' + 精灵球 ×' + CONFIG.rerollPerRent);

    g.itemOffer = rollItemOffer(g);
    g.spinsLeft = RENT[g.rentIndex].spins;
    g.postRentOffer = true; // 交租后的首次三选一强制非凡以上
    g.phase = 'rentReward';
    return { ok: true, rent: rent.rent, itemOffer: g.itemOffer };
  }

  // 领取交租奖励物品（可跳过；道具可叠加）
  function takeItem(g, itemId) {
    if (g.phase !== 'rentReward') return { ok: false, reason: 'phase' };
    if (itemId && g.itemOffer.indexOf(itemId) >= 0) {
      g.items.push(itemId);
      g.log.push('获得物品：' + ITEMS[itemId].name);
    }
    g.itemOffer = [];
    // 交租轮的宝可梦三选一挪到领完道具之后，此时才生成并展示
    g.offer = rollOffer(g);
    g.phase = 'choosing';
    return { ok: true, offer: g.offer };
  }

  function getRent(g) {
    return g.rentIndex < RENT.length ? RENT[g.rentIndex] : null;
  }

  var engine = {
    makeRng: makeRng,
    createGame: createGame,
    rollGrid: rollGrid,
    neighbors: neighbors,
    cellDetail: cellDetail,
    cellGain: cellGain,
    settleGrid: settleGrid,
    applyEvolution: applyEvolution,
    evolveThresholdOf: evolveThresholdOf,
    canEvolve: canEvolve,
    evolve: evolve,
    ensureUidState: ensureUidState,
    rebuildGridUids: rebuildGridUids,
    fillEmptyCell: fillEmptyCell,
    eligibleUidsOf: eligibleUidsOf,
    evoProgressOf: evoProgressOf,
    buildAbilityCtx: buildAbilityCtx,
    rarityWeights: rarityWeights,
    rarityPercent: rarityPercent,
    rollOffer: rollOffer,
    rollItemOffer: rollItemOffer,
    spin: spin,
    choose: choose,
    usePokeBall: usePokeBall,
    useCenterPass: useCenterPass,
    payRent: payRent,
    takeItem: takeItem,
    getRent: getRent,
    clone: clone
  };

  global.PR = global.PR || {};
  global.PR.engine = engine;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
