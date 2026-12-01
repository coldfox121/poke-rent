/* poke-rent 线上 / 本地静态站资源验收
 * 用法：node tools/live-check.mjs [base-url]
 * 默认 https://poke-rent.pages.dev；本地可传 http://127.0.0.1:8899
 * 只做静态资源与部署标识检查，不改任何线上数据
 */
import http from 'node:http';
import https from 'node:https';

const BASE = process.argv[2] || 'https://poke-rent.pages.dev';
const V = '19';
const IDS = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,21,25,26,27,37,43,
  50,51,54,58,60,63,64,65,66,67,68,74,75,76,81,86,87,95,96,106,109,125,127,131,140,144];

let total = 0, failures = 0;
function check(cond, msg) {
  total++;
  if (!cond) { failures++; console.error('FAIL ' + msg); }
  else console.log('PASS ' + msg);
}

function get(path, redirects) {
  redirects = redirects || 0;
  return new Promise((resolve) => {
    const url = new URL(path, BASE);
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 3) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).href, redirects + 1));
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        ok: res.statusCode >= 200 && res.statusCode < 300,
        type: res.headers['content-type'] || '',
        text: Buffer.concat(chunks).toString('utf8'),
        bytes: Buffer.concat(chunks).length
      }));
    });
    req.setTimeout(20000, () => { req.destroy(); resolve({ status: 0, ok: false, text: '', bytes: 0 }); });
    req.on('error', () => resolve({ status: 0, ok: false, text: '', bytes: 0 }));
  });
}

console.log('验收目标：' + BASE + '  缓存版本 ?v=' + V + '\n');

// ---- 入口页 ----
const index = await get('/');
check(index.ok, '首页可访问 (HTTP ' + index.status + ')');
const vs = index.text.match(/\?v=\d+/g) || [];
check(vs.length === 6 && vs.every(x => x === '?v=' + V),
  'index.html 6 处引用全部为 ?v=' + V + '（实际 ' + [...new Set(vs)].join(',') + '）');
check(index.text.includes('0/50'), '图鉴计数初始占位 0/50');
check(!/0\/18/.test(index.text), '不再残留 0/18 占位');
['style.css', 'js/data.js', 'js/dex-data.js', 'js/engine.js', 'js/ui.js'].forEach(p => {
  check(index.text.includes(p + '?v=' + V), '入口引用 ' + p + '?v=' + V);
});

// ---- 静态资源 ----
const css = await get('/style.css?v=' + V);
check(css.ok && css.bytes > 1000, 'style.css 可访问且非空');
check(css.text.includes('.dex-grid') && css.text.includes('max-height:88vh'), '图鉴网格与弹窗滚动样式已部署');

const js = await get('/js/data.js?v=' + V);
check(js.ok, 'data.js 可访问');
check(js.text.includes('saveVersion: 7'), '存档版本 saveVersion=7（361→131 纯加法迁移）');
check(js.text.includes('cacheVersion: 19'), '缓存版本 cacheVersion=19');
check(js.text.includes('全部出自初代 151') || js.text.includes('初代 151'), '数据层标注初代 151 来源');
['fighting:', 'flying:', 'poison:', 'rock:', 'bug:', 'psychic:'].forEach(k =>
  check(js.text.includes(k), '12 属性含 ' + k.replace(':', '')));
check(/electric:\s*\{[^}]*beats:\s*\['water',\s*'flying'\]/.test(js.text), '电克水+飞行（配平后克制表）');
check(/ice:\s*\{[^}]*beats:\s*\['grass',\s*'flying'\]/.test(js.text), '冰克草+飞行（配平后克制表）');
check(js.text.includes('function rarityTierOf') && js.text.includes('function rarityScoreOf')
  && !js.text.includes('function computeRarity') && !js.text.includes('computeRarity(POKEMON)'),
  '稀有度改为写死常量、不再实时计算（computeRarity 已移除）');
check(js.text.includes('固定绝对阈值') && js.text.includes('≤5 分普通'), '稀有度按固定绝对阈值定档（≤5 / 6~11 / ≥13）');
check(js.text.includes('stage: 3') && js.text.includes('evolveTo: 3'), '三段进化链已部署');
check(js.text.includes("name: '拉普拉斯'") && js.text.includes('id: 131'), '131 拉普拉斯已替换退役宝可梦');
check(!/^\s*361:\s*\{/m.test(js.text) && !/name: '雪童子'/.test(js.text), '数据层不再定义 361 号宝可梦');
check(js.text.includes('50 只 = 12 属性'), '数据层标注 50 只 / 12 属性');
check(js.text.includes('一个属性对应一个独占机制'), '数据层声明「一个属性一个独占机制」');
check(['selfCounterFlat', 'preyFlat', 'crowdFlat', 'nearbyDiversityFlat', 'auraFlat']
  .every(k => js.text.includes("kind: '" + k + "'")), '12 属性方向的新机制全部已部署');
check(js.text.includes("title: '属性特长'"), '规则页新增「属性特长」说明');
check(js.text.includes('稀有度是每只宝可梦固定的固有属性'), '规则页稀有度文案改为固定档位');
check(js.text.includes('最多可进化三段'), '规则页说明三段进化');

const dex = await get('/js/dex-data.js?v=' + V);
check(dex.ok, 'dex-data.js 可访问');
const dexKeys = dex.text.match(/"\d+":\s*"/g) || [];
check(dexKeys.length === 50, '官方图鉴文本 50 条（实际 ' + dexKeys.length + '）');
check(!dex.text.includes('"361"'), '图鉴文本不含退役的 361');
check(dex.text.includes('"131"'), '图鉴文本含 131 拉普拉斯');

const eng = await get('/js/engine.js?v=' + V);
check(eng.ok, 'engine.js 可访问');
check(eng.text.includes('function applyEvolution') && eng.text.includes('function canEvolve'), '每只独立 uid 计数已部署');
check(eng.text.includes('function evolve') && eng.text.includes('to = POKEMON[from].evolveTo'), '链式 evolveTo（三段进化天然支持）已部署');
check(eng.text.includes('function eligibleUidsOf') && eng.text.includes('function evoProgressOf'), '单独/批量进化判定已部署');
check(eng.text.includes('function rarityWeights') && eng.text.includes('function rollOffer'), '稀有度三选一抽取已部署');
check(eng.text.includes('auraFrom') && eng.text.includes('suppressBy'), '单格结算记录光环/压制来源（调试明细用）');
check(eng.text.includes('out.items.push') && eng.text.includes('note ='), '特殊能力逐条产出推导说明');
check(eng.text.includes('parts: parts'), 'cellDetail 返回完整算式分解（纯加法字段）');
check(['selfCounterFlat', 'preyFlat', 'crowdFlat', 'nearbyDiversityFlat', 'auraFlat']
  .every(k => eng.text.includes("eff.kind === '" + k + "'")), '引擎已实现 5 个新能力分支（含 auraFlat 光环）');

const ui = await get('/js/ui.js?v=' + V);
check(ui.ok, 'ui.js 可访问');
check(ui.text.includes('361 雪童子') && ui.text.includes('REPLACE_ID = 131'), 'v7 存档纯加法迁移已部署');
check(ui.text.includes('id === 361 ? 131 : id'), 'v7 图鉴点亮记录迁移已部署');
check(ui.text.includes('lightDex(r.tos || [r.to])'), '进化点亮图鉴已部署');
check(ui.text.includes('m-evo-batch') && ui.text.includes('同时进化这 '), '同时进化入口已部署');
check(ui.text.includes('selAll ? 6 : 8'), '引导高亮与右侧按钮留空隙已部署');
check(ui.text.includes('三段链需展示完整链'), '图鉴进化链展示完整三段');
check(ui.text.includes('Object.keys(POKEMON).length'), '图鉴计数动态取只数');
check(ui.text.includes("POKEMON[mon.evolveTo].base"), '图鉴详情基础值不再写死 3 金');
check(ui.text.includes('Object.keys(TYPES).forEach') && ui.text.includes('t.beats.map'),
  '规则页 12 属性克制表由 TYPES 动态渲染');
check(ui.text.includes('debug-pool-wrap') && ui.text.includes('can-del'), '调试窗口宝可梦池删除区已部署');
check(ui.text.includes('debugDragFrom') && ui.text.includes("kind === 'cell'"), '调试格子拖动移动/交换已部署');
check(ui.text.includes('debugResultHtml') && ui.text.includes('dbg-calc'), '调试结算明细（能力与算式）已部署');

// ---- 50 张精灵图 ----
let spritesOk = 0;
const missing = [];
for (let i = 0; i < IDS.length; i += 10) {
  const batch = IDS.slice(i, i + 10);
  const rs = await Promise.all(batch.map(id => get('/assets/pokemon/' + id + '.png?v=' + V)));
  rs.forEach((r, k) => { if (r.ok && /image\/png/i.test(r.type) && r.bytes > 100) spritesOk++; else missing.push(batch[k]); });
}
check(spritesOk === 50, '50 只精灵图全部可访问 (' + spritesOk + '/50)' + (missing.length ? ' 缺失:' + missing.join(',') : ''));
// Cloudflare Pages 对不存在的路径走 SPA fallback（返回 index.html，HTTP 200 / text/html），
// 因此不能用 HTTP 状态判断是否残留，必须看 content-type 是否为真实 PNG。
const old361 = await get('/assets/pokemon/361.png?v=' + V);
check(!/image\/png/i.test(old361.type), '退役的 361.png 已清理（SPA fallback 返回首页 HTML 不算残留）');

// ---- 在线能力设计页（其它会话新增，验证未被覆盖）----
const design = await get('/ability-design.html');
check(design.ok, '能力设计页可访问 (HTTP ' + design.status + ')');
check(design.text.includes('js/data.js?v=' + V), '能力设计页从数据层动态生成 50 只清单');
check(design.text.includes('var MONS = (function ()'), 'MONS 不再硬编码 18 只');
check(!design.text.includes("name: '雪童子'"), '能力设计页不含退役宝可梦');

if (BASE.includes('pages.dev')) {
  const api = await get('/api/ability-design');
  check(api.ok, 'KV 能力设计接口 /api/ability-design 正常 (HTTP ' + api.status + ')');
  if (api.ok) {
    let payload = null;
    try { payload = JSON.parse(api.text); } catch (e) {}
    check(!!payload && JSON.stringify(payload).length > 20, 'KV 接口返回有效数据（原有想法未被删除）');
  }
}

console.log('\n' + (failures === 0 ? '全部通过' : failures + ' 项失败') + '（共 ' + total + ' 项）');
process.exit(failures === 0 ? 0 : 1);
