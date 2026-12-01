/* 端到端测试：真实浏览器点击流程 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 项目根目录按脚本位置推导，换设备无需改路径
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = pathToFileURL(path.join(ROOT, 'index.html')).href;

// Chrome / puppeteer-core 可用环境变量覆盖
const CHROME = process.env.CHROME_PATH || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : '/usr/bin/google-chrome');

async function loadPuppeteer() {
  try { return (await import('puppeteer-core')).default; } catch (e) {}
  const p = process.env.PUPPETEER_PATH;
  if (!p) {
    console.error('未找到 puppeteer-core：请先 `npm i -D puppeteer-core`，或设置 PUPPETEER_PATH 指向其入口文件');
    process.exit(1);
  }
  return (await import(pathToFileURL(p).href)).default;
}

if (!fs.existsSync(CHROME)) {
  console.error('未找到 Chrome：请设置 CHROME_PATH（当前尝试 ' + CHROME + '）');
  process.exit(1);
}

const puppeteer = await loadPuppeteer();

let failures = 0;
function check(c, m) { if (!c) { failures++; console.error('FAIL ' + m); } else console.log('PASS ' + m); }

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});
const errors = [];
function attachPage(p) {
  p.on('pageerror', e => errors.push(String(e)));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
}
let page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
attachPage(page);

await page.goto(URL, { waitUntil: 'networkidle0' });

// file:// 下 page.goto/reload 偶发长时间卡在 loading（导航超时 / context 未就绪）；
// 依次尝试 location.reload() → goto → 关掉旧页面重开，避免环境卡顿被误判成功能失败
async function softReload(readyFn) {
  // 默认判定「init 已跑完」；注入存档的场景会传自定义探针，避免命中重载前的旧页面
  const check = readyFn || (() => {
    const d = document.getElementById('dex-count');
    return !!document.getElementById('hud-progress') && !!d && /\/\d+/.test(d.textContent);
  });
  let lastErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (attempt === 0) await page.evaluate(() => { location.reload(); });
      else if (attempt === 1) await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
      else {
        // 彻底重开页面：文件协议下反复 reload 后 Chrome 偶尔停在 loading 不再恢复
        try { await page.close(); } catch (e) {}
        page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });
        attachPage(page);
        await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 20000 });
      }
    } catch (e) { lastErr = String(e).slice(0, 120); }
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 300));
      try {
        if (await page.evaluate(check)) return;
      } catch (e) { lastErr = String(e).slice(0, 120); }
    }
  }
  let diag = 'unavailable';
  try { diag = JSON.stringify(await page.evaluate(() => ({ rs: document.readyState, url: location.href, has: !!document.getElementById('hud-progress'), title: document.title }))); } catch (e) {}
  throw new Error('reload timeout; lastErr=' + lastErr + '; diag=' + diag);
}

// ---- 新手引导（首次进入，先于故事）----
check(await page.$eval('#tutorial-layer', el => el.style.display) === 'block', '首次进入显示新手引导');
check(await page.$eval('#tutorial-tip', el => el.textContent.includes('转动')), '引导第 1 步讲转动');
// 引导期间页面按钮不可点，避免提前触发转动打乱流程
await page.click('#btn-spin');
check(await page.$eval('#hud-coins', el => el.textContent) === '1', '引导期间点击转动不扣金币');
check(await page.$$eval('#reel .cell.question', els => els.length) === 0, '引导期间点击转动不触发演出');
await page.click('#tut-next');
check(await page.$eval('#tutorial-tip', el => el.textContent.includes('属性克制')), '引导第 2 步讲属性克制');
// 页面尺寸变化后高亮框必须跟随目标
await page.setViewport({ width: 1100, height: 780 });
await new Promise(r => setTimeout(r, 120));
const holeFollows = await page.evaluate(() => {
  const h = document.getElementById('tutorial-hole').getBoundingClientRect();
  const t = document.getElementById('reel').getBoundingClientRect();
  return Math.abs(h.left - (t.left - 8)) < 2 && Math.abs(h.top - (t.top - 8)) < 2
    && Math.abs(h.width - (t.width + 16)) < 2 && Math.abs(h.height - (t.height + 16)) < 2;
});
check(holeFollows, '引导高亮框随页面布局变化实时跟随目标');
await page.setViewport({ width: 1280, height: 900 });
await new Promise(r => setTimeout(r, 120));
await page.click('#tut-next');
check(await page.$eval('#tutorial-tip', el => el.textContent.includes('卡池')), '引导第 3 步讲卡池');
await page.click('#tut-next');
check(await page.$eval('#tutorial-tip', el => el.textContent.includes('收租')), '引导第 4 步讲交租');
await new Promise(r => setTimeout(r, 160)); // 高亮框由 rAF 跟随，等一帧再量几何
// 第 4 步高亮应覆盖整个 HUD 数值模块（金币/房租/剩余转动/进度），而不是单个房租格
const hudHole = await page.evaluate(() => {
  const hole = document.getElementById('tutorial-hole').getBoundingClientRect();
  const items = Array.from(document.querySelectorAll('.hud-item'));
  const left = Math.min(...items.map(e => e.getBoundingClientRect().left));
  const top = Math.min(...items.map(e => e.getBoundingClientRect().top));
  const right = Math.max(...items.map(e => e.getBoundingClientRect().right));
  const bottom = Math.max(...items.map(e => e.getBoundingClientRect().bottom));
  const rent = document.getElementById('hud-rent').getBoundingClientRect();
  const dex = document.getElementById('btn-dex').getBoundingClientRect();
  // 多目标步骤内边距为 6px（与相邻按钮留 2px 空隙），单目标步骤为 8px
  const pad = 6;
  return {
    coversAll: Math.abs(hole.left - (left - pad)) < 2 && Math.abs(hole.top - (top - pad)) < 2
      && Math.abs(hole.right - (right + pad)) < 2 && Math.abs(hole.bottom - (bottom + pad)) < 2,
    widerThanOneCell: hole.width > rent.width * 2,
    excludesDex: hole.right < dex.left
  };
});
check(hudHole.coversAll, '引导第 4 步高亮框覆盖 4 个 HUD 数值格的外接矩形');
check(hudHole.widerThanOneCell, '引导第 4 步高亮不再只框住单个房租格');
check(hudHole.excludesDex, '引导第 4 步高亮不包含右侧图鉴按钮');
await page.click('#tut-next');
check(await page.$eval('#tutorial-tip', el => el.textContent.includes('图鉴')), '引导第 5 步讲图鉴');
await page.click('#tut-next');
check(await page.$eval('#tutorial-layer', el => el.style.display) === 'none', '引导完成后关闭');
const tutorSeen = await page.evaluate(() => localStorage.getItem('poke-rent-tutorial'));
check(tutorSeen === '1', '引导完成标记写入 localStorage');

// ---- 开场故事（首次引导结束后弹出）----
check(await page.$eval('#story-layer', el => el.style.display) === 'flex', '首次引导结束后弹出故事弹窗');
check(await page.$eval('#story-modal', el => el.textContent.includes('火箭队') && el.textContent.includes('7 轮') && el.textContent.includes('6 金') && el.textContent.includes('第 1 轮')),
  '故事弹窗含背景与本轮目标');
await page.click('#m-story-start');
check(await page.$eval('#story-layer', el => el.style.display) === 'none', '故事弹窗可关闭');

// ---- 播放速度设置 ----
check(await page.$$eval('#speed-ctrl .speed-btn', els => els.length) === 4, '速度控件含 x1/x2/x3/跳过 四档');
check(await page.$eval('#speed-ctrl .speed-btn[data-speed="1"]', el => el.classList.contains('active')), '默认 x1');
await page.click('#speed-ctrl .speed-btn[data-speed="3"]');
check(await page.evaluate(() => localStorage.getItem('poke-rent-speed')) === '3', '倍速选择跨局写入 localStorage');
check(await page.$eval('body', el => el.getAttribute('data-speed')) === '3', '倍速同步到 body');
await page.click('#speed-ctrl .speed-btn[data-speed="1"]');

check(await page.$eval('#hud-coins', el => el.textContent) === '1', '初始金币 1');
check(await page.$$eval('#reel .cell', els => els.length) === 20, '20 格网格');
check(await page.$$eval('#pool .pool-chip', els => els.length) === 3, '初始卡池御三家 3 只');
check(await page.$eval('#hud-progress', el => el.textContent) === '1/7', '进度显示 1/7（当前所在轮次）');
check(await page.$eval('#dex-count', el => /3\/50/.test(el.textContent)), '图鉴按钮显示已点亮 3/50');
check(await page.$$eval('#pool .pool-chip .pool-num', els => els.length) === 3, '卡池每种显示 ×N 张数');
check(await page.$$eval('#pool .pool-type', els => els.length === 3 && els.every(el => el.textContent.trim())), '卡池 chip 显示宝可梦属性');

// ---- 规则弹窗 ----
check(await page.$eval('#btn-rules', el => el.textContent.includes('规则')), '顶栏规则按钮存在');
await page.click('#btn-rules');
await page.waitForSelector('#rules-layer', { visible: true });
check(await page.$$eval('.rule', els => els.length) >= 8, '规则页含目标/转动/克制等条目');
check(await page.$eval('#rules-modal', el => el.textContent.includes('属性克制奖励') && el.textContent.includes('基础值 ×2')),
  '规则页写明属性克制奖励规则');
check(await page.$$eval('.type-row', els => els.length) === 12, '规则页含 12 属性克制表');
await page.click('#m-rules-close');
check(await page.$eval('#rules-layer', el => el.style.display) === 'none', '规则弹窗可关闭');

// ---- 图鉴弹窗 ----
await page.click('#btn-dex');
await page.waitForSelector('#dex-layer', { visible: true });
check(await page.$$eval('.dex-card', els => els.length) === 50, '图鉴列出 50 只');
const lockedCount = await page.$$eval('.dex-card.locked', els => els.length);
const dexTotal = await page.evaluate(() => Object.keys(window.PR.data.POKEMON).length);
check(lockedCount === dexTotal - 3, `开局 3 只点亮、${dexTotal - 3} 只未点亮（共 ${dexTotal} 只）`);
await page.click('.dex-card:not(.locked)');
check(await page.$eval('#dex-detail', el => el.textContent.includes('图鉴说明') && el.textContent.includes('基础信息')),
  '图鉴详情含官方说明 + 基础信息');
check(await page.$eval('#dex-detail', el => !el.textContent.includes('每个独立结算')),
  '图鉴详情不再写属性克制奖励规则');
await page.click('#m-dex-close');
check(await page.$eval('#dex-layer', el => el.style.display) === 'none', '图鉴可关闭');

// ---- 点击卡池 chip 进图鉴 ----
await page.click('#pool .pool-chip');
check(await page.$eval('#dex-layer', el => el.style.display) === 'flex', '点击卡池宝可梦打开图鉴');
await page.click('#m-dex-close');

// ---- 第一次转动 ----
await page.click('#btn-spin');
check(await page.$eval('#btn-skip', el => el.style.display !== 'none'), '演出期间显示跳过按钮');
check(await page.$$eval('#reel .cell.question', els => els.length) === 20, '20 格同时变问号');
await page.click('#btn-skip');
await page.waitForSelector('.modal', { visible: true });
check(await page.$eval('#btn-skip', el => el.style.display) === 'none', '跳过后按钮隐藏');
check(await page.$$eval('.choice', els => els.length) === 3, '转后出现 3 选 1');
check(await page.$$eval('.choice .rar', els => els.length) === 3, '三选一显示稀有度标签');
check(await page.$$eval('.choice .prob', els => els.length) === 0, '卡片下不再逐项显示概率');
check(await page.$$eval('.choice .type-pill', els => els.length === 3 && els.every(el => el.textContent.trim())), '三选一卡片显示彩色属性标签');
check(await page.$eval('.prob-bar', el => /普通 [\d.]+%.*非凡 [\d.]+%.*稀有 [\d.]+%/.test(el.textContent)),
  '概率统一显示在弹窗顶部一行');

// 收起选择窗口 → 飞向悬浮按钮 → 悬浮按钮恢复
await page.click('#m-hide');
await page.waitForFunction(() => document.getElementById('modal-layer').style.display === 'none', { timeout: 2000 });
check(await page.$eval('#modal-dock', el => el.style.display) !== 'none', '收起后显示悬浮按钮');
check(await page.$$eval('#reel .cell:not(.empty)', els => els.length) > 0, '收起后上轮结果可见');
await page.click('#modal-dock');
await page.waitForFunction(() => document.getElementById('modal-layer').style.display === 'flex', { timeout: 1000 });
await new Promise(r => setTimeout(r, 420)); // 等展开动画收尾计时器完成，避免干扰随后的收起
check(await page.$eval('#modal-dock', el => el.style.display) === 'none', '展开后悬浮按钮隐藏');

const imgOk = await page.$$eval('#reel .cell img', imgs =>
  imgs.length > 0 && imgs.every(img => img.complete && img.naturalWidth > 0)
);
check(imgOk, '转动后精灵图全部加载成功');

// 点击转盘上的宝可梦进图鉴（先收起选择弹窗，否则弹窗盖住转盘）
await page.click('#m-hide');
await page.waitForFunction(() => document.getElementById('modal-layer').style.display === 'none', { timeout: 2000 });
await page.click('#reel .cell:not(.empty)');
check(await page.$eval('#dex-layer', el => el.style.display) === 'flex', '点击转盘宝可梦打开图鉴');
await page.click('#m-dex-close');
// 重新展开选择弹窗，继续后续流程
await page.click('#modal-dock');
await page.waitForFunction(() => document.getElementById('modal-layer').style.display === 'flex', { timeout: 1000 });
await new Promise(r => setTimeout(r, 420)); // 等展开动画收尾

// 贡献排名
check(await page.$$eval('#rank .rank-row', els => els.length) > 0, '贡献排名有记录');
check(await page.$eval('#rank .rank-head', el => el.textContent.includes('本局累计') && el.textContent.includes('上一转')),
  '贡献排名同时汇总本局与上一转');
check(await page.$$eval('#rank .rank-last', els => els.length > 0 && els.some(el => /上转 \+\d+/.test(el.textContent))),
  '每行显示上一转贡献');
check(await page.$eval('#rank-box', el => !el.open), '排名面板默认折叠');

// 选第一个
const poolBefore = await page.$$eval('#pool .pool-chip', els => els.length);
const chosenName = await page.$eval('.choice .nm', el => el.textContent);
await page.click('.choice');
await new Promise(r => setTimeout(r, 150));
check(await page.$eval('#modal-layer', el => el.style.display) === 'none', '选择后弹窗关闭');
check(await page.$eval('#hud-spins', el => el.textContent) === '4', '剩余转数递减到 4');
const poolAfter = await page.$$eval('#pool .pool-chip', els => els.length);
check(poolAfter >= poolBefore, '卡池不减少（选新符号会增加）');
const gridNames = await page.$$eval('#reel .cell:not(.empty) .nm', els => els.map(e => e.textContent));
check(gridNames.includes(chosenName), `选中的 ${chosenName} 立即填入空格上屏`);
const lit = +(await page.$eval('#dex-count', el => el.textContent).then(t => (t.match(/(\d+)\//) || [])[1]));
check(lit >= 3, `图鉴点亮数 ${lit} >= 3`);

// 第二次转动：完整演出
await page.click('#btn-spin');
await page.waitForFunction(() => document.querySelectorAll('#reel .cell.question').length === 0, { timeout: 3000 });
const seenGain = new Set();
for (let t = 0; t < 45; t++) {
  const texts = await page.$$eval('.float-gain', els => els.map(e => e.textContent));
  texts.forEach(x => seenGain.add(x));
  if (await page.$eval('#modal-layer', el => el.style.display !== 'none')) break;
  await new Promise(r => setTimeout(r, 100));
}
await page.waitForSelector('.modal', { visible: true, timeout: 8000 });
check(seenGain.size > 0, `逐格金币标注出现 ${seenGain.size} 种`);
check([...seenGain].every(x => /^\+\d+/.test(x)), '标注格式为 +数字');
await page.click('.choice');
await new Promise(r => setTimeout(r, 100));

const hasSave = await page.evaluate(() => !!localStorage.getItem('poke-rent-save'));
check(hasSave, 'localStorage 存档写入');

// 注入高金币存档专门测交租流程（开局御三家收益低、租金本次按用户要求未调，
// 真实连转很难在合理步数内攒够首轮房租，与本轮 UI 改动无关）
await page.evaluate(() => {
  localStorage.setItem('poke-rent-save', JSON.stringify({
    saveVersion: 4, seed: 12345, coins: 9999, pool: [1, 4, 7], evolveCount: {}, contrib: {},
    items: [], tokens: { pokeBall: 0, centerPass: 0 }, rentIndex: 0, spinsLeft: 1,
    totalSpins: 0, coffeeUsed: false, postRentOffer: false, phase: 'spinning',
    itemOffer: [], lastGrid: [], lastGain: 0, log: []
  }));
});
await softReload();
if (await page.$eval('#story-layer', el => el.style.display) === 'flex') await page.click('#m-story-start');
check(await page.$eval('#hud-progress', el => el.textContent) === '1/7', '交租前进度 1/7');
await page.click('#btn-spin');
await page.click('#btn-skip');
await page.waitForSelector('#m-pay', { visible: true });
check(await page.$('.choice[data-id]') === null, '交租轮转动后不先弹宝可梦三选一');
await page.click('#m-pay');
await page.waitForSelector('.choice[data-item]', { visible: true });
check(await page.$$eval('.choice[data-item]', els => els.length) === 3, '交租后道具 3 选 1');
check(await page.$$eval('.choice[data-item] .rar', els => els.length) === 3, '道具奖励带稀有度标签');
check(await page.$$eval('.prob-bar', els => els.length) === 1, '道具弹窗顶部统一概率条');
const tk = await page.$eval('#tokens', el => el.textContent);
check(/精灵中心券 ×[2-9]/.test(tk) && /精灵球 ×[1-9]/.test(tk), '交租后发放删除券与刷新球');
check(await page.$eval('#hud-progress', el => el.textContent) === '2/7', '交租一次后进度 2/7');
await page.click('.choice[data-item]');
await page.waitForSelector('.choice[data-id]', { visible: true });
check(await page.$eval('.badge', el => el.textContent.includes('至少非凡')), '交租后的宝可梦三选一在道具之后出现且保留稀有度提升');
await page.click('.choice[data-id]');

// ---- 管理员调试窗口：连点进度 5 次 + 密码 ----
await page.evaluate(() => { window.prompt = () => '1997121'; });
for (let i = 0; i < 5; i++) await page.click('#hud-progress-box');
check(await page.$eval('#debug-layer', el => el.style.display) === 'flex', '连点进度 5 次输入密码后打开调试窗口');
check(await page.$$eval('.debug-cell', els => els.length) === 20, '调试窗口与实战盘面一致（5×4）');
check(await page.$eval('.debug-cell.center', el => !!el), '调试窗口默认有结算目标格');
check(await page.$$eval('.debug-chip', els => els.length) === 50, '调试窗口可选 50 只宝可梦');
check(await page.$eval('.debug-pool-hint', el => el.textContent.includes('删除')), '宝可梦池标注为单格删除区');

const dbgName = i => page.$eval(`.debug-cell[data-i="${i}"] .nm`, el => el.textContent).catch(() => null);
// 真实 DragEvent 序列：dragstart → dragenter → dragover → drop → dragend
const dbgDrag = (fromSel, toSel) => page.evaluate((a, b) => {
  const from = document.querySelector(a), to = document.querySelector(b), dt = new DataTransfer();
  from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
  to.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
  to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
  to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  from.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
}, fromSel, toSel);

// 小火龙放中心格、妙蛙种子放隔壁：结算应逐项列出能力与克制算式
await page.click('.debug-chip[data-id="1"]');
await page.click('.debug-cell[data-i="6"]');
await page.click('.debug-chip[data-id="4"]');
await page.click('.debug-cell.center');
await page.click('#dbg-settle');
const settleTxt = await page.$eval('#debug-result', el => el.textContent);
check(settleTxt.includes('合计') && settleTxt.includes('金'), '调试窗口结算目标格并给出收益');
check(settleTxt.includes('能力 · ') && settleTxt.includes('基础产出'), '结算明细列出能力名与基础产出');
check(settleTxt.includes('克制奖励') && settleTxt.includes('1 + 1×2×1 = 2'), '结算明细写清克制奖励的乘法过程');
check(await page.$$eval('#debug-result .dbg-row', els => els.length) >= 3, '结算明细按项分行展示');

// 拖动：6 号妙蛙种子拖到空格 0＝移动
await page.click('.debug-chip[data-id="1"]'); // 取消之前的选中态
await dbgDrag('.debug-cell[data-i="6"]', '.debug-cell[data-i="0"]');
check((await dbgName(0)) === '妙蛙种子' && (await dbgName(6)) === null, '调试格子支持拖动移动（拖到空格）');
// 拖到占用格＝交换：0(妙蛙种子) ↔ 7(小火龙)
await dbgDrag('.debug-cell[data-i="0"]', '.debug-cell[data-i="7"]');
check((await dbgName(0)) === '小火龙' && (await dbgName(7)) === '妙蛙种子', '拖到占用格交换两只位置');
// 拖回宝可梦池＝只删这一格
await dbgDrag('.debug-cell[data-i="0"]', '.debug-pool');
check((await dbgName(0)) === null && (await dbgName(7)) === '妙蛙种子', '拖回宝可梦池删除单个格子');

// 取消选中后点击左上角，把结算目标切到角落
await page.click('.debug-cell[data-i="0"]');
check(await page.$eval('.debug-cell[data-i="0"]', el => el.classList.contains('center')), '结算目标可自由切到角落');
await page.click('#dbg-settle');
check(await page.$eval('#debug-result', el => el.textContent.includes('第 1 行第 1 列')), '角落目标提示所在行列');
await page.click('#dbg-close');
check(await page.$eval('#debug-layer', el => el.style.display) === 'none', '调试窗口可关闭');

// ---- 多次联动跳动：一条克制=一次跳动，目标格跟着跳 ----
await page.evaluate(() => {
  const E = window.PR.engine;
  const orig = E.spin;
  E.spin = function (g) {
    E.spin = orig;
    const r = orig(g);
    r.grid = new Array(20).fill(null);
    r.grid[1] = 4; r.grid[6] = 7; r.grid[7] = 37; // 杰尼龟被上下两个火邻居夹住
    r.info = r.grid.map((id, i) => ({
      id: id, count: id === 7 ? 2 : 0, types: id === 7 ? ['火'] : [],
      gain: id === 7 ? 4 : (id ? 1 : 0),
      links: id === 7 ? [
        { kind: 'counter', target: 1, type: 'fire', label: '克火' },
        { kind: 'counter', target: 7, type: 'fire', label: '克火' }
      ] : []
    }));
    r.gain = r.info.reduce((s, x) => s + x.gain, 0);
    return r;
  };
});
await page.click('#btn-spin');
await page.waitForFunction(() => document.querySelectorAll('.float-gain').length >= 2, { timeout: 4000 });
check(await page.$$eval('.float-gain', els => els.filter(el => el.textContent.startsWith('+2')).length) >= 2,
  '克制 2 个邻居显示两次 +2，而不是一次 +4');
check(await page.$$eval('.float-link', els => els.length) === 0 && await page.$$eval('.cell.linked', els => els.length) === 0,
  '目标格不显示「被联动」文字或边框标识');
check(await page.$$eval('#reel .cell', els => els.filter(el => el.querySelector('img.bounce')).length) >= 2,
  '源格与被克制的目标格一起跳动');
await page.click('#btn-skip');
await page.waitForSelector('.modal', { visible: true });
await page.click('#m-hide');
await page.waitForFunction(() => document.getElementById('modal-layer').style.display === 'none', { timeout: 2000 });

// ---- 进化：每只独立计数 / 单独进化 / 多只达标提示 / 进化点亮图鉴 ----
// file:// 同一页反复 reload 会与动画计时器竞态，这里改用独立页面 +
// 文档创建前注入存档（单次 goto，不 reload），与后续清档测试完全隔离
let evoPage = null, evoBrowser = null;
async function injectEvoSave(evo, dexIds, cfg) {
  const pool = (cfg && cfg.pool) || [1, 4, 4, 7], uids = ['u1', 'u2', 'u3', 'u4'];
  const lastGrid = new Array(20).fill(null), gridUids = new Array(20).fill(null);
  for (let i = 0; i < pool.length; i++) { lastGrid[i] = pool[i]; gridUids[i] = uids[i]; }
  const save = {
    saveVersion: 7, seed: 4242, coins: 100, pool: pool, uids: uids,
    evoByUid: evo, nextUid: 5, gridUids: gridUids, evolveCount: {},
    contrib: {}, lastContrib: {}, items: [], tokens: { pokeBall: 0, centerPass: 0 },
    rentIndex: 0, spinsLeft: 5, totalSpins: 0, coffeeUsed: false,
    postRentOffer: false, phase: 'spinning', itemOffer: [], lastGrid: lastGrid,
    lastGain: 0, log: []
  };
  if (!evoPage) {
    // 独立 browser：同一 browser 的第二个 page 访问相同 file:// 会被导航阻塞
    evoBrowser = await puppeteer.launch({
      executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-gpu']
    });
    evoPage = await evoBrowser.newPage();
    await evoPage.setViewport({ width: 1280, height: 900 });
    evoPage.on('pageerror', e => errors.push(String(e)));
    evoPage.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await evoPage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise(r => setTimeout(r, 400));
  }
  await evoPage.evaluate((s, d) => {
    localStorage.setItem('poke-rent-tutorial', '1');
    localStorage.setItem('poke-rent-dex', JSON.stringify(d));
    localStorage.setItem('poke-rent-speed', '1');
    localStorage.setItem('poke-rent-save', JSON.stringify(s));
  }, save, dexIds);
  await evoPage.evaluate(() => { location.reload(); });
  // file:// reload 的生命周期事件不可靠，用固定等待 + 轮询确认新页面已读到注入存档
  await new Promise(r => setTimeout(r, 900));
  for (let t = 0; t < 25; t++) {
    let ok = false;
    try {
      ok = await evoPage.evaluate(() => {
        const c = document.getElementById('hud-coins');
        return !!c && c.textContent === '100' && !!document.querySelector('#pool .pool-chip');
      });
    } catch (e) { /* 导航中上下文销毁，继续等 */ }
    if (ok) break;
    await new Promise(r => setTimeout(r, 300));
  }
  if (await evoPage.$eval('#story-layer', el => el.style.display) === 'flex') await evoPage.click('#m-story-start');
}
const readPool = () => evoPage.evaluate(() => JSON.parse(localStorage.getItem('poke-rent-save')).pool);

// 场景 A：只有 1 只小火龙达标
await injectEvoSave({ u1: 0, u2: 4, u3: 0, u4: 0 }, [1, 4, 7]);
check(await evoPage.$$eval('.cell-evo', els => els.length) === 1, '只有达标的那只挂「可进化」标识（按 uid 独立判断）');
check(await evoPage.$$eval('.pool-evo', els => els.length) === 1, '卡池小火龙 chip 出现进化入口');
await evoPage.click('.pool-evo');
await evoPage.waitForSelector('#m-evo-ok', { visible: true });
check(await evoPage.$('#m-evo-batch') === null, '只有 1 只达标时不显示「同时进化」');
check(await evoPage.$eval('#modal', el => el.textContent.includes('只有它')), '单只达标弹窗说明只进化这一只');
const dexBefore = await evoPage.$eval('#dex-count', el => el.textContent);
await evoPage.click('#m-evo-ok');
await new Promise(r => setTimeout(r, 150));
const poolA = await readPool();
check(poolA.filter(x => x === 5).length === 1 && poolA.filter(x => x === 4).length === 1,
  '单独进化：只有 1 只变火恐龙，另一只小火龙保持原样');
check(/4\/50/.test(await evoPage.$eval('#dex-count', el => el.textContent)) && /3\/50/.test(dexBefore),
  `进化后点亮图鉴（${dexBefore} → 4/50）`);
check(await evoPage.evaluate(() => JSON.parse(localStorage.getItem('poke-rent-dex')).includes(5)),
  '进化产生的新形态写入跨局图鉴');

// 场景 B：2 只小火龙都达标 → 提示可同时进化
await injectEvoSave({ u1: 0, u2: 4, u3: 4, u4: 0 }, [1, 4, 7]);
await evoPage.click('.pool-evo');
await evoPage.waitForSelector('#m-evo-batch', { visible: true });
check(await evoPage.$eval('#m-evo-batch', el => el.textContent.includes('2 只')), '多只达标时提示「同时进化这 2 只」');
check(await evoPage.$eval('#modal', el => el.textContent.includes('达标有先后')), '弹窗说明上屏次数各自累计、达标有先后');
await evoPage.click('#m-evo-ok'); // 仍可只进化 1 只
await new Promise(r => setTimeout(r, 150));
const poolB1 = await readPool();
check(poolB1.filter(x => x === 5).length === 1 && poolB1.filter(x => x === 4).length === 1,
  '多只达标时选「只进化这 1 只」仍只变 1 只');

await injectEvoSave({ u1: 0, u2: 4, u3: 4, u4: 0 }, [1, 4, 7]);
await evoPage.click('.pool-evo');
await evoPage.waitForSelector('#m-evo-batch', { visible: true });
await evoPage.click('#m-evo-batch');
await new Promise(r => setTimeout(r, 150));
const poolB2 = await readPool();
check(poolB2.filter(x => x === 5).length === 2 && poolB2.filter(x => x === 4).length === 0,
  '选「同时进化」把 2 只达标的一起变为火恐龙');

// 场景 C：三段进化 —— 二阶妙蛙草达标后，能再进化为三阶妙蛙花
await injectEvoSave({ u1: 0, u2: 4, u3: 0, u4: 0 }, [1, 2, 7], { pool: [1, 2, 2, 7] });
check(await evoPage.$$eval('.cell-evo', els => els.length) === 1, '二阶达标的那只出现「可进化」标识');
await evoPage.click('.pool-evo');
await evoPage.waitForSelector('#m-evo-ok', { visible: true });
check(await evoPage.$eval('#modal', el => el.textContent.includes('妙蛙花')),
  '三段链进化弹窗显示三阶形态（妙蛙花）');
await evoPage.click('#m-evo-ok');
await new Promise(r => setTimeout(r, 150));
const poolC = await readPool();
check(poolC.filter(x => x === 3).length === 1 && poolC.filter(x => x === 2).length === 1,
  '三段进化：1 只二阶变三阶，另一只二阶保持原样');
check(await evoPage.evaluate(() => JSON.parse(localStorage.getItem('poke-rent-dex')).includes(3)),
  '三阶形态写入跨局图鉴');
if (evoBrowser) { try { await evoBrowser.close(); } catch (e) {} }

// ---- 清除所有存档：两次确认，第二次输入「清除」 ----
await page.evaluate(() => { window.confirm = () => true; window.prompt = () => ''; });
await page.click('#btn-clear-save');
check(await page.evaluate(() => localStorage.getItem('poke-rent-save') !== null), '只过第一道确认时不清除');
await page.evaluate(() => { window.prompt = () => '清除'; });
await page.click('#btn-clear-save');
await new Promise(r => setTimeout(r, 1200)); // 等待 location.reload() 完成
const dexReady = () => /3\/50/.test(document.getElementById('dex-count').textContent);
try {
  await page.waitForFunction(dexReady, { timeout: 8000 });
} catch (e) {
  // file:// 下 location.reload() 偶发长时间停在 loading（同 softReload 的已知环境问题），
  // 补一次 goto 兜底后重新轮询，避免把环境卡顿误判成清档失败
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(dexReady, { timeout: 15000 });
}
check(await page.evaluate(() => localStorage.getItem('poke-rent-save') === null), '二次确认后本局存档已清空');
check(await page.evaluate(() => localStorage.getItem('poke-rent-tutorial') === null), '新手引导标记已清空');
check(await page.$eval('#tutorial-layer', el => el.style.display) === 'block', '清档后刷新重新先走新手引导');
check(await page.$eval('#dex-count', el => /3\/50/.test(el.textContent)), '清档后图鉴重新从御三家开始点亮');
// 引导已看过时：每次开局仍有故事，但不再出现引导
await page.evaluate(() => {
  try { localStorage.setItem('poke-rent-tutorial', '1'); } catch (e) {}
  window.__finalNonce = 'pending';
});
await softReload(() => !window.__finalNonce
  && document.getElementById('story-layer')
  && document.getElementById('story-layer').style.display === 'flex');
check(await page.$eval('#story-layer', el => el.style.display) === 'flex', '已看过引导后开局仍显示故事弹窗');
check(await page.$eval('#tutorial-layer', el => el.style.display) === 'none', '已看过引导后不再显示新手引导');

check(errors.length === 0, '无 JS 错误' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
process.exit(failures === 0 ? 0 : 1);
