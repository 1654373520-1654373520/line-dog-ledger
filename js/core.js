/* ============================================================
 * 线条小狗 · 情侣家庭记账本
 * core.js — 纯业务核心（无 DOM、可在 Node 中测试）
 *
 * 设计原则：
 * 1. 所有金额一律使用整数“分”，绝不用浮点保存金额。
 * 2. 每日预算、结转、超支全部由收入/固定开支/真实消费动态推导，
 *    不保存任何可能失真的余额结果。
 * 3. 日期一律使用本地时区的 YYYY-MM-DD 字符串，避免 UTC 偏移。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.LedgerCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 2;
  const APP_FORMAT = 'line-dog-ledger';
  const MAX_CENTS = 99999999999; // 999,999,999.99 元
  const DEVICE_KEY = 'line-dog-ledger-device-id';

  const PAYERS = [
    { id: 'me', label: '我' },
    { id: 'partner', label: '女朋友' },
    { id: 'shared', label: '共同' },
    { id: 'unassigned', label: '未指定' }
  ];

  const HISTORICAL_PAYERS = ['me', 'partner', 'shared'];

  const DEFAULT_CATEGORIES = [
    { id: 'cat-food',      name: '日常饮食', emoji: '🍚', color: '#ef9f9f', sort: 10 },
    { id: 'cat-daily',     name: '日常用品', emoji: '🧻', color: '#e7bd68', sort: 20 },
    { id: 'cat-eatout',    name: '外出吃饭', emoji: '🍜', color: '#f0a06b', sort: 30 },
    { id: 'cat-gift',      name: '送礼',     emoji: '🎁', color: '#c3a5e2', sort: 40 },
    { id: 'cat-transport', name: '交通出行', emoji: '🚌', color: '#8fb6e8', sort: 50 },
    { id: 'cat-shopping',  name: '购物',     emoji: '🛍️', color: '#e8a4c0', sort: 60 },
    { id: 'cat-utility',   name: '水电',     emoji: '💧', color: '#8ec6b8', sort: 70 },
    { id: 'cat-medical',   name: '医疗',     emoji: '🩹', color: '#85b6a8', sort: 80 },
    { id: 'cat-milktea',   name: '奶茶',     emoji: '🥤', color: '#ce9d7b', sort: 90 },
    { id: 'cat-other',     name: '其他',     emoji: '🧩', color: '#b4b4cc', sort: 100 }
  ];

  const DEFAULT_SETTINGS = {
    key: 'app',
    familyName: '我们的小家',
    meName: '我',
    partnerName: '女朋友',
    carryOverMonthEnd: false,
    sharePasswordHint: '',
    updatedAt: '2025-01-01T00:00:00.000Z',
    updatedBy: 'seed'
  };

  const SEED_AT = '2025-01-01T00:00:00.000Z';

  /* ---------------- 基础工具 ---------------- */

  function pad2(n) { return String(n).padStart(2, '0'); }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function clone(v) {
    if (typeof structuredClone === 'function') return structuredClone(v);
    return JSON.parse(JSON.stringify(v));
  }

  function uuid() {
    const c = typeof crypto !== 'undefined' ? crypto : null;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    const bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
    else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const h = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  function deviceId() {
    try {
      let id = localStorage.getItem(DEVICE_KEY);
      if (!id) {
        id = 'dev-' + uuid();
        localStorage.setItem(DEVICE_KEY, id);
      }
      return id;
    } catch (_) {
      return 'dev-' + uuid();
    }
  }

  function safeString(v, max) {
    if (v == null) return '';
    const s = String(v);
    return max ? s.slice(0, max) : s;
  }

  function toInt(v) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }

  function clampCents(v) {
    const n = toInt(v);
    return Math.max(-MAX_CENTS, Math.min(MAX_CENTS, n));
  }

  /**
   * 将用户输入的元字符串安全地转成整数分。
   * 只接受最多两位小数；不使用 parseFloat 累加。
   */
  function parseYuan(input) {
    let s = String(input == null ? '' : input).trim();
    s = s.replace(/[,，\s]/g, '');
    if (!s) throw new Error('请输入金额');
    if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(s)) {
      throw new Error('金额格式不正确，最多保留两位小数');
    }
    const parts = s.split('.');
    const yuan = Number(parts[0]);
    const decimal = (parts[1] || '') + '00';
    const cents = yuan * 100 + Number(decimal.slice(0, 2));
    if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error('金额必须大于 0');
    if (cents > MAX_CENTS) throw new Error('金额过大');
    return cents;
  }

  /** 收入等允许为 0 的金额输入。 */
  function parseYuanAllowZero(input) {
    const s = String(input == null ? '' : input).trim().replace(/[,，\s]/g, '');
    if (!s || s === '0' || s === '0.00') return 0;
    return parseYuan(s);
  }

  function formatYuan(cents, options) {
    const opts = options || {};
    const n = toInt(cents);
    const abs = Math.abs(n);
    const yuan = Math.floor(abs / 100);
    const fen = abs % 100;
    const grouped = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const body = `${opts.noSymbol ? '' : '¥'}${grouped}.${pad2(fen)}`;
    if (n < 0) return `-${body}`;
    if (opts.showPlus && n > 0) return `+${body}`;
    return body;
  }

  function formatSigned(cents) {
    const n = toInt(cents);
    if (n > 0) return `+${formatYuan(n)}`;
    if (n < 0) return formatYuan(n);
    return formatYuan(0);
  }

  function centsToInput(cents) {
    const n = Math.abs(toInt(cents));
    return `${Math.floor(n / 100)}.${pad2(n % 100)}`;
  }

  function percent(part, total, digits) {
    if (!total) return 0;
    const d = digits == null ? 1 : digits;
    const p = Math.pow(10, d);
    return Math.round((part / total) * 100 * p) / p;
  }

  /* ---------------- 日期工具 ---------------- */

  function dateKey(d) {
    const x = d || new Date();
    return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
  }

  function monthKey(d) {
    const x = d || new Date();
    return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}`;
  }

  function isValidDateKey(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return false;
    const [y, m, d] = key.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1) return false;
    return d <= daysInMonth(`${y}-${pad2(m)}`);
  }

  function daysInMonth(month) {
    const [y, m] = String(month).split('-').map(Number);
    if (!y || !m || m < 1 || m > 12) return 0;
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function addMonths(month, delta) {
    const [y, m] = String(month).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
  }

  function compareMonth(a, b) { return String(a).localeCompare(String(b)); }

  function dayKeyOfMonth(month, day) {
    return `${month}-${pad2(day)}`;
  }

  function dateInMonth(date, month) {
    return String(date).slice(0, 7) === month;
  }

  function addDays(dateKeyStr, delta) {
    const [y, m, d] = String(dateKeyStr).split('-').map(Number);
    const x = new Date(y, m - 1, d + delta, 12, 0, 0, 0);
    return dateKey(x);
  }

  function normalizeBudgetStartDate(month, startDate) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) return '';
    const fallback = `${month}-01`;
    const value = String(startDate || '');
    if (!isValidDateKey(value) || value.slice(0, 7) !== month) return fallback;
    return value;
  }

  function budgetDayCount(month, startDate) {
    const days = daysInMonth(month);
    if (!days) return 0;
    const start = normalizeBudgetStartDate(month, startDate);
    const startDay = Number(start.slice(8, 10)) || 1;
    return Math.max(0, days - startDay + 1);
  }

  function weekdayLabel(date) {
    const [y, m, d] = String(date).split('-').map(Number);
    return ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][
      new Date(y, m - 1, d, 12).getDay()
    ];
  }

  function nowTime() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  /* ---------------- 预算核心 ---------------- */

  /**
   * 把 totalCents 精确地平均分配到 count 天，保证总和不多不少。
   * 余数（分）依次分配给前几天；负数同样精确处理。
   */
  function allocateEvenly(totalCents, count) {
    const n = Math.max(0, toInt(count));
    if (!n) return [];
    const total = toInt(totalCents);
    const base = Math.trunc(total / n);
    const remainder = total - base * n;
    const result = new Array(n).fill(base);
    const step = remainder >= 0 ? 1 : -1;
    for (let i = 0; i < Math.abs(remainder); i++) result[i] += step;
    return result;
  }

  function normalizePlan(plan) {
    const p = plan || {};
    const month = String(p.month || '');
    const incomes = p.incomesCents || {};
    const wantsCustom = p.budgetStartMode === 'custom';
    const customDate = normalizeBudgetStartDate(month, p.budgetStartDate);
    const hasCustom = wantsCustom && !!p.budgetStartDate &&
      isValidDateKey(p.budgetStartDate) && String(p.budgetStartDate).slice(0, 7) === month;
    const startMode = hasCustom ? 'custom' : 'month';
    return {
      month,
      incomesCents: {
        me: clampCents(incomes.me),
        partner: clampCents(incomes.partner),
        other: clampCents(incomes.other)
      },
      savingsCents: Math.max(0, clampCents(p.savingsCents)),
      budgetStartMode: startMode,
      budgetStartDate: startMode === 'custom' ? customDate : `${month}-01`,
      note: safeString(p.note, 200),
      updatedAt: p.updatedAt || SEED_AT,
      updatedBy: p.updatedBy || 'unknown',
      deletedAt: p.deletedAt || null
    };
  }

  function normalizeFixedExpense(exp) {
    const e = exp || {};
    return {
      id: String(e.id || uuid()),
      month: String(e.month || ''),
      name: safeString(e.name, 50),
      amountCents: Math.max(0, clampCents(e.amountCents)),
      note: safeString(e.note, 200),
      updatedAt: e.updatedAt || SEED_AT,
      updatedBy: e.updatedBy || 'unknown',
      deletedAt: e.deletedAt || null
    };
  }

  function normalizeTransaction(tx) {
    const t = tx || {};
    return {
      id: String(t.id || uuid()),
      date: String(t.date || ''),
      time: /^\d{2}:\d{2}$/.test(t.time || '') ? t.time : '00:00',
      amountCents: Math.max(0, clampCents(t.amountCents)),
      categoryId: String(t.categoryId || 'cat-other'),
      categoryName: safeString(t.categoryName, 50),
      // 付款人选择已在 v1.1 移除。历史记录的 me/partner/shared 原样保留；
      // 新记录为 null，不参与“历史付款人”统计。
      payer: HISTORICAL_PAYERS.includes(t.payer) ? t.payer : null,
      note: safeString(t.note, 200),
      createdAt: t.createdAt || new Date().toISOString(),
      updatedAt: t.updatedAt || t.createdAt || new Date().toISOString(),
      updatedBy: t.updatedBy || 'unknown',
      deletedAt: t.deletedAt || null
    };
  }

  function normalizeCategory(cat) {
    const c = cat || {};
    return {
      id: String(c.id || uuid()),
      name: safeString(c.name, 20),
      emoji: safeString(c.emoji, 8) || '🧩',
      color: /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : '#b4b4cc',
      sort: toInt(c.sort),
      archived: !!c.archived,
      updatedAt: c.updatedAt || SEED_AT,
      updatedBy: c.updatedBy || 'seed'
    };
  }

  function normalizeSettings(s) {
    const x = s || {};
    return {
      key: 'app',
      familyName: safeString(x.familyName, 30) || '我们的小家',
      meName: safeString(x.meName, 16) || '我',
      partnerName: safeString(x.partnerName, 16) || '女朋友',
      carryOverMonthEnd: !!x.carryOverMonthEnd,
      sharePasswordHint: safeString(x.sharePasswordHint, 50),
      updatedAt: x.updatedAt || SEED_AT,
      updatedBy: x.updatedBy || 'seed'
    };
  }

  function liveTransactions(txs) {
    return (txs || []).filter(t => t && !t.deletedAt && t.amountCents > 0);
  }

  function activeExpenses(exps) {
    return (exps || []).filter(e => e && !e.deletedAt && e.amountCents > 0);
  }

  function monthHasData(month, data) {
    if ((data.plans || []).some(p => p.month === month && !p.deletedAt)) return true;
    if ((data.fixedExpenses || []).some(e => e.month === month && !e.deletedAt)) return true;
    if ((data.transactions || []).some(t => !t.deletedAt && dateInMonth(t.date, month))) return true;
    return false;
  }

  function transactionDayMap(transactions, month) {
    const map = {};
    const days = daysInMonth(month);
    for (let d = 1; d <= days; d++) map[dayKeyOfMonth(month, d)] = 0;
    for (const t of liveTransactions(transactions)) {
      if (dateInMonth(t.date, month)) map[t.date] = (map[t.date] || 0) + t.amountCents;
    }
    return map;
  }

  /**
   * 计算一个月的完整每日预算。
   *
   * 可支配预算 = 家庭总收入 - 主动存款 - 必要固定开支
   * 本月总预算 = 可支配预算 + 可选的上月末正结余
   * 基础日预算 = 本月总预算 ÷ 预算起始日到月末的天数
   * 某日可用 = 当日基础预算 + 前一日结转
   * 当日结转 = 当日可用 - 当日消费
   *
   * 起始日之前的消费仍计入月度消费统计，但不参与每日结转。
   * 本月存款 = 主动存款 + (可支配预算 - 本月全部日常消费)
   * 最终结转余额不重复叠加进存款。
   */
  function computeMonth(month, data, options) {
    const opts = options || {};
    const cache = opts.cache instanceof Map ? opts.cache : new Map();
    if (cache.has(month)) return cache.get(month);
    const depth = opts._depth || 0;
    const settings = normalizeSettings((data && data.settings) || (opts.settings));
    const days = daysInMonth(month);
    if (!days) throw new Error('月份格式不正确');

    const planRaw = (data.plans || []).find(p => p.month === month && !p.deletedAt);
    const plan = normalizePlan(planRaw || { month });
    const expenses = activeExpenses((data.fixedExpenses || []).filter(e => e.month === month));
    const fixedTotal = expenses.reduce((sum, e) => sum + e.amountCents, 0);
    const incomeTotal = plan.incomesCents.me + plan.incomesCents.partner + plan.incomesCents.other;
    const activeSavings = plan.savingsCents;
    const disposable = incomeTotal - activeSavings - fixedTotal;

    let carryIn = 0;
    if (settings.carryOverMonthEnd && depth < 36) {
      const prev = addMonths(month, -1);
      if (monthHasData(prev, data)) {
        const prevBudget = computeMonth(prev, data, { ...opts, cache, _depth: depth + 1 });
        carryIn = Math.max(0, prevBudget.finalCarryCents);
      }
    }

    const startDate = normalizeBudgetStartDate(month, plan.budgetStartDate);
    const startDay = Number(startDate.slice(8, 10)) || 1;
    const budgetDays = budgetDayCount(month, startDate);
    const totalBudget = disposable + carryIn;
    const bases = allocateEvenly(totalBudget, budgetDays);
    const spentMap = transactionDayMap(data.transactions || [], month);
    const dayList = [];
    let runningCarry = 0;
    let totalSpent = 0;
    let activeSpent = 0;
    let preStartSpent = 0;
    let totalOver = 0;
    let overDays = 0;
    let lastSpentCarry = 0;

    for (let i = 0; i < days; i++) {
      const day = i + 1;
      const date = dayKeyOfMonth(month, day);
      const spent = spentMap[date] || 0;
      totalSpent += spent;
      const inBudgetPeriod = day >= startDay;

      if (!inBudgetPeriod) {
        preStartSpent += spent;
        dayList.push({
          day,
          date,
          inBudgetPeriod: false,
          baseCents: 0,
          carryInCents: 0,
          availableCents: 0,
          spentCents: spent,
          remainingCents: 0,
          carryOutCents: 0,
          overCents: 0
        });
        continue;
      }

      const activeIndex = day - startDay;
      const available = bases[activeIndex] + runningCarry;
      const carryOut = available - spent;
      const over = spent > available ? spent - available : 0;
      if (over > 0) { totalOver += over; overDays++; }
      activeSpent += spent;
      if (spent > 0) lastSpentCarry = carryOut;
      dayList.push({
        day,
        date,
        inBudgetPeriod: true,
        baseCents: bases[activeIndex],
        carryInCents: runningCarry,
        availableCents: available,
        spentCents: spent,
        remainingCents: available - spent,
        carryOutCents: carryOut,
        overCents: over
      });
      runningCarry = carryOut;
    }

    const today = opts.today || dateKey(new Date());
    const todayIndex = dateInMonth(today, month) ? Number(today.slice(8, 10)) - 1 : -1;
    const todayEntry = todayIndex >= 0 ? dayList[todayIndex] : null;
    const txMonth = liveTransactions(data.transactions || []).filter(t => dateInMonth(t.date, month));
    // 月度“可支配剩余”包含起始日之前的历史消费（计入统计但不进入每日结转）。
    const disposableRemaining = disposable - totalSpent;
    const savings = activeSavings + disposableRemaining;
    const budget = {
      month,
      days,
      plan,
      settings,
      expenses: expenses.map(clone),
      fixedTotalCents: fixedTotal,
      incomeCents: incomeTotal,
      incomesCents: { ...plan.incomesCents },
      activeSavingsCents: activeSavings,
      disposableCents: disposable,
      disposableRemainingCents: disposableRemaining,
      carryInCents: carryIn,
      totalBudgetCents: totalBudget,
      budgetStartMode: plan.budgetStartMode,
      budgetStartDate: startDate,
      budgetStartDay: startDay,
      budgetDays,
      averageDailyCents: budgetDays ? Math.trunc(totalBudget / budgetDays) : 0,
      dayList,
      todayEntry,
      totalSpentCents: totalSpent,
      activeSpentCents: activeSpent,
      preStartSpentCents: preStartSpent,
      remainingCents: totalBudget - totalSpent,
      finalCarryCents: runningCarry,
      totalOverCents: totalOver,
      overDays,
      // 截至最后一次消费后的待补超支；后续日期若已自然回补则为 0。
      currentDeficitCents: Math.max(0, -lastSpentCarry),
      // 主动存款 + 本月可支配剩余；不叠加最终结转，避免重复计存款。
      savingsCents: savings,
      totalExpenseCents: fixedTotal + totalSpent,
      hasPlan: !!planRaw,
      hasIncome: incomeTotal > 0,
      transactionCount: txMonth.length
    };
    cache.set(month, budget);
    return budget;
  }

  /* ---------------- 月度统计 ---------------- */

  function categoryBreakdown(transactions, categories) {
    const catMap = new Map((categories || []).map(c => [c.id, c]));
    const rows = new Map();
    let total = 0;
    for (const t of liveTransactions(transactions)) {
      const cat = catMap.get(t.categoryId);
      const id = cat ? cat.id : t.categoryId || 'cat-other';
      if (!rows.has(id)) {
        rows.set(id, {
          id,
          name: cat ? cat.name : (t.categoryName || '其他'),
          emoji: cat ? cat.emoji : '🧩',
          color: cat ? cat.color : '#b4b4cc',
          amountCents: 0,
          count: 0
        });
      }
      const row = rows.get(id);
      row.amountCents += t.amountCents;
      row.count++;
      total += t.amountCents;
    }
    const list = Array.from(rows.values())
      .sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name, 'zh-CN'));
    list.forEach(r => { r.percent = percent(r.amountCents, total, 1); });
    return { totalCents: total, rows: list };
  }

  function memberBreakdown(transactions, settings) {
    const s = normalizeSettings(settings);
    const result = {
      totalCents: 0,
      hasHistoricalPayer: false,
      me: { id: 'me', label: s.meName, amountCents: 0, percent: 0 },
      partner: { id: 'partner', label: s.partnerName, amountCents: 0, percent: 0 },
      shared: { id: 'shared', label: '共同', amountCents: 0, percent: 0 },
      unassigned: { id: 'unassigned', label: '未指定', amountCents: 0, percent: 0 }
    };
    for (const t of liveTransactions(transactions)) {
      const payer = HISTORICAL_PAYERS.includes(t.payer) ? t.payer : 'unassigned';
      if (payer !== 'unassigned') result.hasHistoricalPayer = true;
      result[payer].amountCents += t.amountCents;
      result.totalCents += t.amountCents;
    }
    ['me', 'partner', 'shared', 'unassigned'].forEach(k => {
      result[k].percent = percent(result[k].amountCents, result.totalCents, 1);
    });
    return result;
  }

  function dailyTrend(month, transactions, budget) {
    const days = daysInMonth(month);
    const map = transactionDayMap(transactions, month);
    const dayBudget = new Map((budget ? budget.dayList : []).map(d => [d.date, d]));
    const rows = [];
    for (let d = 1; d <= days; d++) {
      const date = dayKeyOfMonth(month, d);
      const b = dayBudget.get(date);
      rows.push({
        day: d,
        date,
        spentCents: map[date] || 0,
        availableCents: b ? b.availableCents : 0,
        baseCents: b ? b.baseCents : 0
      });
    }
    return rows;
  }

  function weeklyTotals(month, transactions) {
    const days = daysInMonth(month);
    const map = transactionDayMap(transactions, month);
    const groups = [];
    let week = 1;
    for (let start = 1; start <= days; start += 7) {
      const end = Math.min(days, start + 6);
      let spent = 0;
      for (let d = start; d <= end; d++) spent += map[dayKeyOfMonth(month, d)] || 0;
      groups.push({ week, startDay: start, endDay: end, spentCents: spent });
      week++;
    }
    return groups;
  }

  function historySummary(months, data) {
    return (months || []).map(month => {
      const b = computeMonth(month, data);
      return {
        month,
        incomeCents: b.incomeCents,
        activeSavingsCents: b.activeSavingsCents,
        fixedTotalCents: b.fixedTotalCents,
        spentCents: b.totalSpentCents,
        expenseCents: b.fixedTotalCents + b.totalSpentCents,
        savingsCents: b.savingsCents,
        remainingCents: b.disposableRemainingCents,
        budgetStartDate: b.budgetStartDate
      };
    });
  }

  function lastMonths(endMonth, count) {
    const arr = [];
    for (let i = count - 1; i >= 0; i--) arr.push(addMonths(endMonth, -i));
    return arr;
  }

  /**
   * 枚举所有已经保存过账本数据的月份（截至 endMonth，含当月）。
   * 只用于累计存款展示，不写入数据库，也不会改变 computeMonth。
   */
  function savingsMonths(data, endMonth) {
    const d = data || {};
    const end = /^\d{4}-\d{2}$/.test(String(endMonth || ''))
      ? String(endMonth)
      : monthKey(new Date());
    const set = new Set();
    const add = month => {
      const m = String(month || '');
      if (/^\d{4}-\d{2}$/.test(m) && compareMonth(m, end) <= 0) set.add(m);
    };
    for (const p of d.plans || []) {
      if (p && !p.deletedAt) add(p.month);
    }
    for (const e of activeExpenses(d.fixedExpenses || [])) add(e.month);
    for (const t of liveTransactions(d.transactions || [])) {
      if (t && isValidDateKey(t.date)) add(String(t.date).slice(0, 7));
    }
    return Array.from(set).sort(compareMonth);
  }

  /**
   * 累计总存款 = 所有已保存月份的实际存款之和。
   * 每个月只计算一次；不改写任何月份数据；负数原样计入。
   */
  function cumulativeSavings(data, endMonth, options) {
    const d = data || {};
    const opts = options || {};
    const end = /^\d{4}-\d{2}$/.test(String(endMonth || ''))
      ? String(endMonth)
      : monthKey(new Date());
    const months = savingsMonths(d, end);
    const cache = opts.cache instanceof Map ? opts.cache : new Map();
    const computeOptions = { ...opts, cache };
    const rows = months.map(month => {
      const b = computeMonth(month, d, computeOptions);
      return {
        month,
        savingsCents: b.savingsCents,
        activeSavingsCents: b.activeSavingsCents,
        disposableRemainingCents: b.disposableRemainingCents,
        totalSpentCents: b.totalSpentCents,
        transactionCount: b.transactionCount,
        hasPlan: b.hasPlan,
        hasIncome: b.hasIncome
      };
    });
    const current = computeMonth(end, d, computeOptions);
    const totalCents = rows.reduce((sum, row) => sum + row.savingsCents, 0);
    return {
      endMonth: end,
      months,
      rows,
      totalCents,
      currentMonthCents: current.savingsCents,
      historicalCents: totalCents - current.savingsCents,
      recordedMonths: rows.length,
      currentHasData: months.includes(end)
    };
  }

  /* ---------------- 版本比较与合并 ---------------- */

  function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }

  function versionOf(record) {
    if (!record) return { time: 0, by: '', content: '' };
    const time = Date.parse(record.updatedAt || '') || 0;
    return {
      time,
      by: String(record.updatedBy || ''),
      content: stableStringify(record)
    };
  }

  /** 返回 1 表示 incoming 更新，0 表示相同，-1 表示 local 更新。 */
  function compareVersion(a, b) {
    const va = versionOf(a);
    const vb = versionOf(b);
    if (va.time !== vb.time) return vb.time > va.time ? 1 : -1;
    if (va.by !== vb.by) return vb.by > va.by ? 1 : -1;
    if (va.content === vb.content) return 0;
    return vb.content > va.content ? 1 : -1;
  }

  function emptyMergeStats() {
    return {
      newRecords: 0, updatedRecords: 0, deletedRecords: 0,
      unchangedRecords: 0, ignoredRecords: 0, conflictRecords: 0,
      byCollection: {}
    };
  }

  function mergeCollection(localArr, incomingArr, idKey, label, stats) {
    const localMap = new Map((localArr || []).map(r => [r[idKey], r]));
    const incomingMap = new Map((incomingArr || []).map(r => [r[idKey], r]));
    const merged = new Map(localMap);
    const col = { newRecords: 0, updatedRecords: 0, deletedRecords: 0, unchangedRecords: 0, ignoredRecords: 0 };
    for (const [id, inc] of incomingMap) {
      if (!id) continue;
      const own = localMap.get(id);
      if (!own) {
        merged.set(id, clone(inc));
        col.newRecords++;
      } else {
        const cmp = compareVersion(own, inc);
        if (cmp === 0) {
          col.unchangedRecords++;
        } else if (cmp > 0) {
          merged.set(id, clone(inc));
          if (!own.deletedAt && inc.deletedAt) col.deletedRecords++;
          else col.updatedRecords++;
          // 双方都改过，属于“版本冲突”，采用时间/设备较新的版本。
          if (!own.deletedAt && !inc.deletedAt &&
              own.updatedAt !== inc.updatedAt) {
            col.conflictRecords++;
          }
        } else {
          col.ignoredRecords++;
        }
      }
    }
    stats.byCollection[label] = col;
    stats.newRecords += col.newRecords;
    stats.updatedRecords += col.updatedRecords;
    stats.deletedRecords += col.deletedRecords;
    stats.unchangedRecords += col.unchangedRecords;
    stats.ignoredRecords += col.ignoredRecords;
    stats.conflictRecords += col.conflictRecords;
    return { map: merged, col };
  }

  /**
   * 非覆盖式合并：逐条按更新时间比较；删除用 tombstone 参与比较。
   * 绝不因为导入而清空本地其他月份或其他记录。
   */
  function mergeData(localData, incomingData) {
    const local = {
      settings: normalizeSettings(localData.settings),
      categories: (localData.categories || []).map(normalizeCategory),
      plans: (localData.plans || []).map(normalizePlan),
      fixedExpenses: (localData.fixedExpenses || []).map(normalizeFixedExpense),
      transactions: (localData.transactions || []).map(normalizeTransaction)
    };
    const incoming = {
      settings: normalizeSettings(incomingData.settings),
      categories: (incomingData.categories || []).map(normalizeCategory),
      plans: (incomingData.plans || []).map(normalizePlan),
      fixedExpenses: (incomingData.fixedExpenses || []).map(normalizeFixedExpense),
      transactions: (incomingData.transactions || []).map(normalizeTransaction)
    };
    const stats = emptyMergeStats();

    let settings = local.settings;
    const sCmp = compareVersion(local.settings, incoming.settings);
    if (sCmp > 0) settings = incoming.settings;
    else if (sCmp === 0) settings = local.settings;
    stats.settingsUpdated = sCmp > 0;

    const cat = mergeCollection(local.categories, incoming.categories, 'id', 'categories', stats);
    const plans = mergeCollection(local.plans, incoming.plans, 'month', 'plans', stats);
    const expenses = mergeCollection(local.fixedExpenses, incoming.fixedExpenses, 'id', 'fixedExpenses', stats);
    const tx = mergeCollection(local.transactions, incoming.transactions, 'id', 'transactions', stats);

    return {
      data: {
        settings,
        categories: Array.from(cat.map.values()),
        plans: Array.from(plans.map.values()),
        fixedExpenses: Array.from(expenses.map.values()),
        transactions: Array.from(tx.map.values())
      },
      stats
    };
  }

  /* ---------------- 导入导出数据包 ---------------- */

  function buildBundle(data, options) {
    const opts = options || {};
    const scope = opts.scope === 'month' ? 'month' : 'all';
    const month = opts.month || monthKey(new Date());
    let txs = (data.transactions || []).map(normalizeTransaction);
    let plans = (data.plans || []).map(normalizePlan);
    let expenses = (data.fixedExpenses || []).map(normalizeFixedExpense);
    if (scope === 'month') {
      txs = txs.filter(t => dateInMonth(t.date, month));
      plans = plans.filter(p => p.month === month);
      expenses = expenses.filter(e => e.month === month);
    }
    return {
      format: APP_FORMAT,
      schema: SCHEMA_VERSION,
      appVersion: opts.appVersion || '1.1.0',
      scope,
      ...(scope === 'month' ? { month } : {}),
      exportedAt: new Date().toISOString(),
      deviceId: opts.deviceId || 'unknown',
      data: {
        settings: normalizeSettings(data.settings),
        categories: (data.categories || []).map(normalizeCategory),
        plans,
        fixedExpenses: expenses,
        transactions: txs
      }
    };
  }

  function validateBundle(bundle) {
    if (!isPlainObject(bundle)) throw new Error('文件内容不是有效的账本数据');
    if (bundle.format !== APP_FORMAT) throw new Error('这不是「线条小狗记账本」的数据文件');
    if (!Number.isInteger(bundle.schema) || bundle.schema < 1) throw new Error('数据版本无效');
    if (bundle.schema > SCHEMA_VERSION) {
      throw new Error('文件来自更新版本的应用，请先升级本应用');
    }
    if (!isPlainObject(bundle.data)) throw new Error('账本数据缺失');
    const d = bundle.data;
    for (const key of ['categories', 'plans', 'fixedExpenses', 'transactions']) {
      if (d[key] != null && !Array.isArray(d[key])) throw new Error(`账本字段 ${key} 格式错误`);
    }
    if (d.transactions && d.transactions.length > 200000) throw new Error('消费记录数量异常');
    if (d.transactions) {
      for (const t of d.transactions) {
        if (!isPlainObject(t)) throw new Error('消费记录格式错误');
        if (!t.id || !isValidDateKey(t.date)) throw new Error('存在无效的消费日期');
        if (!Number.isInteger(Number(t.amountCents)) || Number(t.amountCents) < 0) {
          throw new Error('存在无效的消费金额');
        }
      }
    }
    if (d.plans) {
      for (const p of d.plans) {
        if (!/^\d{4}-\d{2}$/.test(String(p.month || ''))) throw new Error('存在无效的预算月份');
      }
    }
    return true;
  }

  function bundleCounts(bundle) {
    const d = bundle.data || {};
    return {
      transactions: (d.transactions || []).length,
      plans: (d.plans || []).length,
      fixedExpenses: (d.fixedExpenses || []).length,
      categories: (d.categories || []).length,
      scope: bundle.scope || 'all',
      month: bundle.month || '',
      exportedAt: bundle.exportedAt || ''
    };
  }

  /* ---------------- 展示辅助 ---------------- */

  function payerLabel(payer, settings) {
    const s = normalizeSettings(settings);
    if (payer === 'me') return s.meName;
    if (payer === 'partner') return s.partnerName;
    if (payer === 'shared') return '共同';
    return '未指定';
  }

  function categoryFor(tx, categories) {
    const cat = (categories || []).find(c => c.id === tx.categoryId);
    return cat || {
      id: tx.categoryId,
      name: tx.categoryName || '其他',
      emoji: '🧩',
      color: '#b4b4cc'
    };
  }

  function sortTransactions(txs) {
    return (txs || []).slice().sort((a, b) => {
      const da = `${a.date} ${a.time || '00:00'}`;
      const db = `${b.date} ${b.time || '00:00'}`;
      if (da !== db) return db.localeCompare(da);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
  }

  function greeting(date) {
    const h = (date || new Date()).getHours();
    if (h < 6) return '夜深啦，早点休息';
    if (h < 9) return '早安，新的一天';
    if (h < 12) return '上午好，今天也一起加油';
    if (h < 14) return '午安，记得好好吃饭';
    if (h < 18) return '下午好，慢慢来就好';
    if (h < 22) return '晚上好，今天辛苦啦';
    return '夜色温柔，早点睡呀';
  }

  function dogMoodFor(todayEntry) {
    if (!todayEntry) return 'happy';
    if (todayEntry.inBudgetPeriod === false) return 'happy';
    if (todayEntry.overCents > 0) return 'sad';
    if (todayEntry.availableCents > 0) {
      const ratio = todayEntry.remainingCents / todayEntry.availableCents;
      if (ratio <= 0.15) return 'warn';
      return 'happy';
    }
    return todayEntry.spentCents > 0 ? 'sad' : 'happy';
  }

  function dateLabelCN(date) {
    if (!isValidDateKey(date)) return date;
    const [, m, d] = date.split('-').map(Number);
    return `${m}月${d}日`;
  }

  function fullDateLabelCN(date) {
    if (!isValidDateKey(date)) return date;
    const [y, m, d] = date.split('-').map(Number);
    return `${y}年${m}月${d}日`;
  }

  function monthLabelCN(month) {
    const [y, m] = String(month).split('-').map(Number);
    return `${y}年${m}月`;
  }

  return {
    SCHEMA_VERSION,
    APP_FORMAT,
    MAX_CENTS,
    SEED_AT,
    PAYERS,
    HISTORICAL_PAYERS,
    DEFAULT_CATEGORIES,
    DEFAULT_SETTINGS,
    // utils
    uuid, deviceId, clone, safeString, toInt, clampCents,
    parseYuan, parseYuanAllowZero, formatYuan, formatSigned, centsToInput, percent,
    // dates
    dateKey, monthKey, isValidDateKey, daysInMonth, addMonths, compareMonth,
    dayKeyOfMonth, dateInMonth, addDays, weekdayLabel, nowTime,
    dateLabelCN, fullDateLabelCN, monthLabelCN, greeting,
    normalizeBudgetStartDate, budgetDayCount,
    // budget
    allocateEvenly, normalizePlan, normalizeFixedExpense, normalizeTransaction,
    normalizeCategory, normalizeSettings, computeMonth, transactionDayMap,
    // stats
    categoryBreakdown, memberBreakdown, dailyTrend, weeklyTotals,
    historySummary, lastMonths, savingsMonths, cumulativeSavings,
    // sync
    stableStringify, compareVersion, mergeData,
    buildBundle, validateBundle, bundleCounts,
    payerLabel, categoryFor, sortTransactions, dogMoodFor,
    liveTransactions, activeExpenses
  };
});
