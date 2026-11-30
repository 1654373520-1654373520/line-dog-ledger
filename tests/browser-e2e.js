'use strict';

/**
 * 端到端浏览器测试（无第三方依赖）
 * - 启动本地静态服务器
 * - 用 Chrome DevTools Protocol 模拟 390×844 安卓视口
 * - 走真实 UI：设置预算、记账、修改、删除撤销、刷新持久化、统计、设置、
 *   加密导出、真实文件导入预览与合并、离线重载、清空账本
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const Crypto = require('../js/crypto.js');

const ROOT = path.resolve(__dirname, '..');
const ARTIFACTS = path.join(__dirname, 'artifacts');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!CHROME) {
  console.error('找不到 Chrome/Edge。请设置环境变量 CHROME_PATH 指向浏览器可执行文件。');
  process.exit(1);
}
const PORT = 8899;
const DEBUG_PORT = 9455;
// 模拟 GitHub Pages 的项目子路径（https://user.github.io/repo/）
const BASE_PATH = '/line-dog-ledger';
const BASE = `http://127.0.0.1:${PORT}${BASE_PATH}/`;
const PASSWORD = 'xiaogou-2026';
const DOG_FILES = [
  'nav-home-normal.png', 'nav-home-active.png',
  'nav-diary-normal.png', 'nav-diary-active.png',
  'nav-statistics-normal.png', 'nav-statistics-active.png',
  'nav-settings-normal.png', 'nav-settings-active.png',
  'recent-expense.png', 'daily-detail.png', 'category-statistics.png',
  'family-settings.png', 'our-home-1.png', 'our-home-2.png'
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.mkdirSync(ARTIFACTS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, BASE);
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === BASE_PATH) pathname = '/';
        else if (pathname.startsWith(BASE_PATH + '/')) pathname = pathname.slice(BASE_PATH.length);
        if (pathname === '/') pathname = '/index.html';
        const file = path.resolve(ROOT, '.' + pathname);
        if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html')) {
          res.writeHead(403); res.end('Forbidden'); return;
        }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404); res.end('Not found'); return;
        }
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'Service-Worker-Allowed': '/'
        });
        fs.createReadStream(file).pipe(res);
      } catch (err) {
        res.writeHead(500); res.end('Server error');
      }
    });
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

async function waitTarget() {
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const list = await res.json();
      const page = list.find(t => t.type === 'page');
      if (page) return page;
    } catch (_) { /* retry */ }
    await sleep(120);
  }
  throw new Error('Chrome DevTools target 未就绪');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      const desc = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(desc);
    }
    return result.result.value;
  }
  async waitFor(expression, timeout = 8000, interval = 100) {
    const started = Date.now();
    let lastError = null;
    while (Date.now() - started < timeout) {
      try {
        if (await this.eval(expression)) return true;
      } catch (err) { lastError = err; }
      await sleep(interval);
    }
    throw new Error(`等待超时：${expression}${lastError ? ` (${lastError.message})` : ''}`);
  }
  async screenshot(name) {
    const shot = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ARTIFACTS, name), Buffer.from(shot.data, 'base64'));
  }
}

function startChrome(profile) {
  return spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--window-size=390,844',
    'about:blank'
  ], { stdio: 'ignore' });
}

(async () => {
  let server; let chrome; let ws;
  let importPath = null;
  let passed = 0;
  const checks = [];
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'ldl-downloads-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ldl-profile-'));
  const check = async (name, fn) => { await fn(); passed++; checks.push(name); console.log(`  ✓ ${name}`); };

  try {
    server = await startServer();
    chrome = startChrome(profile);
    const target = await waitTarget();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new CDP(ws);
    const exceptions = [];
    const originalHandler = ws.onmessage;
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionThrown') exceptions.push(msg.params);
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow', downloadPath: downloads, eventsEnabled: true
    });
    await cdp.send('Page.navigate', { url: BASE });
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 15000);
    await sleep(500);

    const click = async selector => {
      const ok = await cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true})()`);
      assert.equal(ok, true, `找不到可点击元素 ${selector}`);
      await sleep(160);
    };
    const fill = async (selector, value) => {
      const ok = await cdp.eval(`(()=>{
        const el=document.querySelector(${JSON.stringify(selector)});
        if(!el)return false;
        const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:
          (el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype);
        const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
        if(setter)setter.call(el,${JSON.stringify(value)});else el.value=${JSON.stringify(value)};
        el.dispatchEvent(new Event('input',{bubbles:true}));
        el.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
      })()`);
      assert.equal(ok, true, `找不到输入框 ${selector}`);
      await sleep(70);
    };
    const submit = async selector => {
      const ok = await cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)return false;el.click();return true})()`);
      assert.equal(ok, true, `找不到提交按钮 ${selector}`);
      await sleep(180);
    };
    const dbAll = async store => cdp.eval(`LedgerDB.getAll(${JSON.stringify(store)})`);
    const nav = async hash => {
      await cdp.eval(`location.hash=${JSON.stringify(hash)}`);
      await cdp.waitFor(`document.querySelector('.${hash}') !== null`);
      await sleep(240);
    };
    const modalClosed = () => cdp.waitFor('document.getElementById("modalOverlay").hidden === true');
    const addTransaction = async (amount, date, categoryId, payer, note) => {
      await click('.budget-actions [data-action="add-tx"], [data-action="add-tx"]');
      await cdp.waitFor('document.querySelector("#txForm") !== null');
      await fill('#txAmount', amount);
      await fill('#txNote', note);
      await fill('#txDate', date);
      await fill('#txTime', '12:30');
      await click(`[data-action="pick-category"][data-id="${categoryId}"]`);
      await submit('button[form="txForm"]');
      await modalClosed();
      await sleep(200);
    };
    const screenshotClean = async name => {
      await sleep(3500);
      await cdp.screenshot(name);
    };

    console.log('\n[1] 初始状态与预算设置');
    await check('首页加载且无横向溢出', async () => {
      assert.equal(await cdp.eval('document.documentElement.scrollWidth <= window.innerWidth + 1'), true);
    });
    await check('狗狗插画全部来自本地且成功加载', async () => {
      const info = await cdp.eval(`(() => {
        const imgs = [...document.querySelectorAll('.home-sticker img, .nav-icon img')];
        return {
          count: imgs.length,
          local: imgs.every(img => (img.getAttribute('src') || '').startsWith('assets/dogs/transparent/')),
          loaded: imgs.every(img => img.complete && img.naturalWidth > 0),
          oldSvg: document.querySelectorAll('.dog-pair svg, .budget-status svg.dog, .empty-dog').length
        };
      })()`);
      assert.ok(info.count >= 9, `狗狗图片数量不足：${info.count}`);
      assert.equal(info.local, true, '存在非本地狗狗图片');
      assert.equal(info.loaded, true, '有狗狗图片未成功加载');
      assert.equal(info.oldSvg, 0, '旧狗狗绘制/图片容器仍存在');
    });
    await check('14 张图片齐全且全部被代码引用', async () => {
      const app = fs.readFileSync(path.join(ROOT, 'js', 'app.js'), 'utf8');
      for (const file of DOG_FILES) {
        assert.equal(fs.existsSync(path.join(ROOT, 'assets', 'dogs', 'transparent', file)), true, `缺少图片 ${file}`);
        assert.match(app, new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `图片未接入 ${file}`);
      }
      const statuses = await cdp.eval(`Promise.all(${JSON.stringify(DOG_FILES)}.map(f => fetch('assets/dogs/transparent/' + f).then(r => r.status)))`);
      assert.equal(statuses.every(s => s === 200), true, `图片请求失败：${JSON.stringify(statuses)}`);
      const alpha = await cdp.eval(`Promise.all(${JSON.stringify(DOG_FILES)}.map(async f => {
        const img = new Image();
        img.src = 'assets/dogs/transparent/' + f;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const corner = g.getImageData(0, 0, 1, 1).data[3];
        const center = g.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3];
        return { file: f, corner, center };
      }))`);
      assert.equal(alpha.every(x => x.corner === 0), true, `图片仍有不透明矩形角：${JSON.stringify(alpha.filter(x => x.corner !== 0))}`);
      assert.equal(alpha.every(x => x.center > 0), true, `图片中心没有主体：${JSON.stringify(alpha.filter(x => x.center === 0))}`);
    });
    await click('[data-action="edit-budget"]');
    await cdp.waitFor('document.querySelector("#budgetForm") !== null');
    await check('预算弹窗包含主动存款与起始方式', async () => {
      const text = await cdp.eval('document.querySelector("#budgetForm")?.innerText || ""');
      assert.match(text, /主动存款/);
      assert.match(text, /预算起始方式/);
      assert.match(text, /从月初开始/);
      assert.equal(await cdp.eval('!!document.querySelector("#budgetSavings")'), true);
      assert.equal(await cdp.eval('!!document.querySelector("#budgetCustomStart")'), true);
    });
    await fill('#incomeMe', '6000');
    await fill('#incomePartner', '4000');
    await fill('#incomeOther', '0');
    const fixedItems = [
      ['房租', '1500', '每月房租'],
      ['水电费', '200', '水电'],
      ['交通费', '300', '通勤'],
      ['其他必要支出', '500', '保险等']
    ];
    for (const [name, amount, note] of fixedItems) {
      await fill('#newFixedName', name);
      await fill('#newFixedAmount', amount);
      await fill('#newFixedNote', note);
      await click('[data-action="budget-add-expense"]');
      await cdp.waitFor('document.querySelector("#budgetForm") !== null');
    }
    await submit('button[form="budgetForm"]');
    await modalClosed();
    await sleep(300);
    let plans = await dbAll('plans');
    let expenses = await dbAll('fixedExpenses');
    await check('月度预算写入 IndexedDB', () => {
      assert.equal(plans.length, 1);
      assert.equal(plans[0].incomesCents.me, 600000);
      assert.equal(plans[0].incomesCents.partner, 400000);
      assert.equal(plans[0].savingsCents, 0);
      assert.equal(plans[0].budgetStartMode, 'month');
      assert.equal(plans[0].budgetStartDate, '2026-11-01');
      assert.equal(expenses.filter(e => !e.deletedAt).length, 4);
    });
    const budgetCheck = await cdp.eval(`(async()=>{
      const d=await LedgerDB.loadAll();
      const b=LedgerCore.computeMonth('2026-11',{...d,settings:d.settings},{today:'2026-11-27'});
      return {disposable:b.disposableCents,total:b.totalBudgetCents,base:b.dayList[0].baseCents,days:b.days,todayAvailable:b.todayEntry.availableCents};
    })()`);
    await check('10000−2500=7500，30天每天250', () => {
      assert.equal(budgetCheck.disposable, 750000);
      assert.equal(budgetCheck.total, 750000);
      assert.equal(budgetCheck.days, 30);
      assert.equal(budgetCheck.base, 25000);
    });
    await check('首页显示今日可用/基础/结转', async () => {
      const text = await cdp.eval('document.body.innerText');
      assert.match(text, /今日还能花/);
      assert.match(text, /今日可用/);
      assert.match(text, /今日基础预算/);
      assert.match(text, /昨日结转/);
    });
    await screenshotClean('01-home-budget.png');

    console.log('\n[2] 每日记账与动态结转');
    await addTransaction('180', '2026-11-01', 'cat-food', 'me', '早餐');
    await addTransaction('200', '2026-11-02', 'cat-eatout', 'partner', '午餐');
    await addTransaction('300', '2026-11-03', 'cat-food', 'shared', '晚餐');
    await addTransaction('200', '2026-11-04', 'cat-daily', 'me', '买纸巾');
    let txs = await dbAll('transactions');
    await check('四笔消费通过 UI 写入且无重复', () => {
      assert.equal(txs.filter(t => !t.deletedAt).length, 4);
      assert.equal(new Set(txs.map(t => t.id)).size, 4);
      assert.equal(txs.every(t => t.payer === null), true);
    });
    const carry = await cdp.eval(`(async()=>{
      const d=await LedgerDB.loadAll();
      const b=LedgerCore.computeMonth('2026-11',{...d,settings:d.settings},{today:'2026-11-27'});
      return b.dayList.slice(0,4).map(x=>({day:x.day,available:x.availableCents,spent:x.spentCents,carry:x.carryOutCents}));
    })()`);
    await check('逐日结转 320/370/320 与余 70/120 正确', () => {
      assert.equal(carry[0].carry, 7000);
      assert.equal(carry[1].available, 32000);
      assert.equal(carry[1].carry, 12000);
      assert.equal(carry[2].available, 37000);
      assert.equal(carry[2].carry, 7000);
      assert.equal(carry[3].available, 32000);
      assert.equal(carry[3].carry, 12000);
    });
    await nav('daily');
    await fill('#dayDatePicker', '2026-11-01');
    await cdp.waitFor('document.querySelector(".date-main b")?.textContent.includes("11月1日")');
    await check('每日页显示当天预算、支出、结转', async () => {
      const text = await cdp.eval('document.querySelector(".daily")?.innerText || ""');
      assert.match(text, /当天基础预算/);
      assert.match(text, /前日结转/);
      assert.match(text, /当天可用/);
      assert.match(text, /¥180\.00/);
    });
    await screenshotClean('02-daily.png');
    await click('[data-action="add-tx"]');
    await cdp.waitFor('document.querySelector("#txForm") !== null');
    await check('记账弹窗已删除付款人选择', async () => {
      const info = await cdp.eval(`({
        segment: !!document.querySelector('[data-role="payer-segment"]'),
        text: document.querySelector('#txForm')?.innerText || ''
      })`);
      assert.equal(info.segment, false);
      assert.equal(info.text.includes('谁付的钱'), false);
    });
    await click('[data-action="close-modal"]');
    await modalClosed();

    console.log('\n[3] 修改历史消费、删除与撤销');
    await click('.day-list-card .tx-row');
    await cdp.waitFor('document.querySelector("#txForm") !== null');
    await fill('#txAmount', '200');
    await submit('button[form="txForm"]');
    await modalClosed();
    await sleep(250);
    const afterEdit = await cdp.eval(`(async()=>{
      const d=await LedgerDB.loadAll();
      const live=d.transactions.filter(t=>!t.deletedAt);
      const b=LedgerCore.computeMonth('2026-11',{...d,settings:d.settings},{today:'2026-11-27'});
      return {count:live.length,amount:live.find(t=>t.date==='2026-11-01').amountCents,day2:b.dayList[1].availableCents};
    })()`);
    await check('修改旧记录后不新增记录且后续预算重算', () => {
      assert.equal(afterEdit.count, 4);
      assert.equal(afterEdit.amount, 20000);
      assert.equal(afterEdit.day2, 30000);
    });
    await click('.day-list-card .tx-row');
    await cdp.waitFor('document.querySelector("#txForm") !== null');
    await click('[data-action="delete-tx"]');
    await cdp.waitFor('document.querySelector("[data-action=\\"confirm-action\\"]") !== null');
    await click('[data-action="confirm-action"]');
    await modalClosed();
    await sleep(250);
    const deleted = await dbAll('transactions');
    await check('删除写入 tombstone，不物理丢失', () => {
      assert.equal(deleted.find(t => t.date === '2026-11-01').deletedAt !== null, true);
    });
    await cdp.waitFor('document.querySelector(".toast .t-action") !== null');
    await click('.toast .t-action');
    await sleep(400);
    const restored = await dbAll('transactions');
    await check('提示条撤销删除，记录恢复', () => {
      assert.equal(restored.find(t => t.date === '2026-11-01').deletedAt, null);
    });

    console.log('\n[4] 刷新持久化与离线');
    await nav('home');
    await screenshotClean('03-home-with-data.png');
    await click('[data-action="open-budget-history"]');
    await cdp.waitFor('document.querySelector("#modalTitle")?.textContent.includes("每日预算轨迹")');
    await check('每日预算轨迹可查看整月 30 天', async () => {
      const info = await cdp.eval(`({
        rows: document.querySelectorAll('.budget-history-row').length,
        text: document.querySelector('#modalBox')?.innerText || ''
      })`);
      assert.equal(info.rows, 30);
      assert.match(info.text, /每日预算轨迹/);
      assert.match(info.text, /结转/);
    });
    await click('[data-action="close-modal"]');
    await modalClosed();
    const countBeforeReload = (await dbAll('transactions')).filter(t => !t.deletedAt).length;
    await cdp.send('Page.reload', { ignoreCache: false });
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 12000);
    await sleep(500);
    const countAfterReload = (await dbAll('transactions')).filter(t => !t.deletedAt).length;
    await check('刷新网页后账本仍存在', () => assert.equal(countAfterReload, countBeforeReload));
    await cdp.send('Page.navigate', { url: 'about:blank' });
    await sleep(350);
    await cdp.send('Page.navigate', { url: BASE });
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 12000);
    await sleep(500);
    const countAfterReopen = (await dbAll('transactions')).filter(t => !t.deletedAt).length;
    await check('离开页面后重新打开，IndexedDB 账本仍在', () => assert.equal(countAfterReopen, countBeforeReload));
    const swReady = await cdp.eval(`Promise.race([
      navigator.serviceWorker.ready.then(()=>true),
      new Promise(resolve=>setTimeout(()=>resolve(false),8000))
    ])`);
    assert.equal(swReady, true, 'Service Worker 未在 8 秒内就绪');
    await sleep(800);
    const swActive = await cdp.eval('!!navigator.serviceWorker.controller');
    if (!swActive) {
      await cdp.send('Page.reload');
      await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 12000);
      await sleep(500);
    }
    const manifestInfo = await cdp.send('Page.getAppManifest');
    const installability = await cdp.send('Page.getInstallabilityErrors').catch(() => ({ installabilityErrors: [] }));
    console.log('  manifest errors:', JSON.stringify(manifestInfo.errors || []));
    console.log('  installability errors:', JSON.stringify(installability.installabilityErrors || []));
    await check('PWA manifest 可解析且位于项目子路径', async () => {
      assert.equal(manifestInfo.errors?.length || 0, 0);
      assert.ok(manifestInfo.url.includes('/line-dog-ledger/manifest.webmanifest'));
      assert.ok(manifestInfo.data);
      assert.equal(installability.installabilityErrors?.length || 0, 0,
        `PWA 安装性错误：${JSON.stringify(installability.installabilityErrors || [])}`);
    });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
    });
    await cdp.send('Page.reload');
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 12000);
    await sleep(500);
    await check('断网后由 Service Worker 离线启动', async () => {
      const text = await cdp.eval('document.body.innerText');
      assert.match(text, /每日记账/);
    });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
    await sleep(300);

    console.log('\n[5] 月度统计与图表');
    await nav('stats');
    await check('累计总存款卡片与逐月记录', async () => {
      const info = await cdp.eval(`({
        total: document.querySelector('.cumulative-value')?.textContent || '',
        parts: [...document.querySelectorAll('.cumulative-split b')].map(x => x.textContent),
        rows: [...document.querySelectorAll('.savings-row')].map(x => x.innerText),
        dog: document.querySelector('.cumulative-dog')?.naturalWidth || 0,
        hasTitle: document.body.innerText.includes('累计总存款')
      })`);
      assert.equal(info.hasTitle, true);
      assert.equal(info.total, '¥6,600.00');
      assert.deepEqual(info.parts, ['¥6,600.00', '¥0.00']);
      assert.equal(info.rows.length, 1);
      assert.match(info.rows[0], /2026年11月/);
      assert.match(info.rows[0], /¥6,600\.00/);
      assert.ok(info.dog > 0);
    });
    await check('统计页环形图与百分比渲染', async () => {
      const info = await cdp.eval(`({
        segments: document.querySelectorAll('.donut-segment').length,
        total: document.querySelector('.donut-center .v')?.textContent,
        legend: Array.from(document.querySelectorAll('.legend-item')).map(x=>x.innerText),
        overflow: document.documentElement.scrollWidth <= window.innerWidth + 1
      })`);
      assert.equal(info.segments, 3);
      assert.equal(info.total, '¥900.00');
      assert.equal(info.overflow, true);
    });
    await check('月度收入/支出/存款/主动存款存在', async () => {
      const text = await cdp.eval('document.querySelector(".stats")?.innerText || ""');
      assert.match(text, /家庭总收入/);
      assert.match(text, /主动存款/);
      assert.match(text, /必要固定支出/);
      assert.match(text, /所选月份实际存款/);
      assert.match(text, /¥10,000\.00/);
      assert.match(text, /¥2,500\.00/);
      assert.match(text, /¥900\.00/);
      assert.match(text, /¥6,600\.00/);
      assert.match(text, /主动存款 ¥0\.00 \+ 可支配剩余 ¥6,600\.00/);
    });
    await check('新记录不再显示历史付款人区块', async () => {
      const exists = await cdp.eval('document.body.innerText.includes("历史付款人统计")');
      assert.equal(exists, false);
    });
    await screenshotClean('04-stats.png');
    await cdp.eval('window.scrollTo(0, 680)');
    await sleep(350);
    await cdp.screenshot('04b-stats-lower.png');
    await cdp.eval('window.scrollTo(0, 0)');
    await sleep(200);
    await click('.legend-item');
    await cdp.waitFor('document.querySelector("#modalTitle")?.textContent.includes("明细")');
    await check('点击分类可打开消费明细', async () => {
      const text = await cdp.eval('document.querySelector("#modalBox")?.innerText || ""');
      assert.match(text, /明细/);
    });
    await click('[data-action="close-modal"]');
    await modalClosed();

    console.log('\n[6] 家庭设置');
    await nav('settings');
    await fill('#familyName', '小狗之家');
    await fill('#meName', '阿白');
    await fill('#partnerName', '小棕');
    await submit('form[data-form="profile"] button[type="submit"]');
    await sleep(350);
    let settingsRows = await dbAll('settings');
    await check('家庭名称和昵称保存到 IndexedDB', () => {
      assert.equal(settingsRows[0].familyName, '小狗之家');
      assert.equal(settingsRows[0].meName, '阿白');
      assert.equal(settingsRows[0].partnerName, '小棕');
    });
    await click('[data-action="set-theme"][data-theme="sakura"]');
    await sleep(250);
    await check('主题切换生效并保存在本机 UI 设置', async () => {
      assert.equal(await cdp.eval('document.documentElement.dataset.theme'), 'sakura');
      assert.equal(await cdp.eval('localStorage.getItem("line-dog-ledger-theme")'), 'sakura');
    });
    await click('[data-action="add-category"]');
    await cdp.waitFor('document.querySelector("#categoryForm") !== null');
    await fill('#catName', '宠物');
    await fill('#catEmoji', '🧸');
    await submit('button[form="categoryForm"]');
    await modalClosed();
    await sleep(300);
    const categories = await dbAll('categories');
    await check('自定义消费分类新增成功', () => {
      assert.ok(categories.find(c => c.name === '宠物' && !c.archived));
    });
    await screenshotClean('05-settings.png');
    await cdp.eval('window.scrollTo(0, 650)');
    await sleep(350);
    await cdp.screenshot('05b-settings-lower.png');
    await cdp.eval('window.scrollTo(0, 0)');
    await sleep(200);

    console.log('\n[7] 响应式适配');
    for (const width of [320, 390, 430]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width, height: 844, deviceScaleFactor: 2, mobile: true,
        screenOrientation: { type: 'portraitPrimary', angle: 0 }
      });
      for (const view of ['home', 'daily', 'stats', 'settings']) {
        await nav(view);
        const overflow = await cdp.eval('document.documentElement.scrollWidth - window.innerWidth');
        assert.ok(overflow <= 1, `${width}px ${view} 横向溢出 ${overflow}px`);
      }
    }
    await check('320 / 390 / 430px 四个页面均无横向溢出', () => {});
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 320, height: 844, deviceScaleFactor: 2, mobile: true,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });
    await nav('home');
    await sleep(300);
    await cdp.screenshot('07-home-320.png');
    await nav('stats');
    await sleep(300);
    await cdp.screenshot('07-stats-320.png');
    await nav('home');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });
    await nav('settings');

    await nav('home');
    await cdp.eval(`document.querySelector('.nav-item[data-nav="stats"]').click()`);
    await sleep(90);
    await check('底部导航点击播放独立小狗动画', async () => {
      const info = await cdp.eval(`(() => {
        const item = document.querySelector('.nav-item[data-nav="stats"]');
        const img = item?.querySelector('.nav-img--active');
        const normal = item?.querySelector('.nav-img--normal');
        return {
          active: !!item?.classList.contains('is-active'),
          playing: !!item?.classList.contains('is-playing'),
          local: (img?.getAttribute('src') || '').startsWith('assets/dogs/transparent/'),
          loaded: !!img && img.complete && img.naturalWidth > 0,
          activeShown: !!img && getComputedStyle(img).display !== 'none',
          normalHidden: !!normal && getComputedStyle(normal).display === 'none'
        };
      })()`);
      assert.equal(info.active, true);
      assert.equal(info.playing, true);
      assert.equal(info.local, true);
      assert.equal(info.loaded, true);
      assert.equal(info.activeShown, true);
      assert.equal(info.normalHidden, true);
    });
    await nav('home');
    await nav('settings');

    console.log('\n[8] 加密导出与导入合并');
    await click('[data-action="open-export"][data-scope="all"]');
    await cdp.waitFor('document.querySelector("#exportForm") !== null');
    await fill('#exportPwd', PASSWORD);
    await fill('#exportPwd2', PASSWORD);
    await submit('button[form="exportForm"]');
    await modalClosed();
    let exportFile = null;
    for (let i = 0; i < 80; i++) {
      const files = fs.readdirSync(downloads).filter(f => f.endsWith('.json'));
      if (files.length) {
        const candidate = path.join(downloads, files[0]);
        const stat = fs.statSync(candidate);
        if (stat.size > 100) { exportFile = candidate; break; }
      }
      await sleep(150);
    }
    await check('UI 导出生成加密 JSON 文件', async () => {
      assert.ok(exportFile, '未找到下载文件');
      const envelope = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
      assert.equal(envelope.format, Crypto.ENCRYPTED_FORMAT);
      assert.equal(envelope.cipher.name, 'AES-GCM');
      const raw = JSON.stringify(envelope);
      assert.ok(!raw.includes('早餐'));
      assert.ok(!raw.includes('小狗之家'));
    });
    const envelope = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
    const decrypted = await Crypto.decryptData(envelope, PASSWORD);
    await check('导出文件解密后数据完整', () => {
      assert.equal(decrypted.format, C.APP_FORMAT);
      assert.equal(decrypted.data.transactions.filter(t => !t.deletedAt).length, 4);
      assert.equal(decrypted.data.settings.familyName, '小狗之家');
    });

    const external = C.clone(decrypted);
    const nowIso = new Date().toISOString();
    external.data.transactions.push(C.normalizeTransaction({
      id: 'e2e-external-1',
      date: '2026-11-26',
      time: '15:20',
      amountCents: 1234,
      categoryId: 'cat-milktea',
      categoryName: '奶茶',
      payer: 'partner',
      note: '另一部手机的奶茶',
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: 'device-other',
      deletedAt: null
    }));
    const externalEnvelope = await Crypto.encryptData(external, PASSWORD);
    importPath = path.join(os.tmpdir(), `ldl-import-${Date.now()}.json`);
    fs.writeFileSync(importPath, JSON.stringify(externalEnvelope, null, 2));
    const importText = fs.readFileSync(importPath, 'utf8');

    const importFile = async () => {
      await click('[data-action="open-import"]');
      await cdp.waitFor('document.querySelector("input[type=file]") !== null');
      const setFile = await cdp.eval(`(()=>{
        const input=document.querySelector('input[type=file]');
        if(!input)return false;
        const file=new File([${JSON.stringify(importText)}],'another-phone.json',{type:'application/json'});
        const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;
        input.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
      })()`);
      assert.equal(setFile, true);
      await cdp.waitFor('document.querySelector("#importPwdForm") !== null', 8000);
      await fill('#importPwd', PASSWORD);
      await submit('button[form="importPwdForm"]');
      await cdp.waitFor('document.querySelector("#modalTitle")?.textContent.includes("合并前预览")', 12000);
    };

    await importFile();
    await check('加密文件导入先显示同步预览', async () => {
      const text = await cdp.eval('document.querySelector("#modalBox")?.innerText || ""');
      assert.match(text, /合并前预览/);
      assert.match(text, /新增/);
      assert.match(text, /不会覆盖/);
    });
    await click('[data-action="apply-import"]');
    await modalClosed();
    await sleep(400);
    let afterImport = await dbAll('transactions');
    await check('导入合并新增另一设备记录，不覆盖本地', () => {
      assert.equal(afterImport.filter(t => !t.deletedAt).length, 5);
      assert.ok(afterImport.find(t => t.id === 'e2e-external-1'));
      assert.ok(afterImport.find(t => t.note === '买纸巾'));
    });

    await importFile();
    await check('重复导入预览显示无新增', async () => {
      const text = await cdp.eval('document.querySelector("#modalBox")?.innerText || ""');
      assert.match(text, /0[\s\S]*新增/);
    });
    await click('[data-action="close-modal"]');
    await modalClosed();
    afterImport = await dbAll('transactions');
    await check('重复导入不会重复记账', () => {
      assert.equal(afterImport.filter(t => !t.deletedAt).length, 5);
      assert.equal(afterImport.filter(t => t.id === 'e2e-external-1').length, 1);
    });

    console.log('\n[9] 搜索、筛选、月份切换与安全设置');
    await nav('daily');
    await fill('#dayDatePicker', '2026-11-26');
    await cdp.waitFor('document.querySelector(".date-main b")?.textContent.includes("11月26日")');
    await fill('select[data-filter="category"]', 'cat-milktea');
    await check('分类筛选生效', async () => {
      const text = await cdp.eval('document.querySelector(".day-list-card")?.innerText || ""');
      assert.match(text, /另一部手机的奶茶/);
    });
    await click('[data-action="open-search"]');
    await cdp.waitFor('document.querySelector("#historySearch") !== null');
    await fill('#historySearch', '奶茶');
    await sleep(250);
    await check('历史消费搜索命中备注', async () => {
      const text = await cdp.eval('document.querySelector("#searchResults")?.innerText || ""');
      assert.match(text, /另一部手机的奶茶/);
    });
    await click('[data-action="close-modal"]');
    await modalClosed();
    await nav('stats');
    await click('[data-action="stats-prev"]');
    await sleep(300);
    await check('统计页可切换历史月份', async () => {
      const text = await cdp.eval('document.querySelector(".month-label b")?.textContent || ""');
      assert.match(text, /2026年10月/);
    });
    await check('切换月份后累计总存款保持全量', async () => {
      const info = await cdp.eval(`({
        total: document.querySelector('.cumulative-value')?.textContent || '',
        month: document.querySelector('.month-label b')?.textContent || ''
      })`);
      assert.match(info.month, /2026年10月/);
      assert.equal(info.total, '¥6,587.66');
    });
    await click('[data-action="stats-next"]');
    await nav('settings');
    await click('input[data-setting="carry"]');
    await sleep(450);
    let carrySettings = (await dbAll('settings'))[0];
    await check('月末结余结转开关可保存', () => assert.equal(carrySettings.carryOverMonthEnd, true));
    await click('input[data-setting="carry"]');
    await sleep(450);
    await click('[data-action="password-settings"]');
    await cdp.waitFor('document.querySelector("#passwordForm") !== null');
    await fill('#shareHint', '第一次约会那天');
    await fill('#sessionPwd', 'abc123456');
    await submit('button[form="passwordForm"]');
    await modalClosed();
    await sleep(300);
    const secureSettings = (await dbAll('settings'))[0];
    await check('共享密码提示保存，密码明文不写入数据库', async () => {
      assert.equal(secureSettings.sharePasswordHint, '第一次约会那天');
      assert.equal(JSON.stringify(secureSettings).includes('abc123456'), false);
    });
    await nav('daily');
    await click('[data-action="add-tx"]');
    await cdp.waitFor('document.querySelector("#txForm") !== null');
    await sleep(500);
    await cdp.screenshot('06-add-transaction.png');
    await click('[data-action="close-modal"]');
    await modalClosed();

    console.log('\n[10] 主动存款与自定义预算起始日');
    await nav('settings');
    await click('[data-action="open-budget"]');
    await cdp.waitFor('document.querySelector("#budgetForm") !== null');
    await fill('#budgetSavings', '2000');
    await click('input[name="budgetStartMode"][value="custom"]');
    await cdp.waitFor('document.querySelector("#budgetCustomStart") && !document.querySelector("#budgetCustomStart").hidden');
    await fill('#budgetStartDate', '2026-11-27');
    await sleep(200);
    await check('预算预览按 4 天分配为每日 1375', async () => {
      const text = await cdp.eval('document.querySelector("#budgetDailyPreview")?.textContent || ""');
      assert.match(text, /1,375\.00/);
      assert.match(text, /4 天/);
    });
    await sleep(3400);
    await cdp.screenshot('06b-budget-active-start.png');
    await submit('button[form="budgetForm"]');
    await modalClosed();
    await sleep(350);
    const plansAfter = await dbAll('plans');
    await check('主动存款和起始日保存到同一条月度计划', () => {
      assert.equal(plansAfter.length, 1);
      assert.equal(plansAfter[0].savingsCents, 200000);
      assert.equal(plansAfter[0].incomesCents.me, 600000);
      assert.equal(plansAfter[0].budgetStartMode, 'custom');
      assert.equal(plansAfter[0].budgetStartDate, '2026-11-27');
    });
    await nav('home');
    await sleep(400);
    await check('首页同步主动存款与起始日预算', async () => {
      const text = await cdp.eval('document.querySelector(".home")?.innerText || ""');
      assert.match(text, /今日基础预算[\s\S]*¥1,375\.00/);
      assert.match(text, /每日预算从 11月27日 开始，共 4 天/);
      assert.match(text, /主动存款[\s\S]*¥2,000\.00/);
      assert.match(text, /本月存款[\s\S]*¥6,587\.66/);
    });
    await screenshotClean('08-home-active-start.png');
    await nav('stats');
    await sleep(400);
    await check('统计页同步主动存款与本月存款 6587.66', async () => {
      const text = await cdp.eval('document.querySelector(".stats")?.innerText || ""');
      assert.match(text, /主动存款 ¥2,000\.00 \+ 可支配剩余 ¥4,587\.66/);
      assert.match(text, /¥6,587\.66/);
      assert.match(text, /本月日常消费[\s\S]*¥912\.34/);
      assert.match(text, /历史付款人统计/);
      assert.match(text, /未指定/);
    });
    await check('累计总存款在主动存款重分配后保持正确', async () => {
      const info = await cdp.eval(`({
        total: document.querySelector('.cumulative-value')?.textContent || '',
        current: document.querySelector('.cumulative-split b')?.textContent || '',
        rows: [...document.querySelectorAll('.savings-row')].map(x => x.innerText)
      })`);
      assert.equal(info.total, '¥6,587.66');
      assert.equal(info.current, '¥6,587.66');
      assert.equal(info.rows.length, 1);
      assert.match(info.rows[0], /2026年11月/);
      assert.match(info.rows[0], /主动存款 ¥2,000\.00 \+ 可支配剩余 ¥4,587\.66/);
    });
    await screenshotClean('08-stats-active-start.png');
    await cdp.send('Page.reload');
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 12000);
    await nav('stats');
    await sleep(400);
    await check('刷新后累计总存款仍正确', async () => {
      assert.equal(await cdp.eval('document.querySelector(".cumulative-value")?.textContent'), '¥6,587.66');
      assert.equal(await cdp.eval('document.querySelectorAll(".savings-row").length'), 1);
    });

    console.log('\n[11] 清空账本二次确认');
    await nav('settings');
    await click('[data-action="open-clear"]');
    await click('[data-action="clear-step-two"]');
    await cdp.waitFor('document.querySelector("#clearForm") !== null');
    await fill('#clearConfirm', '清空');
    await submit('button[form="clearForm"]');
    await modalClosed();
    await sleep(350);
    const clearCounts = await cdp.eval(`(async()=>({
      tx:(await LedgerDB.getAll('transactions')).length,
      plans:(await LedgerDB.getAll('plans')).length,
      expenses:(await LedgerDB.getAll('fixedExpenses')).length,
      categories:(await LedgerDB.getAll('categories')).length
    }))()`);
    await check('二次确认后清空消费和预算，保留分类设置', () => {
      assert.equal(clearCounts.tx, 0);
      assert.equal(clearCounts.plans, 0);
      assert.equal(clearCounts.expenses, 0);
      assert.ok(clearCounts.categories >= 10);
    });

    if (exceptions.length) {
      console.error('\n浏览器未捕获异常：');
      for (const ex of exceptions) console.error(ex.exceptionDetails?.text, ex.exceptionDetails?.exception?.description);
      throw new Error(`浏览器出现 ${exceptions.length} 个未捕获异常`);
    }

    console.log(`\n通过：${passed} 项浏览器端检查。`);
    console.log(`截图目录：${ARTIFACTS}`);
    console.log(`测试报告：${checks.map((x, i) => `${i + 1}. ${x}`).join('\n')}`);
  } catch (err) {
    console.error('\n端到端测试失败：');
    console.error(err && err.stack || err);
    process.exitCode = 1;
    try {
      if (ws) {
        const cdp = new CDP(ws);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(ARTIFACTS, 'failure.png'), Buffer.from(shot.data, 'base64'));
        const text = await cdp.eval('document.body.innerText');
        console.error('页面文本：', text.slice(0, 2000));
      }
    } catch (_) { /* ignore */ }
  } finally {
    try { if (ws) ws.close(); } catch (_) {}
    try { if (chrome) chrome.kill(); } catch (_) {}
    try { if (server) await new Promise(r => server.close(r)); } catch (_) {}
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(downloads, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(importPath, { force: true }); } catch (_) {}
    process.exit(process.exitCode || 0);
  }
})();
