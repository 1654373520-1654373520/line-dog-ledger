'use strict';

/**
 * IndexedDB v1 -> v2 数据保护测试。
 * 先在一个同源空白页创建旧版数据库并写入工资、固定开支、消费；
 * 再打开新版应用，触发安全升级，验证所有旧数据与时间戳均保留。
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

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
  console.error('找不到 Chrome/Edge。请设置 CHROME_PATH。');
  process.exit(1);
}
const PORT = 8901;
const DEBUG_PORT = 9467;
const BASE_PATH = '/line-dog-ledger';
const BASE = `http://127.0.0.1:${PORT}${BASE_PATH}/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(ARTIFACTS, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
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
        if (pathname === '/seed.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('<!doctype html><meta charset="utf-8"><title>seed</title><body>seed</body>');
          return;
        }
        if (pathname === '/') pathname = '/index.html';
        const file = path.resolve(ROOT, '.' + pathname);
        if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, 'index.html')) {
          res.writeHead(403); res.end('Forbidden'); return;
        }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404); res.end('Not found'); return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(file).pipe(res);
      } catch (_) {
        res.writeHead(500); res.end('error');
      }
    });
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

async function waitTarget() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) return page;
    } catch (_) { /* retry */ }
    await sleep(120);
  }
  throw new Error('Chrome target 未就绪');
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
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else if (msg.method) this.events.push(msg);
    });
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async eval(expr) {
    const result = await this.send('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true, userGesture: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result.value;
  }
  async waitFor(expr, timeout = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try { if (await this.eval(expr)) return; } catch (_) {}
      await sleep(120);
    }
    throw new Error(`等待超时：${expr}`);
  }
}

const SEED_SCRIPT = `(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('line-dog-ledger-db', 1);
  request.onupgradeneeded = event => {
    const db = event.target.result;
    if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    if (!db.objectStoreNames.contains('categories')) {
      const s = db.createObjectStore('categories', { keyPath: 'id' });
      s.createIndex('sort', 'sort');
    }
    if (!db.objectStoreNames.contains('plans')) db.createObjectStore('plans', { keyPath: 'month' });
    if (!db.objectStoreNames.contains('fixedExpenses')) {
      const s = db.createObjectStore('fixedExpenses', { keyPath: 'id' });
      s.createIndex('month', 'month');
    }
    if (!db.objectStoreNames.contains('transactions')) {
      const s = db.createObjectStore('transactions', { keyPath: 'id' });
      s.createIndex('date', 'date');
      s.createIndex('updatedAt', 'updatedAt');
    }
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
  };
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction(['settings','categories','plans','fixedExpenses','transactions','meta'], 'readwrite');
    const oldAt = '2026-10-01T00:00:00.000Z';
    tx.objectStore('settings').put({
      key: 'app', familyName: '旧账本', meName: '旧我', partnerName: '旧她',
      carryOverMonthEnd: false, sharePasswordHint: '',
      updatedAt: oldAt, updatedBy: 'old-device'
    });
    tx.objectStore('categories').put({
      id: 'cat-food', name: '日常饮食', emoji: '🍚', color: '#ef9f9f', sort: 10,
      archived: false, updatedAt: oldAt, updatedBy: 'old-device'
    });
    tx.objectStore('categories').put({
      id: 'cat-daily', name: '日常用品', emoji: '🧻', color: '#e7bd68', sort: 20,
      archived: false, updatedAt: oldAt, updatedBy: 'old-device'
    });
    tx.objectStore('plans').put({
      month: '2026-11',
      incomesCents: { me: 600000, partner: 400000, other: 0 },
      updatedAt: '2026-11-01T00:00:00.000Z', updatedBy: 'old-device'
    });
    tx.objectStore('fixedExpenses').put({
      id: 'old-exp', month: '2026-11', name: '旧房租', amountCents: 200000, note: '不要丢',
      updatedAt: '2026-11-01T00:00:00.000Z', updatedBy: 'old-device', deletedAt: null
    });
    tx.objectStore('transactions').put({
      id: 'old-tx', date: '2026-11-01', time: '08:00', amountCents: 12345,
      categoryId: 'cat-food', categoryName: '日常饮食', payer: 'me', note: '旧消费',
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
      updatedBy: 'old-device', deletedAt: null
    });
    tx.objectStore('meta').put({ key: 'seeded', value: true, at: oldAt });
    tx.oncomplete = () => { db.close(); resolve('seeded'); };
    tx.onerror = () => reject(tx.error);
  };
}))()`;

(async () => {
  let server; let chrome; let ws; let passed = 0;
  const checks = [];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ldl-migration-'));
  const check = async (name, fn) => { await fn(); passed++; checks.push(name); console.log(`  ✓ ${name}`); };
  try {
    server = await startServer();
    chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars',
      `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--window-size=390,844',
      'about:blank'
    ], { stdio: 'ignore' });
    const target = await waitTarget();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new CDP(ws);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      screenOrientation: { type: 'portraitPrimary', angle: 0 }
    });

    console.log('\n[1] 写入 IndexedDB v1 旧数据');
    await cdp.send('Page.navigate', { url: BASE + 'seed.html' });
    await cdp.waitFor('document.readyState === "complete"');
    const seeded = await cdp.eval(SEED_SCRIPT);
    await check('旧版数据库与历史数据已写入', () => assert.equal(seeded, 'seeded'));

    console.log('\n[2] 打开新版，触发 v1 -> v2 升级');
    await cdp.send('Page.navigate', { url: BASE });
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 20000);
    await sleep(600);
    const result = await cdp.eval(`(async()=>{
      const dbVersion = await LedgerDB.open().then(db=>db.version);
      const plans = await LedgerDB.getAll('plans');
      const expenses = await LedgerDB.getAll('fixedExpenses');
      const transactions = await LedgerDB.getAll('transactions');
      const settings = await LedgerDB.getAll('settings');
      const categories = await LedgerDB.getAll('categories');
      return { dbVersion, plans, expenses, transactions, settings, categories, text: document.body.innerText };
    })()`);
    await check('数据库版本升级为 2，未重建数据库', () => assert.equal(result.dbVersion, 2));
    await check('旧工资、时间戳、月份全部保留并补默认字段', () => {
      assert.equal(result.plans.length, 1);
      const p = result.plans[0];
      assert.equal(p.month, '2026-11');
      assert.equal(p.incomesCents.me, 600000);
      assert.equal(p.incomesCents.partner, 400000);
      assert.equal(p.updatedAt, '2026-11-01T00:00:00.000Z');
      assert.equal(p.updatedBy, 'old-device');
      assert.equal(p.savingsCents, 0);
      assert.equal(p.budgetStartMode, 'month');
      assert.equal(p.budgetStartDate, '2026-11-01');
    });
    await check('旧固定开支、备注和消费完整保留', () => {
      assert.equal(result.expenses.length, 1);
      assert.equal(result.expenses[0].name, '旧房租');
      assert.equal(result.expenses[0].amountCents, 200000);
      assert.equal(result.expenses[0].note, '不要丢');
      assert.equal(result.transactions.length, 1);
      assert.equal(result.transactions[0].id, 'old-tx');
      assert.equal(result.transactions[0].amountCents, 12345);
      assert.equal(result.transactions[0].payer, 'me');
      assert.equal(result.transactions[0].note, '旧消费');
    });
    await check('旧家庭设置与分类完整保留', () => {
      assert.equal(result.settings[0].familyName, '旧账本');
      assert.equal(result.settings[0].meName, '旧我');
      assert.ok(result.categories.find(c => c.id === 'cat-food'));
    });
    await check('升级后首页可正常展示旧数据', () => {
      assert.match(result.text, /旧账本/);
      assert.match(result.text, /¥2,000\.00/);
    });
    await cdp.send('Page.reload');
    await cdp.waitFor('!!document.getElementById("app") && !document.getElementById("app").hidden', 20000);
    await sleep(500);
    const afterReload = await cdp.eval(`(async()=>({
      plans: (await LedgerDB.getAll('plans')).length,
      tx: (await LedgerDB.getAll('transactions')).length,
      exp: (await LedgerDB.getAll('fixedExpenses')).length
    }))()`);
    await check('刷新后旧数据仍存在', () => {
      assert.deepEqual(afterReload, { plans: 1, tx: 1, exp: 1 });
    });
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(ARTIFACTS, '09-migration.png'), Buffer.from(shot.data, 'base64'));
    console.log(`\n通过：${passed} 项迁移/数据保护检查。`);
    console.log(checks.map((x, i) => `${i + 1}. ${x}`).join('\n'));
  } catch (err) {
    console.error('\n迁移测试失败：');
    console.error(err.stack || err);
    process.exitCode = 1;
  } finally {
    try { if (ws) ws.close(); } catch (_) {}
    try { if (chrome) chrome.kill(); } catch (_) {}
    try { if (server) await new Promise(resolve => server.close(resolve)); } catch (_) {}
    await sleep(350);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
    process.exit(process.exitCode || 0);
  }
})();
