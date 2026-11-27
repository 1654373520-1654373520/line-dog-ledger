/* ============================================================
 * 线条小狗 · 情侣家庭记账本
 * db.js — IndexedDB 本地持久化
 *
 * 所有私人数据只保存在当前浏览器的 IndexedDB 中。
 * 数据库升级只新增缺失的 store / index，不清空旧数据。
 * 不在每次启动时写入种子数据，更不会用示例消费覆盖真实账本。
 * ============================================================ */
(function (root) {
  'use strict';

  const DB_NAME = 'line-dog-ledger-db';
  const DB_VERSION = 2;
  const STORES = [
    'settings',
    'categories',
    'plans',
    'fixedExpenses',
    'transactions',
    'meta'
  ];

  let dbPromise = null;
  let dbInstance = null;

  function ensureSupported() {
    if (typeof indexedDB === 'undefined') {
      throw new Error('当前浏览器不支持 IndexedDB，无法安全保存账本。请使用最新版 Chrome / Edge。');
    }
  }

  function req(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB 操作失败'));
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('数据库事务失败'));
      tx.onabort = () => reject(tx.error || new Error('数据库事务被中止'));
    });
  }

  function createStore(db, name, options, indexes) {
    if (db.objectStoreNames.contains(name)) return;
    const store = db.createObjectStore(name, options);
    (indexes || []).forEach(idx => {
      if (!store.indexNames.contains(idx.name)) {
        store.createIndex(idx.name, idx.keyPath, idx.options || {});
      }
    });
  }

  function upgrade(db, oldVersion, transaction) {
    createStore(db, 'settings', { keyPath: 'key' });
    createStore(db, 'categories', { keyPath: 'id' }, [
      { name: 'sort', keyPath: 'sort' }
    ]);
    createStore(db, 'plans', { keyPath: 'month' });
    createStore(db, 'fixedExpenses', { keyPath: 'id' }, [
      { name: 'month', keyPath: 'month' }
    ]);
    createStore(db, 'transactions', { keyPath: 'id' }, [
      { name: 'date', keyPath: 'date' },
      { name: 'updatedAt', keyPath: 'updatedAt' }
    ]);
    createStore(db, 'meta', { keyPath: 'key' });

    // v1 -> v2：只给已有月度计划补默认字段，不修改收入/时间戳/其他记录。
    if (oldVersion < 2 && transaction) {
      migratePlansToV2(transaction);
    }
  }

  function migratePlansToV2(transaction) {
    if (!transaction.objectStoreNames.contains('plans')) return;
    const store = transaction.objectStore('plans');
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const plan = cursor.value || {};
      const month = String(plan.month || '');
      const fallbackStart = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : '';
      let changed = false;

      if (!Number.isFinite(plan.savingsCents)) {
        plan.savingsCents = 0;
        changed = true;
      }
      const validCustom = plan.budgetStartMode === 'custom' &&
        typeof plan.budgetStartDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(plan.budgetStartDate) &&
        plan.budgetStartDate.slice(0, 7) === month;
      if (!validCustom && plan.budgetStartMode !== 'month') {
        plan.budgetStartMode = 'month';
        changed = true;
      }
      if (plan.budgetStartMode === 'custom') {
        if (!validCustom) {
          plan.budgetStartMode = 'month';
          plan.budgetStartDate = fallbackStart;
          changed = true;
        }
      } else if (plan.budgetStartDate !== fallbackStart) {
        plan.budgetStartDate = fallbackStart;
        changed = true;
      }

      if (changed) cursor.update(plan);
      cursor.continue();
    };
  }

  function open() {
    if (dbPromise) return dbPromise;
    ensureSupported();
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = event => {
        // 只补建缺失结构，并为已有月度计划补默认字段；已有记录一律保留。
        upgrade(request.result, event.oldVersion || 0, request.transaction);
      };
      request.onsuccess = () => {
        const db = request.result;
        dbInstance = db;
        db.onversionchange = () => {
          db.close();
          dbInstance = null;
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        reject(request.error || new Error('无法打开本地数据库'));
      };
      request.onblocked = () => {
        reject(new Error('本地数据库被其他页面占用，请关闭其他账本标签页后重试'));
      };
    });
    return dbPromise;
  }

  async function ensureSeed() {
    const db = await open();
    const check = db.transaction(['meta'], 'readonly');
    const seeded = await req(check.objectStore('meta').get('seeded'));
    if (seeded) return;

    const tx = db.transaction(['settings', 'categories', 'meta'], 'readwrite');
    const settingsStore = tx.objectStore('settings');
    const catStore = tx.objectStore('categories');
    const metaStore = tx.objectStore('meta');

    const existing = await req(settingsStore.get('app'));
    if (!existing) {
      const C = root.LedgerCore;
      const now = new Date().toISOString();
      const settings = { ...C.DEFAULT_SETTINGS, updatedAt: now, updatedBy: 'seed' };
      settingsStore.put(settings);
      for (const cat of C.DEFAULT_CATEGORIES) {
        catStore.put({
          ...cat,
          archived: false,
          updatedAt: now,
          updatedBy: 'seed'
        });
      }
    }
    metaStore.put({ key: 'seeded', value: true, at: new Date().toISOString() });
    await txDone(tx);
  }

  async function init() {
    await open();
    await ensureSeed();
  }

  async function getAll(storeName) {
    const db = await open();
    const tx = db.transaction([storeName], 'readonly');
    return req(tx.objectStore(storeName).getAll());
  }

  async function get(storeName, key) {
    const db = await open();
    const tx = db.transaction([storeName], 'readonly');
    return req(tx.objectStore(storeName).get(key));
  }

  async function put(storeName, value) {
    const db = await open();
    const tx = db.transaction([storeName], 'readwrite');
    tx.objectStore(storeName).put(value);
    await txDone(tx);
    return value;
  }

  async function putMany(storeName, values) {
    if (!values || !values.length) return;
    const db = await open();
    const tx = db.transaction([storeName], 'readwrite');
    const store = tx.objectStore(storeName);
    for (const v of values) store.put(v);
    await txDone(tx);
  }

  async function remove(storeName, key) {
    const db = await open();
    const tx = db.transaction([storeName], 'readwrite');
    tx.objectStore(storeName).delete(key);
    await txDone(tx);
  }

  async function loadAll() {
    const [settingsRows, categories, plans, fixedExpenses, transactions, metaRows] =
      await Promise.all([
        getAll('settings'),
        getAll('categories'),
        getAll('plans'),
        getAll('fixedExpenses'),
        getAll('transactions'),
        getAll('meta')
      ]);
    return {
      settings: settingsRows.find(s => s.key === 'app') || null,
      categories,
      plans,
      fixedExpenses,
      transactions,
      meta: Object.fromEntries(metaRows.map(m => [m.key, m.value]))
    };
  }

  /** 原子写入合并结果，只 upsert，不删除本地未出现在文件里的记录。 */
  async function applyMerged(merged) {
    const db = await open();
    const tx = db.transaction(
      ['settings', 'categories', 'plans', 'fixedExpenses', 'transactions'],
      'readwrite'
    );
    tx.objectStore('settings').put(merged.settings);
    for (const c of merged.categories) tx.objectStore('categories').put(c);
    for (const p of merged.plans) tx.objectStore('plans').put(p);
    for (const e of merged.fixedExpenses) tx.objectStore('fixedExpenses').put(e);
    for (const t of merged.transactions) tx.objectStore('transactions').put(t);
    await txDone(tx);
  }

  async function saveTransaction(t) {
    return put('transactions', t);
  }

  async function saveBudget(plan, fixedExpenses) {
    const db = await open();
    const tx = db.transaction(['plans', 'fixedExpenses'], 'readwrite');
    tx.objectStore('plans').put(plan);
    const store = tx.objectStore('fixedExpenses');
    for (const expense of fixedExpenses || []) store.put(expense);
    await txDone(tx);
  }

  async function deleteTransactionSoft(t) {
    return put('transactions', t);
  }

  async function setMeta(key, value) {
    return put('meta', { key, value });
  }

  async function clearLedger() {
    const db = await open();
    const tx = db.transaction(['plans', 'fixedExpenses', 'transactions'], 'readwrite');
    tx.objectStore('plans').clear();
    tx.objectStore('fixedExpenses').clear();
    tx.objectStore('transactions').clear();
    await txDone(tx);
  }

  async function storageInfo() {
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      } catch (_) { /* ignore */ }
    }
    return null;
  }

  async function requestPersistence() {
    if (navigator.storage && navigator.storage.persist) {
      try {
        return await navigator.storage.persist();
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  async function isPersisted() {
    if (navigator.storage && navigator.storage.persisted) {
      try { return await navigator.storage.persisted(); } catch (_) { return false; }
    }
    return false;
  }

  root.LedgerDB = {
    DB_NAME,
    DB_VERSION,
    STORES,
    init,
    open,
    getAll,
    get,
    put,
    putMany,
    remove,
    loadAll,
    applyMerged,
    saveTransaction,
    saveBudget,
    deleteTransactionSoft,
    setMeta,
    clearLedger,
    storageInfo,
    requestPersistence,
    isPersisted
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
