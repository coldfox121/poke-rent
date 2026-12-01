/* poke-rent 数据层：50 只宝可梦（全部出自初代 151）、12 属性克制、租金曲线、道具定义 */
(function (global) {
  'use strict';

  // 12 属性：旧 6 属性 + 新 6 属性。电/冰的克制面按配平结果调整，其余旧属性不动
  var TYPES = {
    fire:     { name: '火',     color: '#D85A30', beats: ['grass', 'ice'] },
    water:    { name: '水',     color: '#378ADD', beats: ['fire', 'ground'] },
    grass:    { name: '草',     color: '#639922', beats: ['water', 'ground'] },
    electric: { name: '电',     color: '#BA7517', beats: ['water', 'flying'] },
    ground:   { name: '地面',   color: '#993C1D', beats: ['electric', 'fire'] },
    ice:      { name: '冰',     color: '#1D9E75', beats: ['grass', 'flying'] },
    fighting: { name: '格斗',   color: '#C0663A', beats: ['rock', 'ice'] },
    flying:   { name: '飞行',   color: '#7B8FC7', beats: ['fighting', 'bug'] },
    poison:   { name: '毒',     color: '#9B59B6', beats: ['grass', 'bug'] },
    rock:     { name: '岩石',   color: '#A8915C', beats: ['fire', 'bug'] },
    bug:      { name: '虫',     color: '#7FA83C', beats: ['psychic', 'poison'] },
    psychic:  { name: '超能力', color: '#E0608A', beats: ['fighting', 'poison'] }
  };

  // 稀有度：只影响三选一抽取概率与界面标识。档位是每只宝可梦的固有属性，
  // 直接写死在 POKEMON 定义里（依据见下方「档位划定」注释），运行时不做任何计算
  var RARITY = {
    // 原作 1.0x 为 68/30/1.5/0.5（非常稀有）；本作无非常稀有档，0.5 并入普通 → 68.5
    common:   { key: 'common',   name: '普通', color: '#9aa4b1', weight: 68.5 },
    uncommon: { key: 'uncommon', name: '非凡', color: '#3b82f6', weight: 30 },
    rare:     { key: 'rare',     name: '稀有', color: '#a855f7', weight: 1.5 }
  };

  // 50 只 = 12 属性各 4~5 只；9 条三段链 + 3 条二段链 + 17 只单体
  // stage: 1 一阶 / 2 二阶 / 3 三阶；base 随阶段 1 → 3 → 5 递增
  // evolveTo 链式指向下一形态，三阶为 null（引擎 evolve() 天然支持多段）
  var POKEMON = {
    1:   { id: 1,   name: '妙蛙种子', type: 'grass',    base: 1, stage: 1, evolveTo: 2, rarity: 'common' },
    2:   { id: 2,   name: '妙蛙草',   type: 'grass',    base: 3, stage: 2, evolveTo: 3, rarity: 'uncommon' },
    3:   { id: 3,   name: '妙蛙花',   type: 'grass',    base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    43:  { id: 43,  name: '走路草',   type: 'grass',    base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    4:   { id: 4,   name: '小火龙',   type: 'fire',     base: 1, stage: 1, evolveTo: 5, rarity: 'common' },
    5:   { id: 5,   name: '火恐龙',   type: 'fire',     base: 3, stage: 2, evolveTo: 6, rarity: 'uncommon' },
    6:   { id: 6,   name: '喷火龙',   type: 'fire',     base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    37:  { id: 37,  name: '六尾',     type: 'fire',     base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    58:  { id: 58,  name: '卡蒂狗',   type: 'fire',     base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    7:   { id: 7,   name: '杰尼龟',   type: 'water',    base: 1, stage: 1, evolveTo: 8, rarity: 'common' },
    8:   { id: 8,   name: '卡咪龟',   type: 'water',    base: 3, stage: 2, evolveTo: 9, rarity: 'uncommon' },
    9:   { id: 9,   name: '水箭龟',   type: 'water',    base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    54:  { id: 54,  name: '可达鸭',   type: 'water',    base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    60:  { id: 60,  name: '蚊香蝌蚪', type: 'water',    base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    25:  { id: 25,  name: '皮卡丘',   type: 'electric', base: 1, stage: 1, evolveTo: 26, rarity: 'common' },
    26:  { id: 26,  name: '雷丘',     type: 'electric', base: 3, stage: 2, evolveTo: null, rarity: 'uncommon' },
    81:  { id: 81,  name: '小磁怪',   type: 'electric', base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    125: { id: 125, name: '电击兽',   type: 'electric', base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    50:  { id: 50,  name: '地鼠',     type: 'ground',   base: 1, stage: 1, evolveTo: 51, rarity: 'common' },
    51:  { id: 51,  name: '三地鼠',   type: 'ground',   base: 3, stage: 2, evolveTo: null, rarity: 'uncommon' },
    95:  { id: 95,  name: '大岩蛇',   type: 'ground',   base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    27:  { id: 27,  name: '穿山鼠',   type: 'ground',   base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    86:  { id: 86,  name: '小海狮',   type: 'ice',      base: 1, stage: 1, evolveTo: 87, rarity: 'common' },
    87:  { id: 87,  name: '白海狮',   type: 'ice',      base: 3, stage: 2, evolveTo: null, rarity: 'uncommon' },
    131: { id: 131, name: '拉普拉斯', type: 'ice',      base: 1, stage: 1, evolveTo: null, rarity: 'uncommon' },
    144: { id: 144, name: '急冻鸟',   type: 'ice',      base: 1, stage: 1, evolveTo: null, rarity: 'uncommon' },
    66:  { id: 66,  name: '腕力',     type: 'fighting', base: 1, stage: 1, evolveTo: 67, rarity: 'common' },
    67:  { id: 67,  name: '豪力',     type: 'fighting', base: 3, stage: 2, evolveTo: 68, rarity: 'rare' },
    68:  { id: 68,  name: '怪力',     type: 'fighting', base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    106: { id: 106, name: '飞腿郎',   type: 'fighting', base: 1, stage: 1, evolveTo: null, rarity: 'uncommon' },
    16:  { id: 16,  name: '波波',     type: 'flying',   base: 1, stage: 1, evolveTo: 17, rarity: 'common' },
    17:  { id: 17,  name: '比比鸟',   type: 'flying',   base: 3, stage: 2, evolveTo: 18, rarity: 'uncommon' },
    18:  { id: 18,  name: '大比鸟',   type: 'flying',   base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    21:  { id: 21,  name: '烈雀',     type: 'flying',   base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    13:  { id: 13,  name: '独角虫',   type: 'poison',   base: 1, stage: 1, evolveTo: 14, rarity: 'common' },
    14:  { id: 14,  name: '铁壳蛹',   type: 'poison',   base: 3, stage: 2, evolveTo: 15, rarity: 'uncommon' },
    15:  { id: 15,  name: '大针蜂',   type: 'poison',   base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    109: { id: 109, name: '瓦斯弹',   type: 'poison',   base: 1, stage: 1, evolveTo: null, rarity: 'common' },
    74:  { id: 74,  name: '小拳石',   type: 'rock',     base: 1, stage: 1, evolveTo: 75, rarity: 'common' },
    75:  { id: 75,  name: '隆隆石',   type: 'rock',     base: 3, stage: 2, evolveTo: 76, rarity: 'rare' },
    76:  { id: 76,  name: '隆隆岩',   type: 'rock',     base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    140: { id: 140, name: '化石盔',   type: 'rock',     base: 1, stage: 1, evolveTo: null, rarity: 'uncommon' },
    10:  { id: 10,  name: '绿毛虫',   type: 'bug',      base: 1, stage: 1, evolveTo: 11, rarity: 'common' },
    11:  { id: 11,  name: '铁甲蛹',   type: 'bug',      base: 3, stage: 2, evolveTo: 12, rarity: 'uncommon' },
    12:  { id: 12,  name: '巴大蝶',   type: 'bug',      base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    127: { id: 127, name: '凯罗斯',   type: 'bug',      base: 1, stage: 1, evolveTo: null, rarity: 'uncommon' },
    63:  { id: 63,  name: '凯西',     type: 'psychic',  base: 1, stage: 1, evolveTo: 64, rarity: 'common' },
    64:  { id: 64,  name: '勇基拉',   type: 'psychic',  base: 3, stage: 2, evolveTo: 65, rarity: 'uncommon' },
    65:  { id: 65,  name: '胡地',     type: 'psychic',  base: 5, stage: 3, evolveTo: null, rarity: 'rare' },
    96:  { id: 96,  name: '催眠貘',   type: 'psychic',  base: 1, stage: 1, evolveTo: null, rarity: 'common' }
  };

  // 特殊能力：一个属性对应一个独占机制，跨属性零重复（玩家看属性就知道怎么摆）
  // 火·侵略 / 水·抱团 / 草·共生 / 电·孤高 / 地面·掘地 / 冰·冻结
  // 格斗·反击 / 飞行·空袭 / 毒·累积 / 岩石·岩壁 / 虫·拥挤 / 超能力·感应
  // 同一条进化链严格同 kind、只按阶段放大数值（玩家不用重新学机制）
  var ABILITIES = {
    // 草·共生：相邻有人就长，不分属性
    1:   { id: 'sprout',   name: '萌芽',     tag: 'board',       text: '相邻每有 1 只宝可梦 +1 金（最多 +2）。', effects: [{ kind: 'nearbyCountFlat', value: 1, max: 2 }] },
    2:   { id: 'lush',     name: '繁茂',     tag: 'board',       text: '相邻每有 1 只宝可梦 +1 金（最多 +4）。', effects: [{ kind: 'nearbyCountFlat', value: 1, max: 4 }] },
    3:   { id: 'bloom',    name: '盛放',     tag: 'board',       text: '相邻每有 1 只宝可梦 +1 金（最多 +6）。', effects: [{ kind: 'nearbyCountFlat', value: 1, max: 6 }] },
    43:  { id: 'clump',    name: '丛生',     tag: 'board',       text: '相邻每有 1 只宝可梦 +1 金（最多 +3）。', effects: [{ kind: 'nearbyCountFlat', value: 1, max: 3 }] },
    // 火·侵略：克制的邻居越多越猛
    4:   { id: 'flame',    name: '火苗',     tag: 'burst',       text: '每克制 1 个邻居额外 +1 金（最多 +3）。', effects: [{ kind: 'counterFlat', value: 1, max: 3 }] },
    5:   { id: 'blaze',    name: '烈焰',     tag: 'burst',       text: '每克制 1 个邻居额外 +2 金（最多 +6）。', effects: [{ kind: 'counterFlat', value: 2, max: 6 }] },
    6:   { id: 'inferno',  name: '烈焰喷发', tag: 'burst',       text: '每克制 1 个邻居额外 +3 金（最多 +9）。', effects: [{ kind: 'counterFlat', value: 3, max: 9 }] },
    58:  { id: 'charge',   name: '冲锋',     tag: 'burst',       text: '每克制 1 个邻居额外 +2 金（最多 +4）。', effects: [{ kind: 'counterFlat', value: 2, max: 4 }] },
    37:  { id: 'ember',    name: '火种',     tag: 'burst',       text: '每克制 1 个邻居额外 +1 金（最多 +4）。', effects: [{ kind: 'counterFlat', value: 1, max: 4 }] },
    // 水·抱团：相邻同类越多越强
    7:   { id: 'watergun', name: '水枪',     tag: 'board',       text: '相邻每有 1 只水属性宝可梦 +1 金（最多 +2）。', effects: [{ kind: 'nearbyTypeFlat', type: 'water', value: 1, max: 2 }] },
    8:   { id: 'hydro',    name: '水炮',     tag: 'board',       text: '相邻每有 1 只水属性宝可梦 +2 金（最多 +4）。', effects: [{ kind: 'nearbyTypeFlat', type: 'water', value: 2, max: 4 }] },
    9:   { id: 'cannon',   name: '加农水炮', tag: 'board',       text: '相邻每有 1 只水属性宝可梦 +3 金（最多 +6）。', effects: [{ kind: 'nearbyTypeFlat', type: 'water', value: 3, max: 6 }] },
    60:  { id: 'ripple',   name: '涟漪',     tag: 'board',       text: '相邻每有 1 只水属性宝可梦 +2 金（最多 +4）。', effects: [{ kind: 'nearbyTypeFlat', type: 'water', value: 2, max: 4 }] },
    54:  { id: 'daze',     name: '发呆',     tag: 'tradeoff',    text: '自身产出归零，左右相邻格各 +2 金（水系特例）。', effects: [{ kind: 'selfZero' }, { kind: 'neighborFlat', value: 2, scope: 'leftRight' }] },
    // 电·孤高：周围没有可克制的目标才爆发
    25:  { id: 'static',   name: '静电',     tag: 'burst',       text: '没有被任何邻居克制时 +2 金。', effects: [{ kind: 'noCounterFlat', value: 2 }] },
    26:  { id: 'staticPlus', name: '静电·强化', tag: 'burst',     text: '没有被任何邻居克制时 +4 金。', effects: [{ kind: 'noCounterFlat', value: 4 }] },
    125: { id: 'volt',     name: '电击',     tag: 'burst',       text: '没有被任何邻居克制时 +3 金。', effects: [{ kind: 'noCounterFlat', value: 3 }] },
    81:  { id: 'magnet',   name: '磁力',     tag: 'burst',       text: '自身 +1 金；没有被任何邻居克制时额外 +2 金。', effects: [{ kind: 'flat', value: 1 }, { kind: 'noCounterFlat', value: 2 }] },
    // 地面·掘地：只看自己站在哪
    27:  { id: 'burrow',   name: '掘地',     tag: 'position',    text: '在角落 +3 金，在边缘 +1 金，内部不生效。', effects: [{ kind: 'positionFlat', corner: 3, edge: 1, inner: 0 }] },
    50:  { id: 'dig',      name: '打洞',     tag: 'position',    text: '在角落 +2 金，在边缘 +1 金，内部不生效。', effects: [{ kind: 'positionFlat', corner: 2, edge: 1, inner: 0 }] },
    51:  { id: 'tridig',   name: '三重洞',   tag: 'position',    text: '在角落 +4 金，在边缘 +2 金，内部 +1 金。', effects: [{ kind: 'positionFlat', corner: 4, edge: 2, inner: 1 }] },
    95:  { id: 'vein',     name: '地脉',     tag: 'position',    text: '位于底行时 +3 金，其他位置不生效。', effects: [{ kind: 'positionFlat', bottomRow: 3 }] },
    // 冰·冻结：压制被自己克制的邻居
    86:  { id: 'frost',    name: '冰息',     tag: 'control',     text: '被自己克制的邻居本转不产出，自身 +1 金。', effects: [{ kind: 'suppress', value: 1 }] },
    87:  { id: 'extreme',  name: '极寒',     tag: 'control',     text: '被自己克制的邻居本转不产出，自身 +2 金。', effects: [{ kind: 'suppress', value: 2 }] },
    131: { id: 'icebind',  name: '冰封',     tag: 'control',     text: '被自己克制的邻居本转不产出，自身 +2 金。', effects: [{ kind: 'suppress', value: 2 }] },
    144: { id: 'blizzard', name: '暴风雪',   tag: 'control',     text: '被自己克制的邻居本转不产出，自身 +3 金。', effects: [{ kind: 'suppress', value: 3 }] },
    // 格斗·反击：被克制得越多反而越强
    66:  { id: 'strike',   name: '拳击',     tag: 'burst',       text: '每被 1 个邻居克制额外 +1 金（最多 +4）。', effects: [{ kind: 'selfCounterFlat', value: 1, max: 4 }] },
    67:  { id: 'power',    name: '刚力',     tag: 'burst',       text: '每被 1 个邻居克制额外 +2 金（最多 +8）。', effects: [{ kind: 'selfCounterFlat', value: 2, max: 8 }] },
    68:  { id: 'titan',    name: '怪力',     tag: 'burst',       text: '每被 1 个邻居克制额外 +3 金（最多 +12）。', effects: [{ kind: 'selfCounterFlat', value: 3, max: 12 }] },
    106: { id: 'kick',     name: '飞踢',     tag: 'burst',       text: '每被 1 个邻居克制额外 +2 金（最多 +6）。', effects: [{ kind: 'selfCounterFlat', value: 2, max: 6 }] },
    // 飞行·空袭：全场被自己克制的都算，不看相邻
    16:  { id: 'gust',     name: '起风',     tag: 'burst',       text: '全场每有 1 只被自己克制的宝可梦额外 +1 金（最多 +3）。', effects: [{ kind: 'preyFlat', value: 1, max: 3 }] },
    17:  { id: 'wing',     name: '振翅',     tag: 'burst',       text: '全场每有 1 只被自己克制的宝可梦额外 +2 金（最多 +6）。', effects: [{ kind: 'preyFlat', value: 2, max: 6 }] },
    18:  { id: 'soar',     name: '翱翔',     tag: 'burst',       text: '全场每有 1 只被自己克制的宝可梦额外 +3 金（最多 +9）。', effects: [{ kind: 'preyFlat', value: 3, max: 9 }] },
    21:  { id: 'peck',     name: '啄击',     tag: 'burst',       text: '全场每有 1 只被自己克制的宝可梦额外 +1 金（最多 +4）。', effects: [{ kind: 'preyFlat', value: 1, max: 4 }] },
    // 毒·累积：场上毒属性够多才生效
    13:  { id: 'sting',    name: '毒针',     tag: 'environment', text: '场上毒属性达到 3 只时 +3 金。', effects: [{ kind: 'typeCountFlat', type: 'poison', n: 3, value: 3 }] },
    14:  { id: 'cocoon',   name: '毒茧',     tag: 'environment', text: '场上毒属性达到 3 只时 +5 金。', effects: [{ kind: 'typeCountFlat', type: 'poison', n: 3, value: 5 }] },
    15:  { id: 'needle',   name: '双针',     tag: 'environment', text: '场上毒属性达到 3 只时 +7 金。', effects: [{ kind: 'typeCountFlat', type: 'poison', n: 3, value: 7 }] },
    109: { id: 'gas',      name: '瓦斯',     tag: 'environment', text: '场上毒属性达到 2 只时 +4 金。', effects: [{ kind: 'typeCountFlat', type: 'poison', n: 2, value: 4 }] },
    // 岩石·岩壁：给相邻每只加钱，自己不加
    74:  { id: 'stone',    name: '落石',     tag: 'aura',        text: '相邻每有 1 只宝可梦 +1 金（加给它们，自身不加）。', effects: [{ kind: 'auraFlat', value: 1 }] },
    75:  { id: 'boulder',  name: '岩崩',     tag: 'aura',        text: '相邻每有 1 只宝可梦 +2 金（加给它们，自身不加）。', effects: [{ kind: 'auraFlat', value: 2 }] },
    76:  { id: 'quake',    name: '地动',     tag: 'aura',        text: '相邻每有 1 只宝可梦 +3 金（加给它们，自身不加）。', effects: [{ kind: 'auraFlat', value: 3 }] },
    140: { id: 'shell',    name: '甲壳',     tag: 'aura',        text: '相邻每有 1 只宝可梦 +2 金（加给它们，自身不加）。', effects: [{ kind: 'auraFlat', value: 2 }] },
    // 虫·拥挤：相邻挤满才一次性爆发
    10:  { id: 'swarm',    name: '群聚',     tag: 'board',       text: '相邻达到 2 只宝可梦时 +3 金。', effects: [{ kind: 'crowdFlat', n: 2, value: 3 }] },
    11:  { id: 'pupa',     name: '虫蛹',     tag: 'board',       text: '相邻达到 3 只宝可梦时 +6 金。', effects: [{ kind: 'crowdFlat', n: 3, value: 6 }] },
    12:  { id: 'wingbug',  name: '蝶舞',     tag: 'board',       text: '相邻达到 4 只宝可梦时 +9 金。', effects: [{ kind: 'crowdFlat', n: 4, value: 9 }] },
    127: { id: 'horn',     name: '角击',     tag: 'board',       text: '相邻达到 2 只宝可梦时 +5 金。', effects: [{ kind: 'crowdFlat', n: 2, value: 5 }] },
    // 超能力·感应：相邻属性越杂越强
    63:  { id: 'psi',      name: '念力',     tag: 'board',       text: '相邻每有 1 种不同属性额外 +1 金（最多 +3）。', effects: [{ kind: 'nearbyDiversityFlat', value: 1, max: 3 }] },
    64:  { id: 'psycho',   name: '精神强念', tag: 'board',       text: '相邻每有 1 种不同属性额外 +2 金（最多 +6）。', effects: [{ kind: 'nearbyDiversityFlat', value: 2, max: 6 }] },
    65:  { id: 'mind',     name: '心之力',   tag: 'board',       text: '相邻每有 1 种不同属性额外 +3 金（最多 +9）。', effects: [{ kind: 'nearbyDiversityFlat', value: 3, max: 9 }] },
    96:  { id: 'hypno',    name: '催眠',     tag: 'board',       text: '相邻每有 1 种不同属性额外 +2 金（最多 +4）。', effects: [{ kind: 'nearbyDiversityFlat', value: 2, max: 4 }] }
  };
  Object.keys(ABILITIES).forEach(function (id) { if (POKEMON[id]) POKEMON[id].ability = ABILITIES[id]; });

  // 档位划定：仅用于说明「为什么这只属于这一档」与测试校验，运行时不参与任何计算。
  // 潜力分 = S + B + E
  //   S = 各 effect 的物理天花板之和（有 max 取 max，无 max 按 8 邻域估，负面记 0）
  //       其中 suppress 按 ×3 折算（压制让对手整格产出归零，价值高于自身 +1）
  //       auraFlat 按 ×4 折算（平均 4 个邻居受益，自身不加）
  //   B = base（1 / 3 / 5）
  //   E = (stage - 1) * 2（二阶 +2、三阶 +4，保证进化链档位不倒挂）
  // 固定绝对阈值：≤5 分普通 / 6~11 分非凡 / ≥13 分稀有。
  // 阈值是绝对值，不随卡池规模或数值膨胀重算；新增宝可梦按同一阈值定档，已有档位永不漂移。
  // 结果已固化为 POKEMON 里每只的 rarity 字段：common 24 / uncommon 15 / rare 11。
  function effectCap(e) {
    switch (e.kind) {
      case 'nearbyCountFlat': case 'nearbyTypeFlat': case 'counterFlat':
      case 'selfCounterFlat': case 'preyFlat': case 'nearbyDiversityFlat':
        return e.max || 0;
      case 'positionFlat': return Math.max(e.corner || 0, e.edge || 0, e.inner || 0, e.bottomRow || 0);
      case 'neighborFlat': return e.max != null ? e.max : (e.scope === 'leftRight' ? 2 : 8) * (e.value || 0);
      case 'flat': case 'noCounterFlat': case 'typeCountFlat': case 'crowdFlat': return e.value || 0;
      case 'suppress': return 3 * (e.value || 0);
      case 'auraFlat': return 4 * (e.value || 0);
      case 'counterTargetFlat': return 8 * (e.value || 0);
      case 'selfZero': return 0;
      default: return 0;
    }
  }
  function rarityScoreOf(mon) {
    var S = (mon.ability && mon.ability.effects || []).reduce(function (s, e) { return s + effectCap(e); }, 0);
    var B = mon.base;
    var E = ((mon.stage || 1) - 1) * 2;
    return { S: S, B: B, E: E, total: S + B + E };
  }
  function rarityTierOf(score) {
    return score <= 5 ? 'common' : (score <= 11 ? 'uncommon' : 'rare');
  }

  // 租金曲线：7 轮 × 固定 5 转。当前为「临时测试难度」——按用户要求大幅调低，
  // 目的是能顺利测到后段流程；后续做正式平衡时再按模拟重新扫描
  var RENT = [
    { rent: 6,  spins: 5 },
    { rent: 10, spins: 5 },
    { rent: 14, spins: 5 },
    { rent: 18, spins: 5 },
    { rent: 22, spins: 5 },
    { rent: 26, spins: 5 },
    { rent: 30, spins: 5 }
  ];

  // 永久物品：当局生效、不可关闭；stackable=false 的道具已拥有后不再出现
  var ITEMS = {
    coffee:      { id: 'coffee',      name: '提神咖啡',   icon: 'assets/items/coffee.png',      desc: '交不起租时可额外转 2 次（每局一次）', rarity: 'common',   stackable: false },
    contract:    { id: 'contract',    name: '坂木的契约', icon: 'assets/items/contract.png',    desc: '交租时 +6 金币抵消；三选一稀有度倍率 ×1.2（可叠加）', rarity: 'uncommon', stackable: true },
    brokenBall:  { id: 'brokenBall',  name: '破碎的精灵球', icon: 'assets/items/broken-ball.png', desc: '3 选 1 变 2 选 1，每次选择 +2 金', rarity: 'uncommon', stackable: false },
    recycle:     { id: 'recycle',     name: '回收',       icon: 'assets/items/recycle.png',     desc: '每次结算额外 +2 金（可叠加）', rarity: 'common',   stackable: true },
    conveyor:    { id: 'conveyor',    name: '传送带',     icon: 'assets/items/conveyor.png',    desc: '每转后 20 格整体右移一格（可叠加）', rarity: 'common',   stackable: true },
    expShare:    { id: 'expShare',    name: '学习装置',   icon: 'assets/items/exp-share.png',    desc: '每次结算额外 +1 金（可叠加）', rarity: 'common',   stackable: true },
    rareCandy:   { id: 'rareCandy',   name: '神奇糖果',   icon: 'assets/items/rare-candy.png',   desc: '三选一稀有度倍率 ×1.2（可叠加）', rarity: 'rare',     stackable: true },
    luckyEgg:    { id: 'luckyEgg',    name: '幸运蛋',     icon: 'assets/items/lucky-egg.png',    desc: '进化所需上屏次数 -1，最低 2（可叠加）', rarity: 'uncommon', stackable: true }
  };

  // 消耗品：一次性
  var TOKENS = {
    pokeBall:    { id: 'pokeBall',    name: '精灵球',     icon: 'assets/items/poke-ball.png',    desc: '刷新当前的 3 选 1' },
    centerPass:  { id: 'centerPass',  name: '精灵中心券', icon: 'assets/items/center-pass.png',  desc: '移除卡池中 1 个符号' }
  };

  // 规则页 / 新手引导共用：属性克制奖励规则从这里读取，不再写进图鉴详情
  var RULES = [
    { title: '目标', body: '扮演被火箭队逼债的训练家，靠精灵球机赚钱，连续交清 7 轮保护费即通关。每轮固定 5 转，每转消耗 1 金币。' },
    { title: '转动与卡池', body: '点「转动」生成 20 格结果。卡池中每种宝可梦每转各上屏一次、随机铺位；卡池超过 20 只时随机抽 20 只。转完从三选一里挑选宝可梦加入卡池，也可跳过保持卡池干净。' },
    { title: '基础产出', body: '每格若周围 8 邻域（上下左右 + 四斜角，不含首尾环绕）没有自己克制的宝可梦，就产出自身基础值。' },
    { title: '属性克制奖励', body: '每有 1 个被自己克制的邻居（按下方 12 属性克制表），该格就独立再结算一次「基础值 ×2」，多次相加。例：基础 1 的宝可梦有 3 个被克邻居，产出 1 + 1×2×3 = 7 金。行优先结算（第一行左到右，逐行到第四行）。' },
    { title: '进化', body: '同一只宝可梦累计上屏达到 4 次后，格子右下角出现进化标识；点击标识确认后进化为下一形态，最多可进化三段。进化只提升基础产出（1 → 3 → 5）与能力数值，能力类型保持不变；进化后该只重新累计，可继续进化。不确认则保持当前形态，标识持续保留。「幸运蛋」每件让阈值 -1，最低 2。' },
    { title: '稀有度', body: '三选一先抽稀有度档位再抽具体项，档位概率显示在弹窗顶部：普通 68.5% / 非凡 30% / 稀有 1.5%。稀有度是每只宝可梦固定的固有属性，按潜力高低直接定档（越强、越进阶越稀有），不会随卡池变化。第 1 次交租前只出普通，交租 1 次后解锁非凡，2 次后解锁稀有；交租后首次三选一强制非凡以上。' },
    { title: '属性特长', body: '每个属性有一套固定能力方向，看属性就知道怎么摆：火=克制的邻居越多越猛；水=相邻同类越多越强；草=身边有人就长；电=周围没有被克制时才爆发；地面=只看自己站在角/边/内；冰=压制被自己克制的邻居不产出；格斗=被克制得越多反而越强；飞行=全场被自己克制的都算、不看相邻；毒=场上毒属性够多才生效；岩石=给相邻的宝可梦加钱、自己不加；虫=相邻挤满才爆发；超能力=相邻属性越杂越强。' },
    { title: '道具与消耗品', body: '永久物品当局生效、不可关闭，同类效果可叠加；消耗品为精灵球（刷新三选一）与精灵中心券（从卡池移除 1 个符号，吃券的 × 按钮在卡池 chip 上）。每次交租后发放 2 券 + 1 球，并给一次道具 3 选 1。' },
    { title: '图鉴', body: '50 只宝可梦全部出自初代 151，首次进入卡池或进化出新形态即点亮并跨局保留。图鉴展示官方图鉴说明与基础信息（属性、基础收益、进化条件、稀有度）；点击转盘或卡池里的宝可梦可直接跳到对应图鉴条目。' }
  ];

  var CONFIG = {
    cols: 5,
    rows: 4,
    cellCount: 20,
    startCoins: 1,
    spinCost: 1,
    evolveThreshold: 4,
    bonusMultiplier: 2,
    baseOfferCount: 3,
    itemOfferCount: 3,    // 交租后道具 3 选 1
    removalPerRent: 2,    // 每次交租后赠送精灵中心券
    rerollPerRent: 1,     // 每次交租后赠送精灵球
    rentCount: RENT.length,
    rarityBoost: 1.2,     // 坂木的契约 / 神奇糖果每层的稀有度倍率
    saveVersion: 7,       // v7：361 雪童子退役 → 131 拉普拉斯（纯加法迁移）
    cacheVersion: 19
  };

  // 演出时序（毫秒）：集中放置，后续接调速 UI 时只需覆盖这里
  var ANIM = {
    questionDuration: 500, // 20 格同时变问号的停留时长
    revealHold: 500,       // 结果亮出后停留，让玩家看清再开始结算（0.5 秒）
    settleTotal: 3000,     // 逐格结算总时长，按有收益格数均分
    settleMin: 150,        // 单格最短停留（满配时）
    settleMax: 600,        // 单格最长停留（前期格子少时看得清）
    tailDuration: 300      // 收尾展示总收益
  };

  global.PR = global.PR || {};
  global.PR.data = {
    TYPES: TYPES,
    POKEMON: POKEMON,
    RARITY: RARITY,
    RENT: RENT,
    RULES: RULES,
    ITEMS: ITEMS,
    TOKENS: TOKENS,
    CONFIG: CONFIG,
    ANIM: ANIM,
    rarityScoreOf: rarityScoreOf,
    rarityTierOf: rarityTierOf,
    // 起始卡池：御三家 3 只（妙蛙种子 / 小火龙 / 杰尼龟），对齐原作且不让开局过易
    STARTER_POOL: [1, 4, 7]
  };
})(typeof window !== 'undefined' ? window : globalThis);
