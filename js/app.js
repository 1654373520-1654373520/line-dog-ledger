/* ============================================================
 * 线条小狗 · 情侣家庭记账本
 * app.js — 界面渲染、交互、PWA、导入导出
 * ============================================================ */
(function () {
  'use strict';

  const C = window.LedgerCore;
  const Crypto = window.LedgerCrypto;
  const DB = window.LedgerDB;
  const VERSION = '1.5.0';
  const THEME_KEY = 'line-dog-ledger-theme';
  const LAST_VIEW_KEY = 'line-dog-ledger-last-view';
  const VIEWS = ['home', 'daily', 'stats', 'settings'];
  const THEMES = [
    { id: 'cream', name: '奶油小狗', note: '暖暖奶油', colors: ['#f7e8d8', '#f2bfc5', '#c6dcef'] },
    { id: 'sakura', name: '樱花小狗', note: '粉粉软软', colors: ['#fbe4e8', '#f0b4bd', '#f7dfa8'] },
    { id: 'sky', name: '晴空小狗', note: '清清爽爽', colors: ['#e6f2fb', '#8fb8d8', '#f5dfa8'] }
  ];
  const THEME_COLORS = { cream: '#f7e8d8', sakura: '#f8dfe4', sky: '#dceaf6' };
  const DEVICE_ID = C.deviceId();

  const state = {
    ready: false,
    view: 'home',
    today: C.dateKey(),
    selectedDate: C.dateKey(),
    statsMonth: C.monthKey(),
    budgetMonth: C.monthKey(),
    settings: C.normalizeSettings(null),
    categories: [],
    plans: [],
    fixedExpenses: [],
    transactions: [],
    meta: {},
    filters: { category: 'all' },
    deferredPrompt: null,
    persisted: false,
    storage: null,
    modalOpen: false,
    lastFocus: null,
    confirmAction: null,
    txEditor: null,
    budgetDraft: null,
    exportDraft: null,
    pendingImport: null,
    pendingMerge: null,
    sessionPassword: '',
    lastTransaction: null
  };

  const els = {};

  /* ============================================================
   * 基础工具
   * ============================================================ */

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function attr(value) { return esc(value); }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function todayKey() { return C.dateKey(new Date()); }

  function currentMonth() { return C.monthKey(new Date()); }

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }

  function safeStorageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* 隐私模式忽略 */ }
  }

  function formatDateTime(iso) {
    if (!iso) return '还没有';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDateCN(date) { return C.dateLabelCN(date); }

  function formatBytes(bytes) {
    if (!bytes || bytes < 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function weekdayShort(date) {
    const full = C.weekdayLabel(date);
    return full.replace('星期', '周');
  }

  function deviceStamp() {
    return { updatedAt: new Date().toISOString(), updatedBy: DEVICE_ID };
  }

  function applyTheme(theme) {
    const id = THEMES.some(t => t.id === theme) ? theme : 'cream';
    document.documentElement.dataset.theme = id;
    safeStorageSet(THEME_KEY, id);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[id] || THEME_COLORS.cream);
  }

  function initialTheme() {
    const saved = safeStorageGet(THEME_KEY);
    return THEMES.some(t => t.id === saved) ? saved : 'cream';
  }

  function refreshToday() {
    const t = todayKey();
    state.today = t;
    if (state.selectedDate > t) state.selectedDate = t;
    if (state.statsMonth > currentMonth()) state.statsMonth = currentMonth();
  }

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  /* ============================================================
   * SVG 图标
   * ============================================================ */

  const ICON_PATHS = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9.5 20v-5h5v5"/>',
    ledger: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    settings: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.37a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.08A1.7 1.7 0 0 0 9 19.37a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.63 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.08A1.7 1.7 0 0 0 4.63 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.63a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.08A1.7 1.7 0 0 0 15 4.63a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.37 9c.24.6.82 1 1.55 1H21a2 2 0 1 1 0 4h-.08a1.7 1.7 0 0 0-1.52 1Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    wallet: '<path d="M4 7a3 3 0 0 1 3-3h11v4"/><path d="M4 7v11a3 3 0 0 0 3 3h13V7H7a3 3 0 0 1-3-3Z"/><path d="M16 13h.01"/>',
    download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    upload: '<path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/>',
    shield: '<path d="M12 3 20 6v6c0 5-3.4 8.2-8 9-4.6-.8-8-4-8-9V6l8-3Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M10.3 3.8 2.6 17.1A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.9L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v5M14 11v5"/>',
    edit: '<path d="M12 20H4v-8L15.5 3.5a2.1 2.1 0 0 1 3 3L7 18"/><path d="m14 5 5 5"/>',
    arrow: '<path d="M5 12h14m0 0-5-5m5 5-5 5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M17.5 14.2a6 6 0 0 1 4 5.8"/>',
    heart: '<path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.4 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.7-3 2 2 0 0 1 1.7-3H19a2 2 0 0 0 2-2 9 9 0 0 0-9-7Z"/><path d="M7.5 11h.01M9.5 7.5h.01M14 6.8h.01M17 9.5h.01"/>',
    tag: '<path d="m20 13-7 7a2 2 0 0 1-2.8 0L3 12.8V3h9.8L20 10.2a2 2 0 0 1 0 2.8Z"/><path d="M8 8h.01"/>',
    database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/><path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 5h4M11 18.5h2"/>',
    install: '<path d="M12 3v10m0 0 4-4m-4 4L8 9"/><rect x="4" y="15" width="16" height="6" rx="2"/>',
    refresh: '<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 9a7 7 0 0 1 11.8-2L20 9M4 15l2.1 2a7 7 0 0 0 11.8-2"/>',
    sparkle: '<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="M19 16v4M17 18h4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    filter: '<path d="M4 5h16l-6 7v5l-4 2v-7L4 5Z"/>',
    reset: '<path d="M4 4v6h6"/><path d="M4.5 10A8 8 0 1 1 5 16"/>',
    file: '<path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5M9 12h6M9 16h6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-3 3 2 2m-5 1 2 2"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
    cloud: '<path d="M6 18a4 4 0 0 1-.6-8A6 6 0 0 1 17 8.3 4.5 4.5 0 0 1 18 18H6Z"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
    arrowDown: '<path d="M12 4v16m0 0 5-5m-5 5-5-5"/>'
  };

  function icon(name, cls) {
    const path = ICON_PATHS[name] || ICON_PATHS.info;
    return `<svg class="${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  }

  /* ============================================================
   * 本地线条小狗图片
   * 原始 14 张 PNG 完整保留在 assets/dogs/；
   * 页面只引用 assets/dogs/transparent/ 下的本地透明 PNG。
   * ============================================================ */

  const DOG_IMAGES = {
    navHomeNormal: { file: 'nav-home-normal.png', alt: '两只小狗依偎在一起', w: 1084, h: 730 },
    navHomeActive: { file: 'nav-home-active.png', alt: '小狗抱着抱枕', w: 380, h: 350 },
    navDiaryNormal: { file: 'nav-diary-normal.png', alt: '白色小狗抱着爱心', w: 374, h: 350 },
    navDiaryActive: { file: 'nav-diary-active.png', alt: '两只小狗抱在一起', w: 324, h: 332 },
    navStatisticsNormal: { file: 'nav-statistics-normal.png', alt: '白色小狗抱着大爱心', w: 372, h: 314 },
    navStatisticsActive: { file: 'nav-statistics-active.png', alt: '两只小狗开心跳舞', w: 384, h: 300 },
    navSettingsNormal: { file: 'nav-settings-normal.png', alt: '棕色小狗趴着休息', w: 348, h: 326 },
    navSettingsActive: { file: 'nav-settings-active.png', alt: '小狗举着扇子', w: 360, h: 378 },
    recentExpense: { file: 'recent-expense.png', alt: '棕色小狗举着两颗爱心', w: 362, h: 362 },
    dailyDetail: { file: 'daily-detail.png', alt: '白色小狗开心地躺着', w: 432, h: 350 },
    categoryStatistics: { file: 'category-statistics.png', alt: '白色小狗戴着派对帽', w: 430, h: 364 },
    familySettings: { file: 'family-settings.png', alt: '棕色小狗笑着挥手', w: 918, h: 722 },
    ourHomeOne: { file: 'our-home-1.png', alt: '戴着鹿角的小白狗', w: 1004, h: 980 },
    ourHomeTwo: { file: 'our-home-2.png', alt: '两只小狗在爱心里拥抱', w: 994, h: 814 }
  };

  function dogArt(key, cls, loading) {
    const item = DOG_IMAGES[key];
    if (!item) return '';
    const alt = attr(item.alt);
    return `<img class="dog-art ${cls || ''}" src="assets/dogs/transparent/${attr(item.file)}" alt="${alt}" width="${item.w}" height="${item.h}" loading="${loading || 'lazy'}" decoding="async" draggable="false">`;
  }

  /* ============================================================
   * 数据与读取
   * ============================================================ */

  function dataSet() {
    return {
      settings: state.settings,
      categories: state.categories,
      plans: state.plans,
      fixedExpenses: state.fixedExpenses,
      transactions: state.transactions
    };
  }

  function activeCategories() {
    return state.categories
      .filter(c => !c.archived)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name, 'zh-CN'));
  }

  function allCategoriesSorted() {
    return state.categories.slice().sort((a, b) => {
      if (!!a.archived !== !!b.archived) return a.archived ? 1 : -1;
      return (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name, 'zh-CN');
    });
  }

  function categoryById(id) {
    return state.categories.find(c => c.id === id) || null;
  }

  function liveTransactions() {
    return state.transactions.filter(t => !t.deletedAt);
  }

  function transactionsForDate(date) {
    return C.sortTransactions(liveTransactions().filter(t => t.date === date));
  }

  function transactionsForMonth(month) {
    return C.sortTransactions(liveTransactions().filter(t => C.dateInMonth(t.date, month)));
  }

  function getBudget(month) {
    return C.computeMonth(month, dataSet(), { today: state.today });
  }

  async function reloadState() {
    const all = await DB.loadAll();
    state.settings = C.normalizeSettings(all.settings);
    state.categories = all.categories
      .map(C.normalizeCategory)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
    state.plans = all.plans.map(C.normalizePlan);
    state.fixedExpenses = all.fixedExpenses.map(C.normalizeFixedExpense);
    state.transactions = all.transactions.map(C.normalizeTransaction);
    state.meta = all.meta || {};
    const latest = C.sortTransactions(liveTransactions())[0];
    state.lastTransaction = latest || null;
    refreshToday();
  }

  async function loadStorageFacts() {
    try {
      state.storage = await DB.storageInfo();
      state.persisted = await DB.isPersisted();
    } catch (_) {
      state.storage = null;
    }
  }

  async function ensurePersistence() {
    if (state.persisted) return;
    try {
      const ok = await DB.requestPersistence();
      if (ok) state.persisted = true;
    } catch (_) { /* 由浏览器决定，不打断记账 */ }
  }

  /* ============================================================
   * 底部导航与页面切换
   * ============================================================ */

  const NAV_ITEMS = [
    { view: 'home', label: '首页', normal: 'navHomeNormal', active: 'navHomeActive' },
    { view: 'daily', label: '每日记账', normal: 'navDiaryNormal', active: 'navDiaryActive' },
    { view: 'stats', label: '月度统计', normal: 'navStatisticsNormal', active: 'navStatisticsActive' },
    { view: 'settings', label: '家庭设置', normal: 'navSettingsNormal', active: 'navSettingsActive' }
  ];

  function navMarkup() {
    return NAV_ITEMS.map(item => `
      <a href="#${item.view}" class="nav-item nav-item--${attr(item.view)} ${state.view === item.view ? 'is-active' : ''}"
         data-nav="${attr(item.view)}" ${state.view === item.view ? 'aria-current="page"' : ''}>
        <span class="nav-icon" aria-hidden="true">
          ${dogArt(item.normal, 'nav-img nav-img--normal', 'eager')}
          ${dogArt(item.active, 'nav-img nav-img--active', 'eager')}
        </span>
        <span class="nav-label">${item.label}</span>
      </a>`).join('');
  }

  function parseView() {
    const raw = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return VIEWS.includes(raw) ? raw : 'home';
  }

  function renderView(options) {
    if (!state.ready) return;
    const opts = options || {};
    const y = window.scrollY;
    let html = '';
    switch (state.view) {
      case 'daily': html = renderDaily(); break;
      case 'stats': html = renderStats(); break;
      case 'settings': html = renderSettings(); break;
      default: html = renderHome();
    }
    els.view.innerHTML = html;
    els.nav.innerHTML = navMarkup();
    if (state.navPulse) {
      const pending = state.navPulse;
      state.navPulse = null;
      pulseNav(pending);
    }
    els.offlineBanner.hidden = navigator.onLine;
    if (opts.scrollTop === 'top') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else if (opts.keepScroll) {
      requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'auto' }));
    }
  }

  function setView(view, options) {
    const opts = options || {};
    if (!VIEWS.includes(view)) view = 'home';
    state.view = view;
    refreshToday();
    if (location.hash !== `#${view}`) {
      if (opts.replace) history.replaceState(null, '', `#${view}`);
      else location.hash = view;
    }
    safeStorageSet(LAST_VIEW_KEY, view);
    closeModal({ silent: true });
    renderView({ scrollTop: 'top' });
  }

  /* ============================================================
   * 首页
   * ============================================================ */

  function statusMessage(entry, budget) {
    if (!budget.hasPlan || !budget.hasIncome) return '先把这个月的收入告诉我，小狗陪你一起安排';
    if (!entry) return '这个月还没有开始记账';
    if (entry.inBudgetPeriod === false) {
      return `每日预算从 ${C.dateLabelCN(budget.budgetStartDate)} 开始，之前的消费只计入月度统计`;
    }
    if (entry.overCents > 0) return `今天超支 ${C.formatYuan(entry.overCents)}，明天会自动补回来`;
    if (entry.availableCents <= 0) return '今天预算用完啦，明天再一起出发';
    const ratio = entry.remainingCents / entry.availableCents;
    if (ratio <= 0.15) return '预算快见底啦，小狗轻轻提醒你一下';
    if (entry.spentCents === 0) return '今天还没有花钱，慢慢来，不用着急';
    return '今天也在好好生活，钱花得刚刚好';
  }

  function txRowMarkup(t, options) {
    const opts = options || {};
    const cat = C.categoryFor(t, state.categories);
    const hasPayer = C.HISTORICAL_PAYERS.includes(t.payer);
    const payer = hasPayer ? C.payerLabel(t.payer, state.settings) : '';
    const payerColor = t.payer === 'me' ? '#e3a0aa' : t.payer === 'partner' ? '#8fb6d8' : '#f0cf82';
    const title = t.note ? t.note : cat.name;
    const metaParts = [];
    if (opts.showDate) metaParts.push(`${formatDateCN(t.date)} ${weekdayShort(t.date)}`);
    else metaParts.push(t.time || '—');
    if (hasPayer) metaParts.push(payer);
    const ariaPayer = hasPayer ? `，${payer}` : '';
    return `
      <button type="button" class="tx-row" data-action="edit-tx" data-id="${attr(t.id)}"
              aria-label="${attr(`${formatDateCN(t.date)} ${title}，${C.formatYuan(t.amountCents)}${ariaPayer}`)}">
        <span class="tx-icon" style="--cat-color:${attr(cat.color)}" aria-hidden="true">
          ${esc(cat.emoji)}
          ${hasPayer ? `<i class="payer-dot" style="--payer-color:${payerColor}"></i>` : ''}
        </span>
        <span class="tx-main">
          <span class="tx-title"><span class="name">${esc(title)}</span>${t.note ? `<span class="badge">${esc(cat.name)}</span>` : ''}</span>
          <span class="tx-meta">${metaParts.map(esc).join('<span class="sep">·</span>')}</span>
        </span>
        <span class="tx-amount">−${C.formatYuan(t.amountCents)}</span>
      </button>`;
  }

  function emptyState(title, body, actionHtml) {
    return `
      <div class="empty-state">
        <div class="empty-mark" aria-hidden="true">${icon('heart')}</div>
        <h3>${esc(title)}</h3>
        <p>${esc(body)}</p>
        ${actionHtml || ''}
      </div>`;
  }

  function renderHome() {
    refreshToday();
    const month = state.today.slice(0, 7);
    const budget = getBudget(month);
    const entry = budget.todayEntry || budget.dayList[0];
    const remaining = entry ? entry.remainingCents : 0;
    const isNegative = remaining < 0;
    const mood = C.dogMoodFor(entry);
    const setupNeeded = !budget.hasPlan || !budget.hasIncome;
    const recent = C.sortTransactions(liveTransactions()).slice(0, 5);
    const dayOfMonth = Number(state.today.slice(8, 10));
    const progress = Math.min(100, Math.round((dayOfMonth / budget.days) * 100));
    const hasOver = budget.totalOverCents > 0;
    const daySpent = entry ? entry.spentCents : 0;
    const saving = budget.savingsCents;

    const amountText = C.formatYuan(Math.abs(remaining), { noSymbol: true });
    const amountDisplay = `${isNegative ? '−' : ''}${amountText}`;
    const amountSizeClass = amountDisplay.length > 13 ? 'is-very-long'
      : amountDisplay.length > 10 ? 'is-long' : '';
    const greet = C.greeting();
    const dateLine = `${C.fullDateLabelCN(state.today)} · ${C.weekdayLabel(state.today)}`;

    return `
      <section class="view home">
        <header class="home-head">
          <div class="home-hello">
            <div class="home-date"><i class="sun"></i>${esc(dateLine)}</div>
            <h1>${esc(greet)}</h1>
            <p class="home-sub">${esc(state.settings.familyName)}的小日子 ${icon('heart', '')}</p>
          </div>
          <div class="home-sticker" aria-hidden="true">
            <div class="home-sticker-frame">${dogArt('navHomeNormal', 'home-sticker-img', 'eager')}</div>
            <span class="home-sticker-note">一起好好生活</span>
          </div>
        </header>

        ${setupNeeded ? `
          <div class="setup-banner">
            <div class="setup-icon">${icon('wallet')}</div>
            <div class="setup-copy"><b>先设置 ${Number(month.slice(5))} 月预算</b><p>录入工资、主动存款和固定开支，今日预算就会自动算好。</p></div>
            <button type="button" class="btn btn-primary btn-sm" data-action="edit-budget">去设置</button>
          </div>` : ''}

        ${hasOver ? `
          <div class="notice-banner danger">
            <div class="notice-icon">${icon('alert')}</div>
            <div class="notice-copy"><b>本月累计超支 ${C.formatYuan(budget.totalOverCents)}</b><p>超支会按天自动扣减后续预算，不用手动调整。</p></div>
          </div>` : ''}

        <article class="budget-hero ${isNegative ? 'is-over' : ''}" aria-label="今日预算概览">
          <div class="budget-top">
            <span class="budget-eyebrow"><i class="dot"></i>今日还能花</span>
            <span class="pill ${isNegative ? 'pill-danger' : 'pill-pink'}">${esc(formatDateCN(state.today))} ${weekdayShort(state.today)}</span>
          </div>
          <div class="budget-amount ${isNegative ? 'is-negative' : ''} ${amountSizeClass}">
            <span class="cur">¥</span>${isNegative ? '−' : ''}${amountText}
          </div>
          <div class="budget-status status-${attr(mood)}">
            <span class="status-mark" aria-hidden="true">${icon('heart')}</span>
            <span>${esc(statusMessage(entry, budget))}</span>
          </div>
          <div class="budget-equation">
            今日可用 <b>${C.formatYuan(entry ? entry.availableCents : 0)}</b>
            <span>=</span> 基础 ${C.formatYuan(entry ? entry.baseCents : 0)}
            <span>+</span> 结转 ${C.formatSigned(entry ? entry.carryInCents : 0)}
          </div>
          <div class="budget-meta">
            <div class="meta-item"><span class="k">今日基础预算</span><span class="v">${C.formatYuan(entry ? entry.baseCents : 0)}</span></div>
            <div class="meta-item"><span class="k">昨日结转</span><span class="v ${entry && entry.carryInCents < 0 ? 'negative' : ''}">${C.formatSigned(entry ? entry.carryInCents : 0)}</span></div>
            <div class="meta-item"><span class="k">今日已花费</span><span class="v">${C.formatYuan(daySpent)}</span></div>
          </div>
          ${entry && entry.overCents > 0 ? `
            <div class="over-ribbon">${icon('alert')}<span>今天超支 <b>${C.formatYuan(entry.overCents)}</b>，可用预算变为负数，明天会先扣减。</span></div>` : ''}
          <div class="budget-actions">
            <button type="button" class="btn btn-main" data-action="add-tx">${icon('plus')} 记一笔</button>
            <button type="button" class="btn btn-sub" data-action="edit-budget">调整预算</button>
          </div>
        </article>

        <div class="month-progress" aria-label="本月进度">
          <span class="label">本月第 ${dayOfMonth} 天</span>
          <span class="track"><span class="fill" style="width:${progress}%"></span></span>
          <span class="label">共 ${budget.days} 天</span>
        </div>
        ${budget.budgetStartMode === 'custom' ? `<p class="budget-period-hint">每日预算从 ${esc(C.dateLabelCN(budget.budgetStartDate))} 开始，共 ${budget.budgetDays} 天；之前的日期不参与每日结转。</p>` : ''}

        <div class="mini-stats">
          <div class="mini-stat">
            <span class="label"><i class="dot income"></i>本月收入</span>
            <span class="val">${C.formatYuan(budget.incomeCents)}</span>
          </div>
          <div class="mini-stat">
            <span class="label"><i class="dot expense"></i>本月支出</span>
            <span class="val">${C.formatYuan(budget.fixedTotalCents + budget.totalSpentCents)}</span>
          </div>
          <div class="mini-stat">
            <span class="label"><i class="dot saving"></i>本月存款</span>
            <span class="val ${saving < 0 ? 'negative' : ''}">${C.formatYuan(saving)}</span>
          </div>
        </div>

        <section class="home-family-card" aria-label="我们的小家">
          <div class="family-card-head">
            <span class="eyebrow">${icon('heart')} Our little home</span>
            <h2>我们的小家</h2>
            <p>${esc(state.settings.meName)} &amp; ${esc(state.settings.partnerName)}，一起把日子过成喜欢的样子。</p>
          </div>
          <div class="family-photos">
            <figure class="family-photo family-photo--one">
              <div class="family-photo-frame">${dogArt('ourHomeOne', 'family-photo-img')}</div>
              <figcaption>一起长大</figcaption>
            </figure>
            <figure class="family-photo family-photo--two">
              <div class="family-photo-frame">${dogArt('ourHomeTwo', 'family-photo-img')}</div>
              <figcaption>抱抱</figcaption>
            </figure>
          </div>
          <div class="family-mini">
            <span><b>${C.formatYuan(saving)}</b><em>本月存款</em></span>
            <span><b class="${budget.disposableRemainingCents < 0 ? 'negative' : ''}">${C.formatYuan(budget.disposableRemainingCents)}</b><em>可支配剩余</em></span>
          </div>
        </section>

        <section class="section">
          <div class="card feature-card recent-card">
            <div class="feature-head">
              <div class="feature-copy">
                <span class="eyebrow">Recent</span>
                <h2>最近消费</h2>
                <button type="button" class="text-link" data-action="go-daily">查看全部 ${icon('chevron')}</button>
              </div>
              <div class="feature-art">${dogArt('recentExpense', 'feature-art-img')}</div>
            </div>
            <div class="feature-rule" aria-hidden="true"></div>
            ${recent.length ? `<div class="tx-list">${recent.map(t => txRowMarkup(t, { showDate: true })).join('')}</div>` :
              emptyState('今天还没有消费', '记下第一笔，小狗会帮你把预算慢慢安排好。', '<button type="button" class="btn btn-primary btn-sm" data-action="add-tx">记第一笔</button>')}
          </div>
        </section>

        <section class="section">
          <div class="section-head">
            <div class="section-title"><h2>这个月的小账本</h2></div>
            <button type="button" class="link-btn" data-action="open-budget-history">每日预算轨迹 ${icon('chevron')}</button>
          </div>
          <div class="card card-pad">
            <div class="monthly-detail-grid">
              <div class="cell"><span class="k">主动存款</span><span class="v">${C.formatYuan(budget.activeSavingsCents)}</span></div>
              <div class="cell"><span class="k">必要固定开支</span><span class="v">${C.formatYuan(budget.fixedTotalCents)}</span></div>
              <div class="cell"><span class="k">可支配预算</span><span class="v">${C.formatYuan(budget.disposableCents)}</span></div>
              <div class="cell"><span class="k">本月累计消费</span><span class="v">${C.formatYuan(budget.totalSpentCents)}</span></div>
              <div class="cell"><span class="k">可支配剩余</span><span class="v ${budget.disposableRemainingCents < 0 ? 'negative' : ''}">${C.formatYuan(budget.disposableRemainingCents)}</span></div>
              <div class="cell"><span class="k">预算起始日</span><span class="v">${budget.budgetStartMode === 'custom' ? esc(C.dateLabelCN(budget.budgetStartDate)) : '每月1日'}</span></div>
            </div>
            <p class="form-hint" style="margin-top:10px">本月存款 = 主动存款 ${C.formatYuan(budget.activeSavingsCents)} + 可支配剩余 ${C.formatYuan(budget.disposableRemainingCents)}。${budget.carryInCents ? `另有上月转入 ${C.formatYuan(budget.carryInCents)} 结余，不重复计入存款。` : ''}</p>
          </div>
        </section>
      </section>`;
  }

  /* ============================================================
   * 每日记账
   * ============================================================ */

  function frequentTemplates(limit) {
    const cutoff = C.addDays(state.today, -60);
    const map = new Map();
    for (const t of liveTransactions()) {
      if (t.date < cutoff) continue;
      const cat = categoryById(t.categoryId);
      const key = `${t.categoryId}|${t.amountCents}|${t.note || ''}`;
      if (!map.has(key)) {
        map.set(key, {
          key, categoryId: t.categoryId, categoryName: cat ? cat.name : t.categoryName,
          amountCents: t.amountCents, note: t.note || '',
          count: 0, lastDate: t.date
        });
      }
      const item = map.get(key);
      item.count++;
      if (t.date > item.lastDate) item.lastDate = t.date;
    }
    return Array.from(map.values())
      .filter(x => x.count >= 2)
      .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate))
      .slice(0, limit || 3);
  }

  function filterOptions() {
    const cats = allCategoriesSorted().filter(c => !c.archived || c.id === state.filters.category);
    return { cats };
  }

  function renderDaily() {
    refreshToday();
    const date = state.selectedDate;
    const month = date.slice(0, 7);
    const budget = getBudget(month);
    const entry = budget.dayList.find(d => d.date === date) || null;
    const dayAll = transactionsForDate(date);
    const filtered = dayAll.filter(t => {
      if (state.filters.category !== 'all' && t.categoryId !== state.filters.category) return false;
      return true;
    });
    const filteredTotal = filtered.reduce((s, t) => s + t.amountCents, 0);
    const total = dayAll.reduce((s, t) => s + t.amountCents, 0);
    const opts = filterOptions();
    const filtersActive = state.filters.category !== 'all';
    const isToday = date === state.today;
    const canNext = date < state.today;
    const templates = frequentTemplates(3);
    const filterCategoryText = state.filters.category !== 'all'
      ? (categoryById(state.filters.category)?.name || '分类')
      : '';
    const inBudgetPeriod = !entry || entry.inBudgetPeriod !== false;
    const entryRemaining = inBudgetPeriod && entry ? entry.remainingCents : 0;
    const remainingText = C.formatYuan(entryRemaining);
    const remainingSizeClass = remainingText.length > 13 ? 'is-very-long'
      : remainingText.length > 10 ? 'is-long' : '';
    const base = inBudgetPeriod && entry ? entry.baseCents : 0;
    const carry = inBudgetPeriod && entry ? entry.carryInCents : 0;
    const available = inBudgetPeriod && entry ? entry.availableCents : 0;

    const nextDate = canNext ? C.addDays(date, 1) : date;
    const resetHtml = filtersActive ? `<button type="button" class="filter-reset" data-action="reset-filters" aria-label="清除筛选">${icon('reset')}</button>` : '';

    return `
      <section class="view daily">
        <header class="page-head daily-head">
          <div>
            <span class="eyebrow">${icon('ledger')} Daily notes</span>
            <h1>每日记账</h1>
            <p class="sub">把每一笔小花费，都变成看得见的生活</p>
          </div>
          <div class="head-side">
            <button type="button" class="icon-btn" data-action="open-search" aria-label="搜索历史消费">${icon('search')}</button>
          </div>
        </header>

        <div class="date-switch">
          <button type="button" class="date-arrow" data-action="date-prev" aria-label="前一天">${icon('left')}</button>
          <label class="date-main" aria-label="选择记账日期">
            <input type="date" id="dayDatePicker" value="${attr(date)}" max="${attr(state.today)}" data-role="day-date" aria-label="选择日期">
            <span class="day-number">${Number(date.slice(8, 10))}</span>
            <span class="date-copy"><b>${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日</b><span>${weekdayShort(date)}</span></span>
            ${isToday ? '<span class="today-tag">今天</span>' : ''}
          </label>
          <button type="button" class="date-arrow" data-action="date-next" data-date="${attr(nextDate)}" ${canNext ? '' : 'disabled'} aria-label="后一天">${icon('right')}</button>
        </div>

        <section class="day-summary" aria-label="当天预算">
          <div class="day-summary-top">
            <div>
              <div class="available-k">当天剩余可用</div>
              <div class="available-v ${entryRemaining < 0 ? 'negative' : ''} ${remainingSizeClass}">${remainingText}</div>
            </div>
            <div class="day-total">当天合计消费<b>${C.formatYuan(total)}</b></div>
          </div>
          <div class="day-meta-grid">
            <div class="cell"><span class="k">当天基础预算</span><span class="v">${C.formatYuan(base)}</span></div>
            <div class="cell"><span class="k">前日结转</span><span class="v ${carry < 0 ? 'negative' : ''}">${C.formatSigned(carry)}</span></div>
            <div class="cell"><span class="k">当天可用</span><span class="v ${available < 0 ? 'negative' : ''}">${C.formatYuan(available)}</span></div>
          </div>
          ${!inBudgetPeriod ? `<div class="day-prestart-tip">${icon('info')} 该日期在预算起始日 ${esc(C.dateLabelCN(budget.budgetStartDate))} 之前，消费只计入月度统计，不参与每日结转。</div>` : ''}
          ${entry && entry.overCents > 0 ? `<div class="day-over-tip">${icon('alert')} 当天超支 ${C.formatYuan(entry.overCents)}，将自动扣减后续日期预算</div>` : ''}
        </section>

        <div class="quick-panel" aria-label="快捷记账">
          ${state.lastTransaction ? `<button type="button" class="quick-chip" data-action="repeat-last">${icon('refresh')} 重复上一笔</button>` : ''}
          ${templates.map((tpl, i) => {
            const cat = categoryById(tpl.categoryId);
            return `<button type="button" class="quick-chip" data-action="quick-template" data-index="${i}" title="最近 ${tpl.count} 次">
              <span class="emoji">${esc(cat ? cat.emoji : '🧩')}</span>${esc(tpl.note || tpl.categoryName)} · ${C.formatYuan(tpl.amountCents, { noSymbol: true })}
            </button>`;
          }).join('')}
          ${!state.lastTransaction && !templates.length ? `<button type="button" class="quick-chip" data-action="add-tx">${icon('plus')} 记下第一笔</button>` : ''}
        </div>

        <div class="filter-bar">
          <span class="select-wrap"><select data-filter="category" aria-label="按分类筛选">
            <option value="all">全部分类</option>
            ${opts.cats.map(c => `<option value="${attr(c.id)}" ${state.filters.category === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('')}
          </select></span>
          ${resetHtml}
        </div>
        ${filtersActive ? `<p class="active-filter-note">已筛选：${esc(filterCategoryText)}</p>` : ''}

        <div class="card day-list-card">
          <div class="day-list-head">
            <div class="day-list-art">${dogArt('dailyDetail', 'day-list-img', 'eager')}</div>
            <div class="day-list-copy">
              <b>${isToday ? '今天的明细' : `${formatDateCN(date)}的明细`}</b>
              <span>${filtered.length} 笔 · ${C.formatYuan(filteredTotal)}</span>
            </div>
          </div>
          ${filtered.length ? `<div class="tx-list">${filtered.map(t => txRowMarkup(t, {})).join('')}</div>` :
            (dayAll.length && filtersActive
              ? emptyState('没有符合筛选的记录', '换一个分类看看，或者清除筛选。', `<button type="button" class="btn btn-soft btn-sm" data-action="reset-filters">清除筛选</button>`)
              : emptyState('这一天还很安静', '不管花了多少，记下来就是认真生活的证据。', `<button type="button" class="btn btn-primary btn-sm" data-action="add-tx">记一笔</button>`))}
        </div>

        <button type="button" class="fab" data-action="add-tx" aria-label="记一笔消费">${icon('plus')} 记一笔</button>
      </section>`;
  }

  /* ============================================================
   * 月度统计
   * ============================================================ */

  function donutMarkup(catStats) {
    const rows = catStats.rows;
    let offset = 0;
    const circles = rows.map(row => {
      const pct = Math.max(0, Math.min(100, row.percent));
      const shown = Math.max(0.4, pct - 0.8);
      const dash = `${shown} ${100 - shown}`;
      const circle = `<circle class="donut-segment" cx="80" cy="80" r="57" pathLength="100"
        stroke="${attr(row.color)}" stroke-dasharray="${dash}" stroke-dashoffset="${-offset}"
        data-action="open-category" data-id="${attr(row.id)}" tabindex="0" role="button"
        aria-label="${attr(`${row.name} ${C.formatYuan(row.amountCents)} 占 ${row.percent}%`)}">
        <title>${esc(row.name)} ${C.formatYuan(row.amountCents)} · ${row.percent}%</title>
      </circle>`;
      offset += pct;
      return circle;
    }).join('');
    return `
      <div class="donut-wrap">
        <svg viewBox="0 0 160 160" role="img" aria-label="消费分类环形图">
          <circle class="donut-track" cx="80" cy="80" r="57" pathLength="100"></circle>
          ${circles}
        </svg>
        <div class="donut-center"><span class="k">日常消费</span><span class="v">${C.formatYuan(catStats.totalCents)}</span><span class="c">点击分类看明细</span></div>
      </div>`;
  }

  function legendMarkup(rows) {
    return `<div class="legend">${rows.map(row => `
      <button type="button" class="legend-item" data-action="open-category" data-id="${attr(row.id)}" aria-label="查看${attr(row.name)}明细">
        <span class="swatch" style="background:${attr(row.color)}"></span>
        <span class="lg-name">${esc(row.name)}</span>
        <span class="lg-val">${C.formatYuan(row.amountCents)}</span>
        <span class="lg-pct">${row.percent}%</span>
      </button>`).join('')}</div>`;
  }

  function trendSvg(rows) {
    const W = 320;
    const H = 132;
    const left = 8;
    const right = 312;
    const top = 12;
    const baseline = 112;
    const max = Math.max(1, ...rows.map(r => r.spentCents));
    const count = rows.length;
    const xOf = i => count <= 1 ? (left + right) / 2 : left + (i / (count - 1)) * (right - left);
    const yOf = v => baseline - (v / max) * (baseline - top);
    const points = rows.map((r, i) => [xOf(i), yOf(r.spentCents)]);
    const linePath = points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${right},${baseline} L${left},${baseline} Z`;
    const labels = [0, Math.floor((count - 1) / 2), count - 1]
      .filter((v, i, arr) => v >= 0 && arr.indexOf(v) === i)
      .map(i => `<text class="axis-label" x="${xOf(i).toFixed(1)}" y="128" text-anchor="${i === 0 ? 'start' : i === count - 1 ? 'end' : 'middle'}">${i + 1}日</text>`)
      .join('');
    const grid = [0, 0.5, 1].map(ratio => {
      const y = top + ratio * (baseline - top);
      return `<line class="grid-line" x1="${left}" y1="${y}" x2="${right}" y2="${y}"></line>`;
    }).join('');
    return `
      <svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="每日消费趋势折线图">
        <defs><linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f2bfc5" stop-opacity=".42"/>
          <stop offset="100%" stop-color="#f2bfc5" stop-opacity="0"/>
        </linearGradient></defs>
        ${grid}
        <path class="area" d="${areaPath}"></path>
        <path class="line" d="${linePath}"></path>
        ${points.map(p => `<circle class="point" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.3"></circle>`).join('')}
        ${labels}
      </svg>`;
  }

  function savingsSparkSvg(history) {
    const W = 320;
    const H = 72;
    const pad = 8;
    const values = history.map(h => h.savingsCents);
    const min = Math.min(0, ...values);
    const max = Math.max(1, ...values, 0);
    const range = Math.max(1, max - min);
    const xOf = i => history.length <= 1 ? W / 2 : pad + (i / (history.length - 1)) * (W - pad * 2);
    const yOf = v => 58 - ((v - min) / range) * 44;
    const pts = values.map((v, i) => [xOf(i), yOf(v)]);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const zeroY = yOf(0);
    return `
      <svg class="savings-spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="近几个月存款变化">
        <line x1="${pad}" y1="${zeroY}" x2="${W - pad}" y2="${zeroY}" stroke="var(--line-strong)" stroke-width="1" stroke-dasharray="3 4"></line>
        <path d="${path}" fill="none" stroke="#62917a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></path>
        ${pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.4" fill="${values[i] >= 0 ? '#fffdf8' : '#fffdf8'}" stroke="${values[i] >= 0 ? '#62917a' : '#d45f62'}" stroke-width="1.6"><title>${esc(C.monthLabelCN(history[i].month))}：${esc(C.formatYuan(values[i]))}</title></circle>`).join('')}
        ${history.map((h, i) => `<text x="${xOf(i).toFixed(1)}" y="70" text-anchor="middle" fill="var(--muted-2)" font-size="8" font-family="var(--font)">${Number(h.month.slice(5))}月</text>`).join('')}
      </svg>`;
  }

  function renderStats() {
    refreshToday();
    const month = state.statsMonth > currentMonth() ? currentMonth() : state.statsMonth;
    state.statsMonth = month;
    const budget = getBudget(month);
    const current = currentMonth();
    const cumulative = C.cumulativeSavings(dataSet(), current, { today: state.today });
    const cumulativeRows = cumulative.rows.slice().reverse();
    const currentMonthLabel = C.monthLabelCN(current);
    const monthTxs = transactionsForMonth(month);
    const catStats = C.categoryBreakdown(monthTxs, state.categories);
    const member = C.memberBreakdown(monthTxs, state.settings);
    const trend = C.dailyTrend(month, state.transactions, budget);
    const weekly = C.weeklyTotals(month, state.transactions);
    const weeklyMax = Math.max(1, ...weekly.map(w => w.spentCents));
    const historyMonths = C.lastMonths(month, 6);
    const history = C.historySummary(historyMonths, dataSet());
    const histMax = Math.max(1, ...history.flatMap(h => [h.incomeCents, h.expenseCents]));
    const hasSpending = catStats.totalCents > 0;
    const nextDisabled = month >= currentMonth();
    const days = budget.days;
    const elapsedDays = month === currentMonth()
      ? Math.max(1, Number(state.today.slice(8, 10)))
      : days;
    const average = Math.round(budget.totalSpentCents / Math.max(1, elapsedDays));
    const fixedPercent = budget.incomeCents ? Math.round((budget.fixedTotalCents / budget.incomeCents) * 100) : 0;
    const dailyPercent = budget.incomeCents ? Math.round((budget.totalSpentCents / budget.incomeCents) * 100) : 0;
    const savingPercent = budget.incomeCents ? Math.round((budget.savingsCents / budget.incomeCents) * 100) : 0;
    const savingsText = C.formatYuan(budget.savingsCents);
    const savingsSizeClass = savingsText.length > 13 ? 'is-very-long'
      : savingsText.length > 10 ? 'is-long' : '';
    const cumulativeText = C.formatYuan(cumulative.totalCents);
    const cumulativeSizeClass = cumulativeText.length > 13 ? 'is-very-long'
      : cumulativeText.length > 10 ? 'is-long' : '';
    const showMember = member.hasHistoricalPayer;
    const memberRows = [
      { key: 'me', avatar: icon('user', 'member-icon') },
      { key: 'partner', avatar: icon('user', 'member-icon') },
      { key: 'shared', avatar: icon('heart', 'member-icon') },
      { key: 'unassigned', avatar: icon('info', 'member-icon') }
    ].filter(row => member[row.key].amountCents > 0);
    const activeSavings = budget.activeSavingsCents;
    const disposableRemaining = budget.disposableRemainingCents;
    const budgetPeriodText = budget.budgetStartMode === 'custom'
      ? `每日预算从 ${C.dateLabelCN(budget.budgetStartDate)} 开始`
      : '每日预算从月初开始';

    return `
      <section class="view stats">
        <header class="page-head stats-head">
          <div>
            <span class="eyebrow">${icon('chart')} Monthly review</span>
            <h1>月度统计</h1>
            <p class="sub">钱去了哪里，一眼就明白</p>
          </div>
        </header>

        <div class="month-switch">
          <button type="button" class="date-arrow" data-action="stats-prev" aria-label="上个月">${icon('left')}</button>
          <div class="month-label"><b>${esc(C.monthLabelCN(month))}</b><span>${hasSpending ? `记录 ${monthTxs.length} 笔日常消费` : '这个月还没有日常消费'} · ${esc(budgetPeriodText)}</span></div>
          <button type="button" class="date-arrow" data-action="stats-next" ${nextDisabled ? 'disabled' : ''} aria-label="下个月">${icon('right')}</button>
        </div>

        <section class="cumulative-card" aria-label="累计总存款">
          <div class="cumulative-main">
            <span class="eyebrow">${icon('heart')} Our little savings</span>
            <div class="cumulative-title">累计总存款</div>
            <div class="cumulative-value ${cumulative.totalCents < 0 ? 'negative' : ''} ${cumulativeSizeClass}">${cumulativeText}</div>
            <p class="cumulative-caption">从开始记账至今 · 共 ${cumulative.recordedMonths} 个月</p>
            <div class="cumulative-split">
              <div>
                <span>本月存款</span>
                <b class="${cumulative.currentMonthCents < 0 ? 'negative' : ''}">${C.formatYuan(cumulative.currentMonthCents)}</b>
                <em>${esc(currentMonthLabel)}</em>
              </div>
              <div>
                <span>历史累计存款</span>
                <b class="${cumulative.historicalCents < 0 ? 'negative' : ''}">${C.formatYuan(cumulative.historicalCents)}</b>
                <em>累计 − 本月</em>
              </div>
            </div>
          </div>
          <div class="cumulative-art">${dogArt('recentExpense', 'cumulative-dog', 'eager')}</div>
        </section>

        <section class="section savings-history-section">
          <div class="section-head">
            <div class="section-title"><h2>每月存款记录</h2></div>
            <span class="tiny muted">共 ${cumulativeRows.length} 个月 · 倒序</span>
          </div>
          <div class="card savings-list-card">
            ${cumulativeRows.length ? cumulativeRows.map(row => `
              <div class="savings-row ${row.month === current ? 'is-current' : ''}">
                <div class="savings-month">
                  <b>${esc(C.monthLabelCN(row.month))}${row.month === current ? '<span class="savings-current">本月</span>' : ''}</b>
                  <span>主动存款 ${C.formatYuan(row.activeSavingsCents)} + 可支配剩余 ${C.formatYuan(row.disposableRemainingCents)}</span>
                </div>
                <div class="savings-amount ${row.savingsCents < 0 ? 'negative' : ''}">${C.formatYuan(row.savingsCents)}</div>
              </div>`).join('') :
              emptyState('还没有存款记录', '设置月度预算或记下一笔消费后，这里会自动汇总每个月的实际存款。')}
          </div>
        </section>

        <section class="savings-hero" aria-label="所选月份存款">
          <div class="k">所选月份实际存款 · ${esc(C.monthLabelCN(month))}</div>
          <div class="v ${budget.savingsCents < 0 ? 'negative' : ''} ${savingsSizeClass}">${savingsText}</div>
          <div class="formula">主动存款 ${C.formatYuan(activeSavings)} + 可支配剩余 ${C.formatYuan(disposableRemaining)}<br>可支配剩余 = 可支配预算 ${C.formatYuan(budget.disposableCents)} − 日常消费 ${C.formatYuan(budget.totalSpentCents)}</div>
          <div class="split">
            <div><span>储蓄率</span><b class="${budget.savingsCents < 0 ? 'negative' : ''}">${budget.incomeCents ? `${savingPercent}%` : '—'}</b></div>
            <div style="text-align:right"><span>本月可支配剩余</span><b class="${disposableRemaining < 0 ? 'negative' : ''}">${C.formatYuan(disposableRemaining)}</b></div>
          </div>
        </section>

        <div class="stat-grid">
          <div class="stat-card"><div class="k"><i style="background:var(--green)"></i>家庭总收入</div><div class="v">${C.formatYuan(budget.incomeCents)}</div><div class="note">两个人 + 其他收入</div></div>
          <div class="stat-card"><div class="k"><i style="background:var(--pink)"></i>主动存款</div><div class="v">${C.formatYuan(activeSavings)}</div><div class="note">已从预算中预先扣除</div></div>
          <div class="stat-card"><div class="k"><i style="background:var(--yellow)"></i>必要固定支出</div><div class="v">${C.formatYuan(budget.fixedTotalCents)}</div><div class="note">占收入 ${fixedPercent}%</div></div>
          <div class="stat-card"><div class="k"><i style="background:var(--pink-deep)"></i>本月日常消费</div><div class="v">${C.formatYuan(budget.totalSpentCents)}</div><div class="note">日均 ${C.formatYuan(average)}</div></div>
          <div class="stat-card"><div class="k"><i style="background:var(--blue-deep)"></i>本月总支出</div><div class="v">${C.formatYuan(budget.totalExpenseCents)}</div><div class="note">固定 + 日常，不含主动存款</div></div>
          <div class="stat-card"><div class="k"><i style="background:var(--green-deep)"></i>本月可支配预算</div><div class="v ${budget.disposableCents < 0 ? 'negative' : ''}">${C.formatYuan(budget.disposableCents)}</div><div class="note">收入 − 主动存款 − 固定开支</div></div>
        </div>

        <section class="section">
          <div class="card donut-card category-card">
            <div class="feature-head">
              <div class="feature-copy">
                <span class="eyebrow">Categories</span>
                <h2>消费分类</h2>
                <p class="feature-sub">不含固定开支</p>
              </div>
              <div class="feature-art">${dogArt('categoryStatistics', 'feature-art-img')}</div>
            </div>
            <div class="feature-rule" aria-hidden="true"></div>
            ${hasSpending ? `
              <div class="donut-layout">
                ${donutMarkup(catStats)}
                ${legendMarkup(catStats.rows)}
              </div>
              <p class="form-hint" style="margin-top:8px">日常消费共 ${C.formatYuan(catStats.totalCents)}，点击任意分类查看明细。</p>` :
              emptyState('还没有可统计的消费', '记下这个月第一笔日常消费，环形图就会亮起来。', '<button type="button" class="btn btn-primary btn-sm" data-action="add-tx">去记一笔</button>')}
          </div>
        </section>

        ${showMember ? `
        <section class="section">
          <div class="section-head"><h2>历史付款人统计</h2><span class="tiny muted">付款人选择已移除</span></div>
          <div class="card card-pad">
            <div class="member-bar" aria-label="历史付款人消费占比">
              ${member.me.percent ? `<span class="me" style="width:${member.me.percent}%"></span>` : ''}
              ${member.partner.percent ? `<span class="partner" style="width:${member.partner.percent}%"></span>` : ''}
              ${member.shared.percent ? `<span class="shared" style="width:${member.shared.percent}%"></span>` : ''}
              ${member.unassigned.percent ? `<span class="unassigned" style="width:${member.unassigned.percent}%"></span>` : ''}
            </div>
            <div class="member-list">
              ${memberRows.map(row => `
                <div class="member-row"><span class="avatar">${row.avatar}</span><span class="m-name">${esc(member[row.key].label)}</span><span class="m-val">${C.formatYuan(member[row.key].amountCents)}</span><span class="m-pct">${member[row.key].percent}%</span></div>`).join('')}
            </div>
            <p class="form-hint" style="margin-top:10px">付款人选择已在 v1.1 移除。历史记录的原付款人仍保留；改版后新增的记录计入「未指定」，不会影响历史统计。</p>
          </div>
        </section>` : ''}

        <section class="section">
          <div class="section-head"><h2>每日消费趋势</h2><span class="tiny muted">${days} 天</span></div>
          <div class="card chart-card">
            ${hasSpending ? `
              ${trendSvg(trend)}
              <div class="chart-caption"><span>最高单日 ${C.formatYuan(Math.max(...trend.map(t => t.spentCents)))}</span><span>点击分类可查看明细</span></div>` :
              `<div class="search-empty">这个月还没有日常消费记录</div>`}
          </div>
        </section>

        <section class="section">
          <div class="section-head"><h2>每周消费</h2><span class="tiny muted">按自然周分段</span></div>
          <div class="card card-pad">
            <div class="week-list">
              ${weekly.map(w => `
                <div class="week-row">
                  <span class="wk">${w.startDay}–${w.endDay}日</span>
                  <span class="bar-track"><span class="bar-fill" style="width:${Math.max(w.spentCents ? 3 : 0, Math.round(w.spentCents / weeklyMax * 100))}%"></span></span>
                  <span class="wk-val">${C.formatYuan(w.spentCents)}</span>
                </div>`).join('')}
            </div>
          </div>
        </section>

        <section class="section">
          <div class="section-head"><h2>近 6 个月收支</h2><span class="tiny muted">收入 / 支出</span></div>
          <div class="card chart-card">
            <div class="history-legend"><span><i style="background:var(--green)"></i>收入</span><span><i style="background:var(--pink)"></i>支出</span></div>
            <div class="history-bars">
              ${history.map(h => `
                <div class="history-col" title="${esc(C.monthLabelCN(h.month))} 收入 ${esc(C.formatYuan(h.incomeCents))} 支出 ${esc(C.formatYuan(h.expenseCents))}">
                  <div class="bars">
                    <span class="bar income" style="height:${Math.max(h.incomeCents ? 3 : 0, Math.round(h.incomeCents / histMax * 100))}%"></span>
                    <span class="bar expense" style="height:${Math.max(h.expenseCents ? 3 : 0, Math.round(h.expenseCents / histMax * 100))}%"></span>
                  </div>
                  <span class="m">${Number(h.month.slice(5))}月</span>
                </div>`).join('')}
            </div>
            <div class="savings-trend">
              <div class="savings-title"><span>存款变化</span><span>虚线为 0</span></div>
              ${savingsSparkSvg(history)}
            </div>
          </div>
        </section>
      </section>`;
  }

  /* ============================================================
   * 设置页
   * ============================================================ */

  function renderSettings() {
    refreshToday();
    const selectedMonth = state.budgetMonth;
    const planBudget = getBudget(selectedMonth);
    const activeCats = activeCategories();
    const archivedCats = state.categories.filter(c => c.archived).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    const currentTheme = document.documentElement.dataset.theme || 'cream';
    const lastBackup = state.meta.lastBackupAt ? formatDateTime(state.meta.lastBackupAt) : '还没有备份';
    const lastImport = state.meta.lastImportAt ? formatDateTime(state.meta.lastImportAt) : '还没有导入';
    const storageLine = state.storage ? `已用 ${formatBytes(state.storage.usage)}${state.storage.quota ? ` / 可用 ${formatBytes(state.storage.quota)}` : ''}` : '由浏览器管理';
    const installed = isStandalone();
    const passwordHint = state.settings.sharePasswordHint ? `提示：${state.settings.sharePasswordHint}` : '设置密码提示与本次会话密码';
    const hasSession = !!state.sessionPassword;

    return `
      <section class="view settings">
        <header class="page-head settings-head">
          <div>
            <span class="eyebrow">${icon('settings')} Our little home</span>
            <h1>家庭设置</h1>
            <p class="sub">把账本调整成你们喜欢的样子</p>
          </div>
        </header>

        <div class="settings-hero">
          <div class="settings-dog-art">${dogArt('familySettings', 'settings-dog-img', 'eager')}</div>
          <div class="family-copy">
            <span class="eyebrow">Our little home</span>
            <h2>${esc(state.settings.familyName)}</h2>
            <p>${esc(state.settings.meName)} &amp; ${esc(state.settings.partnerName)} 的小账本</p>
            <span class="pill pill-pink" style="margin-top:7px">${icon('lock')} 数据只在本机</span>
          </div>
        </div>

        <section class="settings-group">
          <h2>${icon('users')} 家庭资料</h2>
          <form class="card settings-form" data-form="profile">
            <div class="form-field">
              <label class="field-label" for="familyName">家庭账本名称</label>
              <input class="text-input" id="familyName" name="familyName" maxlength="30" required value="${attr(state.settings.familyName)}" placeholder="例如：我们的小家">
            </div>
            <div class="form-row">
              <div class="form-field">
                <label class="field-label" for="meName">我的昵称</label>
                <input class="text-input" id="meName" name="meName" maxlength="16" required value="${attr(state.settings.meName)}">
              </div>
              <div class="form-field">
                <label class="field-label" for="partnerName">女朋友昵称</label>
                <input class="text-input" id="partnerName" name="partnerName" maxlength="16" required value="${attr(state.settings.partnerName)}">
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-block">保存家庭资料</button>
          </form>
        </section>

        <section class="settings-group">
          <h2>${icon('wallet')} 月度预算</h2>
          <div class="card settings-form">
            <div class="form-field">
              <label class="field-label" for="budgetMonth">选择月份 <span class="hint">每个月可单独设置</span></label>
              <input class="select-input" id="budgetMonth" type="month" data-role="budget-month" value="${attr(selectedMonth)}" min="2020-01" max="${attr(C.addMonths(currentMonth(), 12))}">
            </div>
            <div class="budget-total-preview">
              <span>该月可支配预算</span><b>${C.formatYuan(planBudget.disposableCents)}</b>
            </div>
            <p class="form-hint" style="margin-top:6px">收入 ${C.formatYuan(planBudget.incomeCents)} · 主动存款 ${C.formatYuan(planBudget.activeSavingsCents)} · 固定开支 ${C.formatYuan(planBudget.fixedTotalCents)} · ${planBudget.budgetStartMode === 'custom' ? `预算从 ${esc(C.dateLabelCN(planBudget.budgetStartDate))} 开始` : '月初开始'}${planBudget.carryInCents ? ` · 上月转入 ${C.formatYuan(planBudget.carryInCents)}` : ''}</p>
            <button type="button" class="btn btn-soft btn-block" data-action="open-budget">编辑 ${esc(C.monthLabelCN(selectedMonth))} 预算</button>
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('refresh')} 预算结转规则</h2>
          <div class="card settings-card">
            <div class="setting-row">
              <span class="s-icon">${icon('refresh')}</span>
              <span class="s-copy"><b>月末结余转入下月</b><span>默认每月重新开始；开启后只转正结余，不重复计算。</span></span>
              <label class="switch"><input type="checkbox" data-setting="carry" ${state.settings.carryOverMonthEnd ? 'checked' : ''} aria-label="月末结余转入下月"><span class="switch-track"></span></label>
            </div>
            <div class="setting-row" style="border-bottom:0">
              <span class="s-icon">${icon('info')}</span>
              <span class="s-copy"><b>每天自动结转</b><span>当天剩余自动加到次日，超支自动扣减；修改旧账会重新计算后续每一天。</span></span>
            </div>
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('tag')} 消费分类</h2>
          <div class="card category-admin">
            ${activeCats.map(c => `
              <div class="cat-admin-row">
                <span class="cat-emoji" style="--cat-color:${attr(c.color)}">${esc(c.emoji)}</span>
                <span class="cat-name">${esc(c.name)}</span>
                <button type="button" class="mini-icon-btn" data-action="edit-category" data-id="${attr(c.id)}" aria-label="编辑${attr(c.name)}">${icon('edit')}</button>
                <button type="button" class="mini-icon-btn" data-action="archive-category" data-id="${attr(c.id)}" aria-label="归档${attr(c.name)}">${icon('trash')}</button>
              </div>`).join('')}
            ${!activeCats.length ? '<div class="cat-admin-row"><span class="cat-name muted">还没有可用分类，请先新增一个。</span></div>' : ''}
            ${archivedCats.length ? `<div class="archived-head">已归档分类（历史记录仍保留）</div>${archivedCats.map(c => `
              <div class="cat-admin-row">
                <span class="cat-emoji" style="--cat-color:${attr(c.color)};opacity:.55">${esc(c.emoji)}</span>
                <span class="cat-name muted">${esc(c.name)}<span class="archived-tag">已归档</span></span>
                <button type="button" class="mini-icon-btn" data-action="restore-category" data-id="${attr(c.id)}" aria-label="恢复${attr(c.name)}">${icon('refresh')}</button>
              </div>`).join('')}` : ''}
            <div style="padding:12px 0 14px"><button type="button" class="btn btn-soft btn-block" data-action="add-category">${icon('plus')} 新增分类</button></div>
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('palette')} 界面主题</h2>
          <div class="card theme-grid">
            ${THEMES.map(t => `
              <button type="button" class="theme-choice ${currentTheme === t.id ? 'is-active' : ''}" data-action="set-theme" data-theme="${t.id}">
                <span class="check">${icon('check')}</span>
                <span class="swatches">${t.colors.map(c => `<i style="background:${c}"></i>`).join('')}</span>
                <span class="t-name">${t.name}</span>
                <span class="t-note">${t.note}</span>
              </button>`).join('')}
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('shield')} 共享与隐私</h2>
          <div class="card settings-card">
            <button type="button" class="setting-row" data-action="password-settings">
              <span class="s-icon">${icon('key')}</span>
              <span class="s-copy"><b>共享密码</b><span>${esc(passwordHint)}</span></span>
              <span class="s-end">${hasSession ? '<span class="pill pill-green">本次已记住</span>' : `<span class="value">设置</span>${icon('chevron', 'chev')}`}</span>
            </button>
            <div class="setting-row" style="border-bottom:0">
              <span class="s-icon">${icon('lock')}</span>
              <span class="s-copy"><b>密码不会上传或保存明文</b><span>导出时使用 AES-GCM 加密，每部手机的数据只保存在各自 IndexedDB。</span></span>
            </div>
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('database')} 数据备份与共享</h2>
          <div class="card settings-card">
            <button type="button" class="setting-row" data-action="open-export" data-scope="all">
              <span class="s-icon">${icon('download')}</span>
              <span class="s-copy"><b>导出家庭账本</b><span>全部数据 + 加密共享，可发给另一部手机</span></span>
              <span class="s-end">${icon('chevron', 'chev')}</span>
            </button>
            <button type="button" class="setting-row" data-action="open-export" data-scope="month">
              <span class="s-icon">${icon('calendar')}</span>
              <span class="s-copy"><b>导出指定月份</b><span>用于单独备份或核对某个月的账目</span></span>
              <span class="s-end">${icon('chevron', 'chev')}</span>
            </button>
            <button type="button" class="setting-row" data-action="open-import">
              <span class="s-icon">${icon('upload')}</span>
              <span class="s-copy"><b>导入家庭账本</b><span>先预览再合并，不会覆盖本地全部记录</span></span>
              <span class="s-end">${icon('chevron', 'chev')}</span>
            </button>
            <div class="setting-row" style="align-items:flex-start">
              <span class="s-icon">${icon('clock')}</span>
              <span class="s-copy"><b>最近备份</b><span class="backup-time">${esc(lastBackup)}<br>最近导入：${esc(lastImport)}</span></span>
            </div>
            <div class="storage-line"><b>本地存储：</b>${esc(storageLine)} · ${state.persisted ? '持久存储已开启' : '持久存储未确认'}<br>建议每周导出一次备份。浏览器清理站点数据时，本地账本可能被移除。</div>
            ${!state.persisted ? `<div style="padding:0 0 13px"><button type="button" class="btn btn-blue btn-sm btn-block" data-action="request-persistence">${icon('shield')} 申请持久保存</button></div>` : ''}
            <button type="button" class="setting-row is-danger" data-action="open-clear">
              <span class="s-icon">${icon('trash')}</span>
              <span class="s-copy"><b>清空账本</b><span>删除本机的消费、预算和固定开支，需二次确认</span></span>
              <span class="s-end">${icon('chevron', 'chev')}</span>
            </button>
          </div>
        </section>

        <section class="settings-group">
          <h2>${icon('phone')} 安装到手机</h2>
          <div class="install-card">
            <span class="i-icon">${icon('install')}</span>
            <span class="i-copy">
              <b>${installed ? '已经在桌面运行' : '添加到安卓桌面'}</b>
              <span>${installed ? '离线也能记账，数据留在本机' : '用 Chrome 打开，安装后可全屏、离线使用'}</span>
            </span>
            ${!installed && state.deferredPrompt ? '<button type="button" class="btn btn-primary btn-sm" data-action="install-app">安装</button>' : ''}
          </div>
          ${!installed && !state.deferredPrompt ? '<p class="form-hint" style="margin:8px 4px 0">Chrome 右上角菜单 →「添加到主屏幕 / 安装应用」。需要使用 HTTPS 网址或 localhost。</p>' : ''}
        </section>

        <section class="settings-group">
          <h2>${icon('heart')} 关于</h2>
          <div class="card about-card">
            <h3>线条小狗 · 情侣家庭记账本</h3>
            <p>为两个人一起认真生活而做。<br>没有账号、没有云端、没有广告，只有你们的小日子。</p>
            <div class="privacy-note">${icon('shield')}<span>工资、消费、密码提示不会写入 GitHub。GitHub Pages 只托管程序本身；所有账本数据保存在本机浏览器。</span></div>
            <span class="version">v${VERSION} · 本地优先 · PWA</span>
          </div>
        </section>
      </section>`;
  }

  /* ============================================================
   * 弹窗基础
   * ============================================================ */

  let modalHideTimer = null;

  function openModal(options) {
    const opts = options || {};
    if (modalHideTimer) { clearTimeout(modalHideTimer); modalHideTimer = null; }
    if (!state.modalOpen) state.lastFocus = document.activeElement;
    state.modalOpen = true;
    document.body.classList.add('modal-open');
    els.modalOverlay.hidden = false;
    els.modalBox.innerHTML = `
      <div class="modal-handle" aria-hidden="true"></div>
      <div class="modal-head">
        <div class="m-copy">
          <h2 id="modalTitle">${esc(opts.title || '')}</h2>
          ${opts.subtitle ? `<p>${esc(opts.subtitle)}</p>` : ''}
        </div>
        <button type="button" class="modal-close" data-action="close-modal" aria-label="关闭">${icon('close')}</button>
      </div>
      <div class="modal-body">${opts.body || ''}</div>
      ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ''}`;
    els.modalBox.className = `modal-box ${opts.className || ''}`.trim();
    els.modalBox.setAttribute('tabindex', '-1');
    requestAnimationFrame(() => {
      els.modalOverlay.classList.add('is-open');
      const focusEl = opts.focusSelector ? els.modalBox.querySelector(opts.focusSelector) : null;
      if (focusEl && typeof focusEl.focus === 'function') {
        setTimeout(() => focusEl.focus({ preventScroll: true }), 120);
      } else {
        els.modalBox.focus({ preventScroll: true });
      }
    });
  }

  function closeModal(options) {
    const opts = options || {};
    if (!state.modalOpen) return;
    state.modalOpen = false;
    state.confirmAction = null;
    state.txEditor = null;
    state.budgetDraft = null;
    state.exportDraft = null;
    state.pendingImport = null;
    state.pendingMerge = null;
    els.modalOverlay.classList.remove('is-open');
    document.body.classList.remove('modal-open');
    const previous = state.lastFocus;
    state.lastFocus = null;
    if (!opts.silent && previous && previous.isConnected && typeof previous.focus === 'function') {
      setTimeout(() => previous.focus({ preventScroll: true }), 0);
    }
    modalHideTimer = setTimeout(() => {
      if (!state.modalOpen) {
        els.modalOverlay.hidden = true;
        els.modalBox.innerHTML = '';
      }
    }, 210);
  }

  function openConfirm(options) {
    const opts = options || {};
    state.confirmAction = opts.onConfirm || null;
    openModal({
      title: opts.title || '确认操作',
      subtitle: opts.subtitle || '',
      body: `<div class="confirm-icon">${icon(opts.icon || 'alert')}</div><div class="confirm-copy">${opts.message || ''}</div>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="button" class="btn ${opts.danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-action">${esc(opts.confirmText || '确定')}</button>`
    });
  }

  function setFormError(form, message) {
    const box = form.querySelector('.form-error');
    if (!box) { showToast(message, { type: 'error' }); return; }
    box.textContent = message;
    box.classList.add('is-show');
  }

  function clearFormError(form) {
    const box = form.querySelector('.form-error');
    if (box) {
      box.textContent = '';
      box.classList.remove('is-show');
    }
  }

  function setButtonBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="spinner"></span>${esc(label || '处理中')}`;
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
      }
    }
  }

  let toastTimer = null;
  let toastNode = null;

  function showToast(message, options) {
    const opts = options || {};
    const type = opts.type || 'info';
    const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info';
    if (toastNode) {
      toastNode.remove();
      toastNode = null;
    }
    if (toastTimer) clearTimeout(toastTimer);
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    const leading = opts.dog
      ? icon('sparkle', 't-icon')
      : icon(iconName, 't-icon');
    node.innerHTML = `${leading}<span class="t-text">${esc(message)}</span>${opts.actionLabel ? `<button type="button" class="t-action">${esc(opts.actionLabel)}</button>` : ''}`;
    els.toastRoot.appendChild(node);
    toastNode = node;
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      const actionBtn = node.querySelector('.t-action');
      actionBtn.addEventListener('click', async () => {
        actionBtn.disabled = true;
        try { await opts.onAction(); } catch (err) { showToast(err.message || '操作失败', { type: 'error' }); }
        dismissToast(node);
      }, { once: true });
    }
    toastTimer = setTimeout(() => dismissToast(node), opts.duration || (type === 'error' ? 4300 : 3200));
  }

  function dismissToast(node) {
    if (!node || !node.isConnected) return;
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 220);
    if (node === toastNode) toastNode = null;
  }

  /* ============================================================
   * 记一笔
   * ============================================================ */

  function openTransactionEditor(options) {
    const opts = options || {};
    const editing = opts.tx || state.transactions.find(t => t.id === opts.id) || null;
    const active = activeCategories();
    let categoryId = editing ? editing.categoryId : opts.template ? opts.template.categoryId : (active[0] && active[0].id);
    if (categoryId && !active.some(c => c.id === categoryId)) {
      const archived = categoryById(categoryId);
      if (archived) active.push(archived);
    }
    if (!active.length) {
      showToast('请先在家庭设置里新增一个消费分类', { type: 'error' });
      return;
    }
    if (!categoryId) categoryId = active[0].id;
    const date = editing ? editing.date : (opts.date || state.selectedDate || state.today);
    // 付款人选择已移除：编辑历史记录时保留原字段；新记录写 null。
    const payer = editing && C.HISTORICAL_PAYERS.includes(editing.payer) ? editing.payer : null;
    const amountValue = editing ? C.centsToInput(editing.amountCents) : (opts.template ? C.centsToInput(opts.template.amountCents) : '');
    const noteValue = editing ? editing.note : (opts.template ? opts.template.note : '');
    const timeValue = editing ? editing.time : C.nowTime();

    state.txEditor = {
      id: editing ? editing.id : null,
      createdAt: editing ? editing.createdAt : null,
      categoryId,
      payer,
      isEdit: !!editing
    };

    const catButtons = active.map(c => `
      <button type="button" class="cat-pick ${c.id === categoryId ? 'is-active' : ''}" data-action="pick-category" data-id="${attr(c.id)}" aria-pressed="${c.id === categoryId}">
        <span class="tick">${icon('check')}</span>
        <span class="emoji">${esc(c.emoji)}</span>
        <span class="cat-name">${esc(c.name)}</span>
      </button>`).join('');

    openModal({
      title: editing ? '修改这笔消费' : '记一笔',
      subtitle: editing ? '修改后，后续日期的预算会自动重新计算' : '认真生活的每一笔，都值得被记住',
      focusSelector: editing ? null : '#txAmount',
      body: `
        <form id="txForm" data-form="tx" novalidate>
          <div class="form-field">
            <label class="field-label" for="txAmount">消费金额 <span class="hint">人民币 · 精确到分</span></label>
            <div class="amount-field" id="amountField">
              <span class="currency">¥</span>
              <input id="txAmount" name="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${attr(amountValue)}" aria-describedby="amountError">
            </div>
            <div class="field-error" id="amountError"></div>
          </div>

          <div class="form-section">
            <div class="form-section-title"><span>消费分类 <span class="required">*</span></span><span class="hint">可到设置中管理</span></div>
            <div class="category-picker">${catButtons}</div>
          </div>

          <div class="form-section inline-fields">
            <div class="form-field">
              <label class="field-label" for="txDate">日期</label>
              <input class="text-input" id="txDate" name="date" type="date" value="${attr(date)}" max="${attr(state.today)}" required>
            </div>
            <div class="form-field">
              <label class="field-label" for="txTime">时间</label>
              <input class="text-input" id="txTime" name="time" type="time" value="${attr(timeValue)}" required>
            </div>
          </div>

          <div class="form-field" style="margin-top:13px">
            <label class="field-label" for="txNote">备注 <span class="hint">可选，会显示在明细里</span></label>
            <input class="text-input" id="txNote" name="note" type="text" maxlength="200" value="${attr(noteValue)}" placeholder="例如：早餐、奶茶、买菜">
          </div>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        ${editing ? `<button type="button" class="btn btn-danger" data-action="delete-tx" data-id="${attr(editing.id)}" aria-label="删除这笔">${icon('trash')}</button>` : ''}
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="txForm">${editing ? '保存修改' : '记下来'}</button>`
    });
  }

  function validateAndSaveTransaction(form) {
    return (async () => {
      clearFormError(form);
      const amountField = form.querySelector('#amountField');
      const amountError = form.querySelector('#amountError');
      amountField.classList.remove('is-error');
      amountError.textContent = '';
      const amountInput = form.querySelector('#txAmount');
      let amountCents = 0;
      try {
        amountCents = C.parseYuan(amountInput.value);
      } catch (err) {
        amountField.classList.add('is-error');
        amountError.textContent = err.message;
        amountInput.focus();
        return;
      }
      const date = form.querySelector('#txDate').value;
      const time = form.querySelector('#txTime').value || C.nowTime();
      const note = form.querySelector('#txNote').value.trim();
      if (!C.isValidDateKey(date)) {
        setFormError(form, '请选择有效的消费日期');
        return;
      }
      if (date > state.today) {
        setFormError(form, '不能记录未来日期的消费');
        return;
      }
      if (!/^\d{2}:\d{2}$/.test(time)) {
        setFormError(form, '请选择有效的消费时间');
        return;
      }
      const editor = state.txEditor;
      if (!editor) { setFormError(form, '页面状态已失效，请重新打开'); return; }
      const cat = categoryById(editor.categoryId);
      if (!cat) { setFormError(form, '请选择一个消费分类'); return; }

      const submitBtn = els.modalBox.querySelector('button[form="txForm"]');
      setButtonBusy(submitBtn, true, '保存中');
      try {
        const now = new Date().toISOString();
        const tx = C.normalizeTransaction({
          id: editor.id || C.uuid(),
          date,
          time,
          amountCents,
          categoryId: editor.categoryId,
          categoryName: cat.name,
          payer: editor.payer,
          note,
          createdAt: editor.createdAt || now,
          updatedAt: now,
          updatedBy: DEVICE_ID,
          deletedAt: null
        });
        await DB.saveTransaction(tx);
        void ensurePersistence();
        await reloadState();
        closeModal();
        state.selectedDate = date;
        renderView({ keepScroll: true });
        if (editor.isEdit) {
          showToast('这笔消费已经更新，预算也重新算好啦', { type: 'success' });
        } else {
          showToast(`已记下 ${C.formatYuan(amountCents)}，小狗为你开心`, { type: 'success', dog: true });
        }
      } catch (err) {
        setButtonBusy(submitBtn, false);
        setFormError(form, err.message || '保存失败，请稍后重试');
      }
    })();
  }

  function confirmDeleteTransaction(id) {
    const tx = state.transactions.find(t => t.id === id);
    if (!tx) return;
    openConfirm({
      title: '删除这笔消费？',
      message: `将删除 <b>${esc(tx.note || (categoryById(tx.categoryId)?.name || '这笔消费'))}</b> ${C.formatYuan(tx.amountCents)}。<br>删除后后续预算会立即重算，也可以在提示里撤销。`,
      confirmText: '删除',
      danger: true,
      icon: 'trash',
      onConfirm: async () => {
        const now = new Date().toISOString();
        const latest = await DB.get('transactions', id);
        if (!latest) throw new Error('记录不存在');
        await DB.put('transactions', { ...latest, deletedAt: now, updatedAt: now, updatedBy: DEVICE_ID });
        await reloadState();
        closeModal();
        renderView({ keepScroll: true });
        showToast('已删除这笔消费', {
          type: 'success',
          actionLabel: '撤销',
          duration: 6000,
          onAction: async () => {
            const current = await DB.get('transactions', id);
            if (!current) throw new Error('记录已经不存在');
            const now2 = new Date().toISOString();
            await DB.put('transactions', { ...current, deletedAt: null, updatedAt: now2, updatedBy: DEVICE_ID });
            await reloadState();
            renderView({ keepScroll: true });
            showToast('已恢复这笔消费', { type: 'success' });
          }
        });
      }
    });
  }

  /* ============================================================
   * 历史搜索
   * ============================================================ */

  function searchTransactions(query) {
    const q = String(query || '').trim().toLowerCase();
    let list = C.sortTransactions(liveTransactions());
    if (q) {
      list = list.filter(t => {
        const cat = C.categoryFor(t, state.categories);
        const payer = C.payerLabel(t.payer, state.settings);
        const hay = [
          t.note, cat.name, t.date, t.time, payer,
          C.formatYuan(t.amountCents), C.centsToInput(t.amountCents), String(t.amountCents)
        ].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }
    return list.slice(0, q ? 80 : 30);
  }

  function searchResultsMarkup(query) {
    const results = searchTransactions(query);
    if (!results.length) {
      return `<div class="search-empty">${esc(String(query || '').trim() ? '没有找到相关消费，换个关键词试试。' : '还没有历史消费记录。')}</div>`;
    }
    return `<div class="search-count">${results.length} 条${String(query || '').trim() ? '搜索结果' : '最近记录'} · 点击可修改</div>
      <div class="tx-list">${results.map(t => txRowMarkup(t, { showDate: true })).join('')}</div>`;
  }

  function openSearchModal() {
    openModal({
      title: '搜索历史消费',
      subtitle: '备注、分类、金额、日期都可以搜',
      focusSelector: '#historySearch',
      body: `
        <div class="search-box">
          ${icon('search')}
          <input id="historySearch" type="search" inputmode="search" placeholder="例如：奶茶、120、11月" data-role="history-search" autocomplete="off" aria-label="搜索历史消费">
        </div>
        <div id="searchResults" class="search-results">${searchResultsMarkup('')}</div>`,
      footer: `<button type="button" class="btn btn-soft" data-action="close-modal">关闭</button>`
    });
  }

  /* ============================================================
   * 月度预算编辑
   * ============================================================ */

  function openBudgetEditor(month) {
    const m = /^\d{4}-\d{2}$/.test(month || '') ? month : currentMonth();
    const plan = state.plans.find(p => p.month === m && !p.deletedAt);
    const expenses = state.fixedExpenses
      .filter(e => e.month === m && !e.deletedAt)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    state.budgetDraft = {
      month: m,
      incomes: {
        me: plan ? C.centsToInput(plan.incomesCents.me) : '',
        partner: plan ? C.centsToInput(plan.incomesCents.partner) : '',
        other: plan ? C.centsToInput(plan.incomesCents.other) : ''
      },
      savings: plan ? C.centsToInput(plan.savingsCents) : '',
      startMode: plan ? plan.budgetStartMode : 'month',
      startDate: plan ? plan.budgetStartDate : `${m}-01`,
      exists: !!plan,
      expenses: expenses.map(e => ({
        ...C.clone(e),
        amountInput: C.centsToInput(e.amountCents),
        isNew: false
      })),
      removed: []
    };
    renderBudgetModal();
  }

  function budgetExpenseRows() {
    const draft = state.budgetDraft;
    if (!draft) return '';
    if (!draft.expenses.length) return '<div class="fixed-empty">还没有固定开支，可以在下面添加房租、水电、通讯费等。</div>';
    return draft.expenses.map(e => `
      <div class="fixed-item">
        <div class="fixed-row with-note">
          <input type="text" data-expense-id="${attr(e.id)}" data-expense-field="name" value="${attr(e.name)}" maxlength="50" placeholder="名称，如房租" aria-label="固定开支名称">
          <input type="text" inputmode="decimal" data-expense-id="${attr(e.id)}" data-expense-field="amount" value="${attr(e.amountInput)}" placeholder="金额" aria-label="固定开支金额">
          <button type="button" class="rm-btn" data-action="budget-remove-expense" data-id="${attr(e.id)}" aria-label="删除${attr(e.name)}">${icon('trash')}</button>
        </div>
        <input class="fixed-note" type="text" data-expense-id="${attr(e.id)}" data-expense-field="note" value="${attr(e.note || '')}" maxlength="200" placeholder="备注（可选）" aria-label="固定开支备注">
      </div>`).join('');
  }

  function budgetBodyMarkup() {
    const draft = state.budgetDraft;
    const daysInMonth = C.daysInMonth(draft.month);
    const minDate = `${draft.month}-01`;
    const maxDate = `${draft.month}-${String(daysInMonth).padStart(2, '0')}`;
    const startDate = C.normalizeBudgetStartDate(draft.month, draft.startDate);
    const activeDays = C.budgetDayCount(draft.month, startDate);
    const custom = draft.startMode === 'custom';
    const isCurrent = draft.month === currentMonth();
    return `
      <form id="budgetForm" data-form="budget" novalidate>
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px">
          <span class="budget-month-badge">${icon('calendar')} ${esc(C.monthLabelCN(draft.month))} · ${daysInMonth} 天</span>
          <span class="tiny muted">每个月单独设置</span>
        </div>
        <div class="income-grid">
          <div class="income-row">
            <label for="incomeMe">我的工资</label>
            <span class="input-with-unit"><span class="unit">¥</span><input id="incomeMe" data-budget-field="me" type="text" inputmode="decimal" value="${attr(draft.incomes.me)}" placeholder="0.00"></span>
          </div>
          <div class="income-row">
            <label for="incomePartner">女朋友工资</label>
            <span class="input-with-unit"><span class="unit">¥</span><input id="incomePartner" data-budget-field="partner" type="text" inputmode="decimal" value="${attr(draft.incomes.partner)}" placeholder="0.00"></span>
          </div>
          <div class="income-row">
            <label for="incomeOther">其他收入</label>
            <span class="input-with-unit"><span class="unit">¥</span><input id="incomeOther" data-budget-field="other" type="text" inputmode="decimal" value="${attr(draft.incomes.other)}" placeholder="0.00"></span>
          </div>
        </div>

        <div class="budget-savings-box">
          <div class="budget-savings-copy">
            <b>主动存款</b>
            <span>先存起来，不参与日常消费</span>
          </div>
          <span class="input-with-unit"><span class="unit">¥</span><input id="budgetSavings" data-budget-field="savings" type="text" inputmode="decimal" value="${attr(draft.savings)}" placeholder="0.00" aria-label="主动存款"></span>
        </div>

        <div class="form-section budget-start-section">
          <div class="form-section-title"><span>预算起始方式</span><span class="hint">决定每日预算从哪天开始分配</span></div>
          <div class="start-mode-grid">
            <label class="start-mode-option ${!custom ? 'is-active' : ''}" data-start-option="month">
              <input type="radio" name="budgetStartMode" value="month" ${!custom ? 'checked' : ''}>
              <span><b>从月初开始</b><small>1 日至月末，共 ${daysInMonth} 天</small></span>
            </label>
            <label class="start-mode-option ${custom ? 'is-active' : ''}" data-start-option="custom">
              <input type="radio" name="budgetStartMode" value="custom" ${custom ? 'checked' : ''}>
              <span><b>自定义起始日</b><small>起始日前不参与每日预算</small></span>
            </label>
          </div>
          <div id="budgetCustomStart" class="custom-start-box" ${custom ? '' : 'hidden'}>
            <div class="custom-start-head">
              <label class="field-label" for="budgetStartDate">预算起始日期 <span class="hint">只能在 ${esc(C.monthLabelCN(draft.month))} 内</span></label>
              ${isCurrent ? `<button type="button" class="btn btn-soft btn-sm" data-action="budget-start-today">设为今天</button>` : ''}
            </div>
            <input class="text-input" id="budgetStartDate" type="date" value="${attr(startDate)}" min="${attr(minDate)}" max="${attr(maxDate)}" data-role="budget-start-date">
            <p class="form-hint" style="margin-top:6px">预算按 <b id="budgetPeriodDays">${activeDays}</b> 天分配；起始日前的历史消费仍计入月度统计，但不参与每日结转。</p>
          </div>
        </div>

        <div class="fixed-label-row"><span>必要固定开支</span><span>金额</span></div>
        <div class="fixed-list">${budgetExpenseRows()}</div>

        <div class="add-fixed">
          <div class="form-section-title" style="margin-bottom:6px"><span>添加固定开支</span><span class="hint">自定义分类</span></div>
          <div class="add-grid">
            <input id="newFixedName" type="text" maxlength="50" placeholder="名称，如房租" aria-label="新固定开支名称">
            <input id="newFixedAmount" type="text" inputmode="decimal" placeholder="金额" aria-label="新固定开支金额">
          </div>
          <div class="note-row">
            <input id="newFixedNote" type="text" maxlength="200" placeholder="备注（可选）" aria-label="新固定开支备注">
            <button type="button" class="btn btn-soft btn-sm" data-action="budget-add-expense">${icon('plus')} 添加</button>
          </div>
        </div>

        <div class="budget-total-preview">
          <span>可支配预算 = 收入 − 主动存款 − 固定开支</span><b id="budgetTotalPreview">—</b>
        </div>
        <p class="form-hint" style="margin-top:5px" id="budgetDailyPreview">—</p>
        <div class="form-error" role="alert"></div>
      </form>`;
  }

  function renderBudgetModal() {
    if (!state.budgetDraft) return;
    openModal({
      title: '月度预算设置',
      subtitle: '先存下主动存款，再扣必要支出，剩下按起始日分配',
      body: budgetBodyMarkup(),
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="budgetForm">保存本月预算</button>`
    });
    updateBudgetPreview();
  }

  function syncBudgetDraftFromDom() {
    const draft = state.budgetDraft;
    if (!draft) return;
    ['me', 'partner', 'other'].forEach(k => {
      const input = els.modalBox.querySelector(`[data-budget-field="${k}"]`);
      if (input) draft.incomes[k] = input.value;
    });
    const savings = els.modalBox.querySelector('[data-budget-field="savings"]');
    if (savings) draft.savings = savings.value;
    const mode = els.modalBox.querySelector('input[name="budgetStartMode"]:checked');
    if (mode) draft.startMode = mode.value === 'custom' ? 'custom' : 'month';
    const startDate = els.modalBox.querySelector('#budgetStartDate');
    if (startDate) draft.startDate = startDate.value;
    for (const e of draft.expenses) {
      const name = els.modalBox.querySelector(`[data-expense-id="${e.id}"][data-expense-field="name"]`);
      const amount = els.modalBox.querySelector(`[data-expense-id="${e.id}"][data-expense-field="amount"]`);
      const note = els.modalBox.querySelector(`[data-expense-id="${e.id}"][data-expense-field="note"]`);
      if (name) e.name = name.value;
      if (amount) e.amountInput = amount.value;
      if (note) e.note = note.value;
    }
  }

  function readBudgetPreview() {
    if (!state.budgetDraft) return null;
    let income = 0;
    let validIncome = true;
    for (const k of ['me', 'partner', 'other']) {
      const input = els.modalBox.querySelector(`[data-budget-field="${k}"]`);
      const raw = input ? input.value : state.budgetDraft.incomes[k];
      try { income += C.parseYuanAllowZero(raw); } catch (_) { validIncome = false; }
    }
    let savings = 0;
    let validSavings = true;
    const savingsInput = els.modalBox.querySelector('[data-budget-field="savings"]');
    try { savings = C.parseYuanAllowZero(savingsInput ? savingsInput.value : state.budgetDraft.savings); }
    catch (_) { validSavings = false; }
    let fixed = 0;
    let validFixed = true;
    for (const e of state.budgetDraft.expenses) {
      const input = els.modalBox.querySelector(`[data-expense-id="${e.id}"][data-expense-field="amount"]`);
      const raw = input ? input.value : e.amountInput;
      if (!String(raw || '').trim()) continue;
      try { fixed += C.parseYuan(raw); } catch (_) { validFixed = false; }
    }
    const modeEl = els.modalBox.querySelector('input[name="budgetStartMode"]:checked');
    const mode = modeEl ? modeEl.value : state.budgetDraft.startMode;
    const dateEl = els.modalBox.querySelector('#budgetStartDate');
    const selectedDate = dateEl ? dateEl.value : state.budgetDraft.startDate;
    let startDate = `${state.budgetDraft.month}-01`;
    let validStart = true;
    if (mode === 'custom') {
      validStart = C.isValidDateKey(selectedDate) && selectedDate.slice(0, 7) === state.budgetDraft.month;
      startDate = validStart ? selectedDate : '';
    }
    const activeDays = validStart ? C.budgetDayCount(state.budgetDraft.month, startDate) : 0;
    return {
      income,
      savings,
      fixed,
      disposable: income - savings - fixed,
      validIncome,
      validSavings,
      validFixed,
      validStart,
      mode,
      startDate,
      activeDays,
      days: C.daysInMonth(state.budgetDraft.month)
    };
  }

  function updateBudgetPreview() {
    const preview = readBudgetPreview();
    if (!preview) return;
    const total = els.modalBox.querySelector('#budgetTotalPreview');
    const daily = els.modalBox.querySelector('#budgetDailyPreview');
    const periodDays = els.modalBox.querySelector('#budgetPeriodDays');
    const valid = preview.validIncome && preview.validSavings && preview.validFixed && preview.validStart;
    if (total) total.textContent = valid ? C.formatYuan(preview.disposable) : '检查输入';
    if (periodDays) periodDays.textContent = String(preview.activeDays);
    if (daily) {
      if (!valid) {
        daily.textContent = !preview.validStart
          ? '自定义起始日期必须在本月内。'
          : '请检查工资、主动存款和固定开支金额格式。';
      } else if (preview.disposable <= 0) {
        daily.textContent = '可支配预算不大于 0，保存后每日预算会为 0 或负数，请谨慎检查。';
      } else {
        const allocated = C.allocateEvenly(preview.disposable, preview.activeDays);
        daily.textContent = `约 ${C.formatYuan(allocated[0] || 0)} / 天 · 按 ${preview.activeDays} 天分配（${preview.mode === 'custom' ? `${C.dateLabelCN(preview.startDate)} 至月末` : '月初至月末'}），分币余数会自动分到前几日。`;
      }
    }
  }

  async function handleBudgetSubmit(form) {
    clearFormError(form);
    syncBudgetDraftFromDom();
    const draft = state.budgetDraft;
    if (!draft) return;
    let me; let partner; let other; let savings;
    try {
      me = C.parseYuanAllowZero(draft.incomes.me);
      partner = C.parseYuanAllowZero(draft.incomes.partner);
      other = C.parseYuanAllowZero(draft.incomes.other);
      savings = C.parseYuanAllowZero(draft.savings);
    } catch (err) {
      setFormError(form, `金额格式不正确：${err.message}`);
      return;
    }
    let startMode = draft.startMode === 'custom' ? 'custom' : 'month';
    let startDate = `${draft.month}-01`;
    if (startMode === 'custom') {
      if (!C.isValidDateKey(draft.startDate) || draft.startDate.slice(0, 7) !== draft.month) {
        setFormError(form, '预算起始日期必须在本月内，请重新选择');
        return;
      }
      startDate = draft.startDate;
    }
    const active = [];
    for (const e of draft.expenses) {
      const name = String(e.name || '').trim();
      if (!name) {
        setFormError(form, '每个固定开支都需要填写名称');
        return;
      }
      let amount;
      try { amount = C.parseYuan(e.amountInput); } catch (err) {
        setFormError(form, `「${name}」的金额不正确：${err.message}`);
        return;
      }
      active.push({ ...e, name, amountCents: amount });
    }
    const now = new Date().toISOString();
    const plan = C.normalizePlan({
      month: draft.month,
      incomesCents: { me, partner, other },
      savingsCents: savings,
      budgetStartMode: startMode,
      budgetStartDate: startDate,
      updatedAt: now,
      updatedBy: DEVICE_ID
    });
    const expenses = [];
    for (const e of active) {
      expenses.push(C.normalizeFixedExpense({
        id: e.id,
        month: draft.month,
        name: e.name,
        amountCents: e.amountCents,
        note: String(e.note || '').trim(),
        updatedAt: now,
        updatedBy: DEVICE_ID,
        deletedAt: null
      }));
    }
    for (const e of draft.removed) {
      expenses.push(C.normalizeFixedExpense({
        ...e,
        amountCents: e.amountCents || 0,
        updatedAt: now,
        updatedBy: DEVICE_ID,
        deletedAt: now
      }));
    }
    const submitBtn = els.modalBox.querySelector('button[form="budgetForm"]');
    setButtonBusy(submitBtn, true, '保存中');
    try {
      await DB.saveBudget(plan, expenses);
      void ensurePersistence();
      await reloadState();
      closeModal();
      state.budgetMonth = draft.month;
      renderView({ keepScroll: true });
      showToast(`${C.monthLabelCN(draft.month)}预算已保存，首页和月度统计会自动更新`, { type: 'success' });
    } catch (err) {
      setButtonBusy(submitBtn, false);
      setFormError(form, err.message || '保存失败，请稍后重试');
    }
  }

  /* ============================================================
   * 分类管理
   * ============================================================ */

  const PALETTE = ['#ef9f9f', '#e7bd68', '#f0a06b', '#c3a5e2', '#8fb6e8', '#e8a4c0',
    '#8ec6b8', '#85b6a8', '#ce9d7b', '#b4b4cc', '#d7a7a0', '#9fa8d8'];
  const EMOJI_SUGGESTIONS = ['🍚', '🍜', '🧋', '🛍️', '🚌', '🎁', '💧', '🩹', '🏠', '🧸', '🧻', '🍰'];

  function openCategoryEditor(id) {
    const existing = id ? categoryById(id) : null;
    state.categoryDraft = {
      id: existing ? existing.id : null,
      name: existing ? existing.name : '',
      emoji: existing ? existing.emoji : '🍚',
      color: existing ? existing.color : PALETTE[0],
      sort: existing ? existing.sort : Math.max(0, ...state.categories.map(c => c.sort || 0)) + 10
    };
    renderCategoryModal();
  }

  function renderCategoryModal() {
    const draft = state.categoryDraft;
    if (!draft) return;
    openModal({
      title: draft.id ? '编辑消费分类' : '新增消费分类',
      subtitle: '名称、手绘小图标和颜色都可以自己改',
      body: `
        <form id="categoryForm" data-form="category" novalidate>
          <div class="form-field">
            <label class="field-label" for="catName">分类名称</label>
            <input class="text-input" id="catName" name="name" maxlength="20" required value="${attr(draft.name)}" placeholder="例如：零食、宠物、旅行">
          </div>
          <div class="form-section inline-fields">
            <div class="form-field">
              <label class="field-label" for="catEmoji">图标</label>
              <input class="text-input emoji-input" id="catEmoji" name="emoji" maxlength="8" value="${attr(draft.emoji)}" aria-label="分类图标">
              <div class="emoji-suggestions">${EMOJI_SUGGESTIONS.map(e => `<button type="button" data-action="pick-emoji" data-emoji="${attr(e)}">${e}</button>`).join('')}</div>
            </div>
            <div class="form-field">
              <label class="field-label">颜色</label>
              <div class="color-grid">${PALETTE.map(c => `<button type="button" class="color-option ${draft.color === c ? 'is-active' : ''}" data-action="pick-color" data-color="${c}" style="background:${c}" aria-label="颜色 ${c}"></button>`).join('')}</div>
            </div>
          </div>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="categoryForm">${draft.id ? '保存分类' : '添加分类'}</button>`
    });
  }

  async function handleCategorySubmit(form) {
    clearFormError(form);
    const draft = state.categoryDraft;
    if (!draft) return;
    const name = form.querySelector('#catName').value.trim();
    const emoji = form.querySelector('#catEmoji').value.trim() || '🧩';
    if (!name) { setFormError(form, '请填写分类名称'); return; }
    if (name.length > 20) { setFormError(form, '分类名称最多 20 个字'); return; }
    const duplicate = state.categories.find(c => c.id !== draft.id && c.name === name && !c.archived);
    if (duplicate) { setFormError(form, '已有同名分类，请换一个名字'); return; }
    const now = new Date().toISOString();
    const cat = C.normalizeCategory({
      id: draft.id || C.uuid(),
      name,
      emoji,
      color: draft.color,
      sort: draft.sort,
      archived: false,
      updatedAt: now,
      updatedBy: DEVICE_ID
    });
    const submitBtn = els.modalBox.querySelector('button[form="categoryForm"]');
    setButtonBusy(submitBtn, true, '保存中');
    try {
      await DB.put('categories', cat);
      await reloadState();
      closeModal();
      renderView({ keepScroll: true });
      showToast(draft.id ? '分类已更新' : '新分类已添加', { type: 'success' });
    } catch (err) {
      setButtonBusy(submitBtn, false);
      setFormError(form, err.message || '保存失败');
    }
  }

  function archiveCategory(id) {
    const cat = categoryById(id);
    if (!cat) return;
    const active = activeCategories();
    if (active.length <= 1) {
      showToast('至少要保留一个可用分类', { type: 'error' });
      return;
    }
    openConfirm({
      title: '归档这个分类？',
      message: `「<b>${esc(cat.name)}</b>」将不再出现在记账选择里。<br>已有的历史消费记录会保留，并继续出现在统计中。`,
      confirmText: '归档',
      danger: true,
      icon: 'trash',
      onConfirm: async () => {
        const now = new Date().toISOString();
        await DB.put('categories', { ...cat, archived: true, updatedAt: now, updatedBy: DEVICE_ID });
        await reloadState();
        closeModal();
        renderView({ keepScroll: true });
        showToast('分类已归档，历史记录保留', { type: 'success' });
      }
    });
  }

  async function restoreCategory(id) {
    const cat = categoryById(id);
    if (!cat) return;
    const now = new Date().toISOString();
    await DB.put('categories', { ...cat, archived: false, updatedAt: now, updatedBy: DEVICE_ID });
    await reloadState();
    renderView({ keepScroll: true });
    showToast('分类已恢复', { type: 'success' });
  }

  /* ============================================================
   * 共享密码设置
   * ============================================================ */

  function openPasswordSettings() {
    openModal({
      title: '共享密码设置',
      subtitle: '只用于导出文件加密，不会上传，也不会保存明文',
      body: `
        <form id="passwordForm" data-form="password" novalidate>
          <div class="success-box">${icon('shield')}<span>AES-GCM 加密 · PBKDF2 密钥派生<br>密码会由 Web Crypto 在本机处理，导出的 JSON 里只有密文。</span></div>
          <div class="form-field" style="margin-top:14px">
            <label class="field-label" for="shareHint">密码提示 <span class="hint">会随账本设置保存，请勿写完整密码</span></label>
            <input class="text-input" id="shareHint" name="hint" maxlength="50" value="${attr(state.settings.sharePasswordHint || '')}" placeholder="例如：我们第一次约会的日期">
          </div>
          <div class="form-field">
            <label class="field-label" for="sessionPwd">本次会话密码 <span class="hint">关闭网页后清空</span></label>
            <input class="text-input" id="sessionPwd" name="password" type="password" minlength="6" autocomplete="new-password" placeholder="${state.sessionPassword ? '已记住，留空则不修改' : '至少 6 个字符'}">
          </div>
          ${state.sessionPassword ? `<label class="check-row"><input type="checkbox" id="clearSessionPwd"><span class="check-copy">清除本次会话记住的密码<span>不会影响已经导出的文件</span></span></label>` : ''}
          <p class="form-hint">出于安全考虑，应用不会把密码保存到 IndexedDB / LocalStorage。下次导出时需要重新输入，除非仍在使用同一个页面会话。</p>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="passwordForm">保存设置</button>`
    });
  }

  async function handlePasswordSubmit(form) {
    clearFormError(form);
    const hint = form.querySelector('#shareHint').value.trim();
    const password = form.querySelector('#sessionPwd').value;
    const clear = form.querySelector('#clearSessionPwd');
    if (password && password.length < 6) {
      setFormError(form, '共享密码至少需要 6 个字符');
      return;
    }
    if (clear && clear.checked) state.sessionPassword = '';
    if (password) state.sessionPassword = password;
    const now = new Date().toISOString();
    const settings = C.normalizeSettings({
      ...state.settings,
      sharePasswordHint: hint,
      updatedAt: now,
      updatedBy: DEVICE_ID
    });
    try {
      await DB.put('settings', settings);
      await reloadState();
      closeModal();
      renderView({ keepScroll: true });
      showToast('共享密码设置已保存' + (password ? '，本次会话可使用' : ''), { type: 'success' });
    } catch (err) {
      setFormError(form, err.message || '保存失败');
    }
  }

  /* ============================================================
   * 导出
   * ============================================================ */

  function openExportModal(scope, month) {
    state.exportDraft = {
      scope: scope === 'month' ? 'month' : 'all',
      month: month || state.statsMonth || currentMonth(),
      encrypt: true,
      useSession: !!state.sessionPassword
    };
    renderExportModal();
  }

  function exportScopeCopy(scope) {
    return scope === 'month' ? '仅所选月份，便于单月核对与备份' : '全部预算、消费、分类和设置';
  }

  function renderExportModal() {
    const draft = state.exportDraft;
    if (!draft) return;
    const encrypt = draft.encrypt;
    const useSession = draft.useSession && !!state.sessionPassword;
    openModal({
      title: '导出家庭账本',
      subtitle: '可加密后通过微信、蓝牙或文件传输发给另一部手机',
      body: `
        <form id="exportForm" data-form="export" novalidate>
          <div class="form-section" style="margin-top:0">
            <div class="form-section-title"><span>导出范围</span></div>
            <div class="scope-options">
              <label class="scope-option ${draft.scope === 'all' ? 'is-active' : ''}">
                <input type="radio" name="scope" value="all" data-role="export-scope" ${draft.scope === 'all' ? 'checked' : ''}>
                <span class="s-copy"><b>完整家庭账本</b><span>全部月份的预算、消费、分类和设置</span></span>
              </label>
              <label class="scope-option ${draft.scope === 'month' ? 'is-active' : ''}">
                <input type="radio" name="scope" value="month" data-role="export-scope" ${draft.scope === 'month' ? 'checked' : ''}>
                <span class="s-copy"><b>指定月份</b><span>只导出这个月，导入时也只合并这个月</span></span>
              </label>
            </div>
            <div class="form-field" id="exportMonthWrap" style="margin-top:9px" ${draft.scope === 'month' ? '' : 'hidden'}>
              <label class="field-label" for="exportMonth">选择月份</label>
              <input class="select-input" id="exportMonth" type="month" value="${attr(draft.month)}" data-role="export-month">
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title"><span>加密保护</span><span class="hint">推荐开启</span></div>
            <label class="check-row">
              <input type="checkbox" id="exportEncrypt" ${encrypt ? 'checked' : ''}>
              <span class="check-copy">使用共享密码加密（AES-GCM）<span>加密后的文件仍是 JSON，客户端需要密码才能读取。</span></span>
            </label>
            <div id="exportPasswordWrap" ${encrypt ? '' : 'hidden'}>
              ${state.sessionPassword ? `
                <label class="check-row">
                  <input type="checkbox" id="useSessionPwd" ${useSession ? 'checked' : ''}>
                  <span class="check-copy">使用本次会话记住的共享密码<span>关闭网页后不会保留</span></span>
                </label>` : ''}
              <div id="exportPasswordFields" ${useSession ? 'hidden' : ''}>
                <div class="form-field">
                  <label class="field-label" for="exportPwd">共享密码 <span class="hint">至少 6 个字符</span></label>
                  <input class="text-input" id="exportPwd" type="password" autocomplete="new-password" minlength="6" placeholder="设置一个两个人知道的密码">
                </div>
                <div class="form-field">
                  <label class="field-label" for="exportPwd2">再输入一次</label>
                  <input class="text-input" id="exportPwd2" type="password" autocomplete="new-password" minlength="6" placeholder="确认密码">
                </div>
                <label class="check-row"><input type="checkbox" id="rememberPwd" checked><span class="check-copy">在本次会话记住密码<span>只保存在当前页面内存中</span></span></label>
              </div>
            </div>
            <div class="warning-box" id="plainWarning" ${encrypt ? 'hidden' : ''}>${icon('alert')}<span>不加密的备份文件可以被任何人直接打开。请只保存在自己的设备中，不要发到公共聊天或 GitHub。</span></div>
          </div>

          <div class="form-section">
            <div class="export-meta">
              将导出 <b><span id="exportRecordCount">${(state.exportDraft.scope === 'month' ? transactionsForMonth(state.exportDraft.month) : liveTransactions()).length}</span></b> 笔消费记录。<br>
              文件不会包含任何示例数据，也不会自动上传。<br>
              导入时按唯一 ID 合并，重复导入不会重复记账。
            </div>
          </div>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="exportForm">${encrypt ? '加密并导出' : '导出 JSON'}</button>`
    });
  }

  function downloadJsonFile(filename, object) {
    const text = JSON.stringify(object, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function handleExportSubmit(form) {
    clearFormError(form);
    const draft = state.exportDraft;
    if (!draft) return;
    const scopeInput = form.querySelector('input[name="scope"]:checked');
    const scope = scopeInput ? scopeInput.value : 'all';
    const month = form.querySelector('#exportMonth') ? form.querySelector('#exportMonth').value : currentMonth();
    if (scope === 'month' && !/^\d{4}-\d{2}$/.test(month)) {
      setFormError(form, '请选择要导出的月份');
      return;
    }
    const encryptEl = form.querySelector('#exportEncrypt');
    const encrypt = !!(encryptEl && encryptEl.checked);
    let password = '';
    if (encrypt) {
      const useSessionEl = form.querySelector('#useSessionPwd');
      const useSession = !!(useSessionEl && useSessionEl.checked);
      if (useSession) {
        password = state.sessionPassword;
        if (!password) { setFormError(form, '本次会话密码为空，请取消勾选后重新输入'); return; }
      } else {
        password = form.querySelector('#exportPwd').value;
        const confirm = form.querySelector('#exportPwd2').value;
        if (password.length < 6) { setFormError(form, '共享密码至少需要 6 个字符'); return; }
        if (password !== confirm) { setFormError(form, '两次输入的密码不一致'); return; }
        const remember = form.querySelector('#rememberPwd');
        if (remember && remember.checked) state.sessionPassword = password;
        else state.sessionPassword = '';
      }
    }
    const submitBtn = form.parentElement.querySelector('button[form="exportForm"]') ||
      els.modalBox.querySelector('button[form="exportForm"]');
    setButtonBusy(submitBtn, true, encrypt ? '加密中' : '导出中');
    try {
      const bundle = C.buildBundle(dataSet(), {
        scope,
        month,
        deviceId: DEVICE_ID,
        appVersion: VERSION
      });
      const payload = encrypt ? await Crypto.encryptData(bundle, password) : bundle;
      const datePart = state.today;
      const scopePart = scope === 'month' ? month : '全部';
      const filename = `线条小狗账本_${scopePart}_${datePart}${encrypt ? '_加密' : ''}.json`;
      downloadJsonFile(filename, payload);
      const now = new Date().toISOString();
      await DB.setMeta('lastBackupAt', now);
      await DB.setMeta('lastBackupScope', scope);
      state.meta.lastBackupAt = now;
      state.meta.lastBackupScope = scope;
      closeModal();
      if (state.view === 'settings') renderView({ keepScroll: true });
      showToast(encrypt ? '加密账本已导出，快发给对方吧' : 'JSON 备份已导出，请妥善保管', { type: 'success' });
    } catch (err) {
      setButtonBusy(submitBtn, false);
      setFormError(form, err.message || '导出失败，请稍后重试');
    }
  }

  /* ============================================================
   * 导入与合并
   * ============================================================ */

  const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

  function triggerImportPicker() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.ldog,application/json,text/plain';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        await readImportFile(file);
      } catch (err) {
        showToast(err.message || '读取文件失败', { type: 'error' });
      }
    }, { once: true });
    document.body.appendChild(input);
    input.click();
  }

  async function readImportFile(file) {
    if (file.size > MAX_IMPORT_BYTES) {
      throw new Error('文件超过 25MB，已拒绝导入');
    }
    const text = await file.text();
    let obj;
    try { obj = JSON.parse(text); } catch (_) {
      throw new Error('文件不是有效的 JSON，可能传输时损坏了');
    }
    if (Crypto.isEncryptedEnvelope(obj)) {
      state.pendingImport = { fileName: file.name, envelope: obj };
      openImportPasswordModal(file);
      return;
    }
    C.validateBundle(obj);
    prepareImportPreview(obj, file.name);
  }

  function openImportPasswordModal(file) {
    openModal({
      title: '输入共享密码',
      subtitle: `导入文件：${file.name}`,
      focusSelector: '#importPwd',
      body: `
        <div class="file-meta">
          <span class="file-icon">${icon('lock')}</span>
          <span class="f-copy"><b>${esc(file.name)}</b><span>${formatBytes(file.size)} · AES-GCM 加密文件</span></span>
        </div>
        <form id="importPwdForm" data-form="import-password" novalidate>
          <div class="form-field">
            <label class="field-label" for="importPwd">共享密码</label>
            <input class="text-input" id="importPwd" type="password" autocomplete="current-password" placeholder="输入对方设置的密码">
          </div>
          <p class="form-hint" style="margin-top:8px">密码不会上传，只用于在本机解密文件。</p>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-primary btn-flex-2" form="importPwdForm">解密并预览</button>`
    });
  }

  async function handleImportPassword(form) {
    clearFormError(form);
    const pwd = form.querySelector('#importPwd').value;
    if (!pwd) { setFormError(form, '请输入共享密码'); return; }
    const pending = state.pendingImport;
    if (!pending || !pending.envelope) { setFormError(form, '导入文件状态已失效，请重新选择'); return; }
    const btn = els.modalBox.querySelector('button[form="importPwdForm"]');
    setButtonBusy(btn, true, '解密中');
    try {
      const bundle = await Crypto.decryptData(pending.envelope, pwd);
      C.validateBundle(bundle);
      prepareImportPreview(bundle, pending.fileName);
    } catch (err) {
      setButtonBusy(btn, false);
      setFormError(form, err.message || '解密失败');
    }
  }

  function prepareImportPreview(bundle, fileName) {
    C.validateBundle(bundle);
    const merged = C.mergeData(dataSet(), bundle.data);
    const stats = merged.stats;
    const counts = C.bundleCounts(bundle);
    state.pendingMerge = { merged, bundle, fileName, stats, counts };
    const scopeText = bundle.scope === 'month'
      ? `指定月份 ${bundle.month ? C.monthLabelCN(bundle.month) : ''}`
      : '完整账本';
    openModal({
      title: '合并前预览',
      subtitle: '确认后只会合并，不会覆盖本地其他记录',
      body: `
        <div class="file-meta">
          <span class="file-icon">${icon('file')}</span>
          <span class="f-copy"><b>${esc(fileName)}</b><span>${esc(scopeText)} · 导出于 ${esc(formatDateTime(bundle.exportedAt))}</span></span>
        </div>
        <div class="export-meta">
          文件包含 <b>${counts.transactions}</b> 笔消费、<b>${counts.plans}</b> 个月预算、<b>${counts.fixedExpenses}</b> 条固定开支。<br>
          本地当前有 <b>${liveTransactions().length}</b> 笔有效消费，合并后不会删除文件里没有的本地记录。
        </div>
        <div class="merge-summary">
          <div class="merge-stat new"><b>${stats.newRecords}</b><span>新增</span></div>
          <div class="merge-stat update"><b>${stats.updatedRecords}</b><span>更新</span></div>
          <div class="merge-stat delete"><b>${stats.deletedRecords}</b><span>删除</span></div>
        </div>
        <div class="merge-detail">
          <div class="merge-detail-row"><span>内容相同、无需处理</span><b>${stats.unchangedRecords}</b></div>
          <div class="merge-detail-row"><span>本地版本较新、保留本地</span><b>${stats.ignoredRecords}</b></div>
          <div class="merge-detail-row"><span>双方都改过、采用较新版本</span><b>${stats.conflictRecords}</b></div>
          <div class="merge-detail-row"><span>家庭资料设置</span><b>${stats.settingsUpdated ? '将更新为文件中较新版本' : '保留本地'}</b></div>
        </div>
        <div class="warning-box" style="margin-top:12px">${icon('alert')}<span>导入前建议先导出一次本地备份。合并按每条记录的唯一 ID 和更新时间处理删除，不会造成重复消费。</span></div>
        <div class="success-box" style="margin-top:8px">${icon('shield')}<span>导入不覆盖本地全部数据，也不会把任何数据上传到服务器。</span></div>`
      ,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="button" class="btn btn-primary btn-flex-2" data-action="apply-import">${stats.newRecords + stats.updatedRecords + stats.deletedRecords ? '确认合并' : '没有新内容'}</button>`
    });
  }

  async function applyPendingImport() {
    const pending = state.pendingMerge;
    if (!pending) { showToast('导入状态已失效，请重新选择文件', { type: 'error' }); return; }
    const btn = els.modalBox.querySelector('[data-action="apply-import"]');
    setButtonBusy(btn, true, '合并中');
    try {
      await DB.applyMerged(pending.merged.data);
      const now = new Date().toISOString();
      await DB.setMeta('lastImportAt', now);
      state.meta.lastImportAt = now;
      await reloadState();
      closeModal();
      renderView({ keepScroll: true });
      const s = pending.stats;
      showToast(`合并完成：新增 ${s.newRecords}，更新 ${s.updatedRecords}，删除 ${s.deletedRecords}`, { type: 'success', duration: 5000 });
    } catch (err) {
      setButtonBusy(btn, false);
      showToast(err.message || '合并失败，本地数据没有被覆盖', { type: 'error' });
    }
  }

  /* ============================================================
   * 清空账本
   * ============================================================ */

  function openClearFirstStep() {
    openModal({
      title: '清空本机账本？',
      body: `<div class="confirm-icon">${icon('trash')}</div><div class="confirm-copy">这会删除本机所有<b>预算、固定开支和消费记录</b>。<br>分类与家庭设置会保留，已导出的备份文件不受影响。<br><span class="danger-text">建议先导出备份。</span></div>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="button" class="btn btn-danger" data-action="clear-step-two">继续</button>`
    });
  }

  function openClearSecondStep() {
    openModal({
      title: '最后确认一次',
      subtitle: '请输入「清空」两个字以确认',
      body: `
        <form id="clearForm" data-form="clear" novalidate>
          <div class="warning-box" style="margin-top:0">${icon('alert')}<span>此操作无法在本机撤销。请确认已经导出备份，或确实要重新开始。</span></div>
          <div class="form-field" style="margin-top:12px">
            <label class="field-label" for="clearConfirm">确认文字</label>
            <input class="text-input" id="clearConfirm" type="text" autocomplete="off" placeholder="请输入：清空">
          </div>
          <div class="form-error" role="alert"></div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
        <button type="submit" class="btn btn-danger btn-flex-2" form="clearForm">确认清空</button>`
    });
    setTimeout(() => {
      const el = document.getElementById('clearConfirm');
      if (el) el.focus({ preventScroll: true });
    }, 160);
  }

  async function handleClearLedger(form) {
    clearFormError(form);
    const text = form.querySelector('#clearConfirm').value.trim();
    if (text !== '清空') { setFormError(form, '请输入「清空」两个字确认'); return; }
    const btn = els.modalBox.querySelector('button[form="clearForm"]');
    setButtonBusy(btn, true, '清理中');
    try {
      await DB.clearLedger();
      await DB.setMeta('lastClearedAt', new Date().toISOString());
      await reloadState();
      closeModal();
      state.selectedDate = state.today;
      state.statsMonth = currentMonth();
      state.budgetMonth = currentMonth();
      renderView({ scrollTop: 'top' });
      showToast('本机账本已清空，可以从新的一页开始', { type: 'success' });
    } catch (err) {
      setButtonBusy(btn, false);
      setFormError(form, err.message || '清空失败');
    }
  }

  /* ============================================================
   * 分类明细
   * ============================================================ */

  function openCategoryDetail(categoryId, month) {
    const m = month || state.statsMonth;
    const cat = categoryById(categoryId);
    const txs = transactionsForMonth(m).filter(t => t.categoryId === categoryId);
    const total = txs.reduce((s, t) => s + t.amountCents, 0);
    const name = cat ? cat.name : (txs[0] && txs[0].categoryName) || '其他';
    openModal({
      title: `${cat ? cat.emoji + ' ' : ''}${name} · 明细`,
      subtitle: `${C.monthLabelCN(m)} · 共 ${txs.length} 笔`,
      body: txs.length
        ? `<div class="export-meta">这个分类本月共计 <b>${C.formatYuan(total)}</b>。</div><div class="tx-list" style="margin-top:6px">${txs.map(t => txRowMarkup(t, { showDate: true })).join('')}</div>`
        : emptyState('这个分类还没有记录', '换一个月份或分类看看。', ''),
      footer: `<button type="button" class="btn btn-soft" data-action="close-modal">关闭</button>`
    });
  }

  /* ============================================================
   * 每日预算轨迹
   * ============================================================ */

  function openBudgetHistory(month) {
    const m = month || currentMonth();
    const budget = getBudget(m);
    const rows = budget.dayList;
    const startText = budget.budgetStartMode === 'custom'
      ? `${C.dateLabelCN(budget.budgetStartDate)} 开始 · ${budget.budgetDays} 天`
      : `月初开始 · ${budget.budgetDays} 天`;
    openModal({
      title: '每日预算轨迹',
      subtitle: `${C.monthLabelCN(m)} · ${startText} · 点击某一天去补记或查看`,
      body: `
        <div class="budget-history-summary">
          <div><span>可支配预算</span><b>${C.formatYuan(budget.disposableCents)}</b></div>
          <div><span>本月消费</span><b>${C.formatYuan(budget.totalSpentCents)}</b></div>
          <div><span>预算期末结转</span><b class="${budget.finalCarryCents < 0 ? 'negative' : ''}">${C.formatYuan(budget.finalCarryCents)}</b></div>
        </div>
        <div class="budget-history-head"><span>日期</span><span>基础</span><span>已花</span><span>结转</span></div>
        <div class="budget-history-list">
          ${rows.map(d => {
            const future = d.date > state.today;
            const isToday = d.date === state.today;
            const outside = d.inBudgetPeriod === false;
            return `<button type="button" class="budget-history-row ${isToday ? 'is-today' : ''} ${future ? 'is-future' : ''} ${d.overCents ? 'is-over' : ''} ${outside ? 'is-outside' : ''}" data-action="jump-to-day" data-date="${attr(d.date)}">
              <span class="bh-date"><b>${d.day}日</b><small>${weekdayShort(d.date)}</small></span>
              <span class="bh-base">${outside ? '未开始' : C.formatYuan(d.baseCents, { noSymbol: true })}</span>
              <span class="bh-spent">${C.formatYuan(d.spentCents, { noSymbol: true })}</span>
              <span class="bh-carry ${d.carryOutCents < 0 ? 'negative' : ''}">${outside ? '—' : C.formatSigned(d.carryOutCents)}</span>
            </button>`;
          }).join('')}
        </div>
        <p class="form-hint" style="margin-top:9px">结转 = 当天可用 − 当天消费。起始日前的消费只计入月度统计，不参与每日结转；期末结转余额不重复计入存款。</p>`,
      footer: `<button type="button" class="btn btn-soft" data-action="close-modal">关闭</button>`
    });
  }

  /* ============================================================
   * 事件分发
   * ============================================================ */

  async function handleAction(action, target, event) {
    switch (action) {
      case 'close-modal':
        closeModal();
        return;
      case 'go-daily':
        setView('daily');
        return;
      case 'add-tx':
        openTransactionEditor({ date: state.view === 'daily' ? state.selectedDate : state.today });
        return;
      case 'edit-tx': {
        const id = target.dataset.id;
        const tx = state.transactions.find(t => t.id === id && !t.deletedAt);
        if (tx) openTransactionEditor({ tx });
        return;
      }
      case 'delete-tx':
        confirmDeleteTransaction(target.dataset.id);
        return;
      case 'edit-budget':
        openBudgetEditor(state.view === 'settings' ? state.budgetMonth : currentMonth());
        return;
      case 'open-budget':
        openBudgetEditor(state.budgetMonth);
        return;
      case 'date-prev':
        state.selectedDate = C.addDays(state.selectedDate, -1);
        renderView({ keepScroll: true });
        return;
      case 'date-next':
        if (state.selectedDate < state.today) {
          state.selectedDate = C.addDays(state.selectedDate, 1);
          renderView({ keepScroll: true });
        }
        return;
      case 'date-today':
        state.selectedDate = state.today;
        renderView({ keepScroll: true });
        return;
      case 'stats-prev':
        state.statsMonth = C.addMonths(state.statsMonth, -1);
        renderView({ keepScroll: true });
        return;
      case 'stats-next':
        if (state.statsMonth < currentMonth()) {
          state.statsMonth = C.addMonths(state.statsMonth, 1);
          renderView({ keepScroll: true });
        }
        return;
      case 'open-budget-history':
        openBudgetHistory(currentMonth());
        return;
      case 'jump-to-day': {
        const date = target.dataset.date;
        if (!C.isValidDateKey(date)) return;
        state.selectedDate = date > state.today ? state.today : date;
        closeModal();
        setView('daily');
        return;
      }
      case 'open-category':
        openCategoryDetail(target.dataset.id, state.statsMonth);
        return;
      case 'reset-filters':
        state.filters = { category: 'all' };
        renderView({ keepScroll: true });
        return;
      case 'repeat-last': {
        const last = state.lastTransaction || C.sortTransactions(liveTransactions())[0];
        if (!last) { showToast('还没有可以重复的记录', { type: 'error' }); return; }
        openTransactionEditor({
          date: state.selectedDate,
          template: {
            categoryId: last.categoryId,
            amountCents: last.amountCents,
            note: last.note
          }
        });
        return;
      }
      case 'quick-template': {
        const idx = Number(target.dataset.index);
        const tpl = frequentTemplates(3)[idx];
        if (!tpl) return;
        openTransactionEditor({ date: state.selectedDate, template: tpl });
        return;
      }
      case 'open-search':
        openSearchModal();
        return;
      case 'pick-category': {
        if (!state.txEditor) return;
        state.txEditor.categoryId = target.dataset.id;
        els.modalBox.querySelectorAll('.cat-pick').forEach(btn => {
          const active = btn.dataset.id === state.txEditor.categoryId;
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
        return;
      }
      case 'budget-add-expense': {
        if (!state.budgetDraft) return;
        syncBudgetDraftFromDom();
        const name = (els.modalBox.querySelector('#newFixedName')?.value || '').trim();
        const amountRaw = (els.modalBox.querySelector('#newFixedAmount')?.value || '').trim();
        const note = (els.modalBox.querySelector('#newFixedNote')?.value || '').trim();
        if (!name) { showToast('请填写固定开支名称', { type: 'error' }); return; }
        let amount;
        try { amount = C.parseYuan(amountRaw); } catch (err) { showToast(err.message, { type: 'error' }); return; }
        state.budgetDraft.expenses.push({
          id: C.uuid(),
          month: state.budgetDraft.month,
          name,
          amountInput: C.centsToInput(amount),
          amountCents: amount,
          note,
          updatedAt: new Date().toISOString(),
          updatedBy: DEVICE_ID,
          deletedAt: null,
          isNew: true
        });
        renderBudgetModal();
        return;
      }
      case 'budget-start-today': {
        if (!state.budgetDraft) return;
        syncBudgetDraftFromDom();
        if (state.budgetDraft.month !== currentMonth()) {
          showToast('只能把当前月份的起始日设为今天', { type: 'error' });
          return;
        }
        const radio = els.modalBox.querySelector('input[name="budgetStartMode"][value="custom"]');
        if (radio) radio.checked = true;
        const input = els.modalBox.querySelector('#budgetStartDate');
        if (input) input.value = state.today;
        const wrap = els.modalBox.querySelector('#budgetCustomStart');
        if (wrap) wrap.hidden = false;
        els.modalBox.querySelectorAll('[data-start-option]').forEach(el => {
          const r = el.querySelector('input[type="radio"]');
          el.classList.toggle('is-active', !!r && r.checked);
        });
        state.budgetDraft.startMode = 'custom';
        state.budgetDraft.startDate = state.today;
        updateBudgetPreview();
        return;
      }
      case 'budget-remove-expense': {
        if (!state.budgetDraft) return;
        syncBudgetDraftFromDom();
        const id = target.dataset.id;
        const idx = state.budgetDraft.expenses.findIndex(e => e.id === id);
        if (idx < 0) return;
        const removed = state.budgetDraft.expenses.splice(idx, 1)[0];
        if (!removed.isNew) state.budgetDraft.removed.push(removed);
        renderBudgetModal();
        return;
      }
      case 'add-category':
        openCategoryEditor();
        return;
      case 'edit-category':
        openCategoryEditor(target.dataset.id);
        return;
      case 'archive-category':
        archiveCategory(target.dataset.id);
        return;
      case 'restore-category':
        await restoreCategory(target.dataset.id);
        return;
      case 'pick-emoji': {
        const input = els.modalBox.querySelector('#catEmoji');
        if (input) input.value = target.dataset.emoji || '🧩';
        return;
      }
      case 'pick-color': {
        if (!state.categoryDraft) return;
        state.categoryDraft.color = target.dataset.color || PALETTE[0];
        els.modalBox.querySelectorAll('.color-option').forEach(btn => {
          btn.classList.toggle('is-active', btn.dataset.color === state.categoryDraft.color);
        });
        return;
      }
      case 'set-theme': {
        const theme = target.dataset.theme;
        if (!THEMES.some(t => t.id === theme)) return;
        applyTheme(theme);
        renderView({ keepScroll: true });
        showToast('主题已切换', { type: 'success' });
        return;
      }
      case 'password-settings':
        openPasswordSettings();
        return;
      case 'open-export':
        openExportModal(target.dataset.scope || 'all');
        return;
      case 'open-import':
        triggerImportPicker();
        return;
      case 'open-clear':
        openClearFirstStep();
        return;
      case 'clear-step-two':
        openClearSecondStep();
        return;
      case 'apply-import':
        await applyPendingImport();
        return;
      case 'request-persistence': {
        setButtonBusy(target, true, '申请中');
        try {
          const ok = await DB.requestPersistence();
          state.persisted = ok;
          await loadStorageFacts();
          renderView({ keepScroll: true });
          showToast(ok ? '已开启持久存储，浏览器会尽量保留账本' : '浏览器暂未授予持久存储，请定期导出备份', { type: ok ? 'success' : 'error' });
        } catch (err) {
          setButtonBusy(target, false);
          showToast(err.message || '申请失败', { type: 'error' });
        }
        return;
      }
      case 'install-app': {
        if (!state.deferredPrompt) { showToast('请使用 Chrome 菜单里的「添加到主屏幕」', { type: 'info' }); return; }
        const prompt = state.deferredPrompt;
        prompt.prompt();
        try {
          const choice = await prompt.userChoice;
          if (choice && choice.outcome === 'accepted') showToast('正在添加到桌面…', { type: 'success' });
        } catch (_) { /* ignore */ }
        state.deferredPrompt = null;
        if (state.view === 'settings') renderView({ keepScroll: true });
        return;
      }
      case 'confirm-action': {
        const fn = state.confirmAction;
        if (!fn) return;
        state.confirmAction = null;
        setButtonBusy(target, true, '处理中');
        try {
          await fn();
        } catch (err) {
          setButtonBusy(target, false);
          showToast(err.message || '操作失败', { type: 'error' });
        }
        return;
      }
      default:
        return;
    }
  }

  function pulseNav(view) {
    const link = els.nav && els.nav.querySelector(`.nav-item[data-nav="${view}"]`);
    if (!link) return;
    link.classList.remove('is-playing');
    void link.offsetWidth;
    link.classList.add('is-playing');
    window.setTimeout(() => link.classList.remove('is-playing'), 850);
  }

  function bindEvents() {
    document.addEventListener('click', event => {
      const navLink = event.target.closest('.nav-item[data-nav]');
      if (navLink) {
        const view = navLink.dataset.nav;
        if (location.hash !== `#${view}`) state.navPulse = view;
        pulseNav(view);
      }
      if (event.target === els.modalOverlay) {
        closeModal();
        return;
      }
      const target = event.target.closest('[data-action]');
      if (!target || target.disabled) return;
      if (target.tagName === 'BUTTON' && target.getAttribute('type') === 'submit') return;
      event.preventDefault();
      handleAction(target.dataset.action, target, event).catch(err => {
        console.error(err);
        showToast(err.message || '操作失败，请稍后重试', { type: 'error' });
      });
    });

    document.addEventListener('submit', event => {
      const form = event.target.closest('form[data-form]');
      if (!form) return;
      event.preventDefault();
      const type = form.dataset.form;
      const run = async () => {
        if (type === 'profile') return handleProfileSubmit(form);
        if (type === 'tx') return validateAndSaveTransaction(form);
        if (type === 'budget') return handleBudgetSubmit(form);
        if (type === 'category') return handleCategorySubmit(form);
        if (type === 'password') return handlePasswordSubmit(form);
        if (type === 'export') return handleExportSubmit(form);
        if (type === 'import-password') return handleImportPassword(form);
        if (type === 'clear') return handleClearLedger(form);
      };
      run().catch(err => {
        console.error(err);
        setFormError(form, err.message || '操作失败，请稍后重试');
      });
    });

    document.addEventListener('change', event => {
      const target = event.target;
      if (target.matches('[data-role="day-date"]')) {
        const value = target.value;
        if (!C.isValidDateKey(value)) return;
        state.selectedDate = value > state.today ? state.today : value;
        renderView({ keepScroll: true });
        return;
      }
      if (target.matches('[data-filter]')) {
        const key = target.dataset.filter;
        if (key === 'category') {
          state.filters[key] = target.value;
          renderView({ keepScroll: true });
        }
        return;
      }
      if (target.matches('[data-role="budget-start-date"]')) {
        if (!state.budgetDraft) return;
        state.budgetDraft.startDate = target.value;
        updateBudgetPreview();
        return;
      }
      if (target.matches('input[name="budgetStartMode"]')) {
        if (!state.budgetDraft) return;
        syncBudgetDraftFromDom();
        const mode = target.value === 'custom' ? 'custom' : 'month';
        state.budgetDraft.startMode = mode;
        const wrap = els.modalBox.querySelector('#budgetCustomStart');
        if (wrap) wrap.hidden = mode !== 'custom';
        els.modalBox.querySelectorAll('[data-start-option]').forEach(el => {
          const radio = el.querySelector('input[type="radio"]');
          el.classList.toggle('is-active', !!radio && radio.checked);
        });
        if (mode === 'custom') {
          const input = els.modalBox.querySelector('#budgetStartDate');
          if (input) {
            const valid = C.isValidDateKey(input.value) && input.value.slice(0, 7) === state.budgetDraft.month;
            if (!valid) input.value = state.budgetDraft.month === currentMonth() ? state.today : `${state.budgetDraft.month}-01`;
            state.budgetDraft.startDate = input.value;
          }
        }
        updateBudgetPreview();
        return;
      }
      if (target.matches('[data-role="budget-month"]')) {
        const val = target.value;
        if (/^\d{4}-\d{2}$/.test(val)) {
          state.budgetMonth = val;
          renderView({ keepScroll: true });
        }
        return;
      }
      if (target.matches('[data-setting="carry"]')) {
        const checked = target.checked;
        updateSetting({ carryOverMonthEnd: checked }).then(() => {
          renderView({ keepScroll: true });
          showToast(checked ? '已开启月末结余结转（只转正结余）' : '已关闭月末结余结转，每月重新开始', { type: 'success' });
        }).catch(err => showToast(err.message || '设置保存失败', { type: 'error' }));
        return;
      }
      if (target.matches('[data-role="export-scope"]')) {
        if (!state.exportDraft) return;
        state.exportDraft.scope = target.value;
        els.modalBox.querySelectorAll('.scope-option').forEach(el => {
          const input = el.querySelector('input');
          el.classList.toggle('is-active', !!input && input.checked);
        });
        const wrap = els.modalBox.querySelector('#exportMonthWrap');
        if (wrap) wrap.hidden = target.value !== 'month';
        const countEl = els.modalBox.querySelector('#exportRecordCount');
        if (countEl) {
          const month = els.modalBox.querySelector('#exportMonth')?.value || currentMonth();
          const list = target.value === 'month' ? transactionsForMonth(month) : liveTransactions();
          countEl.textContent = String(list.length);
        }
        return;
      }
      if (target.matches('[data-role="export-month"]')) {
        if (!state.exportDraft) return;
        state.exportDraft.month = target.value;
        const countEl = els.modalBox.querySelector('#exportRecordCount');
        if (countEl) countEl.textContent = String(transactionsForMonth(target.value).length);
        return;
      }
      if (target.matches('#exportEncrypt')) {
        if (!state.exportDraft) return;
        state.exportDraft.encrypt = target.checked;
        const wrap = els.modalBox.querySelector('#exportPasswordWrap');
        const warning = els.modalBox.querySelector('#plainWarning');
        if (wrap) wrap.hidden = !target.checked;
        if (warning) warning.hidden = target.checked;
        const submit = els.modalBox.querySelector('button[form="exportForm"]');
        if (submit) submit.textContent = target.checked ? '加密并导出' : '导出 JSON';
        return;
      }
      if (target.matches('#useSessionPwd')) {
        const fields = els.modalBox.querySelector('#exportPasswordFields');
        if (fields) fields.hidden = target.checked;
        return;
      }
    });

    document.addEventListener('input', event => {
      const target = event.target;
      if (target.matches('[data-role="history-search"]')) {
        const results = document.getElementById('searchResults');
        if (results) results.innerHTML = searchResultsMarkup(target.value);
        return;
      }
      if (target.matches('[data-budget-field], [data-expense-field="amount"]')) {
        updateBudgetPreview();
      }
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && state.modalOpen) {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'Tab' && state.modalOpen) {
        const focusables = Array.from(els.modalBox.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )).filter(el => el.offsetParent !== null || el === document.activeElement);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.donut-segment')) {
        event.preventDefault();
        openCategoryDetail(event.target.dataset.id, state.statsMonth);
      }
    });

    window.addEventListener('hashchange', () => {
      const next = parseView();
      if (next !== state.view) {
        state.view = next;
        closeModal({ silent: true });
        refreshToday();
        renderView({ scrollTop: 'top' });
      }
    });

    window.addEventListener('online', () => {
      els.offlineBanner.hidden = true;
      showToast('网络已恢复，账本数据仍只在本机', { type: 'success' });
    });
    window.addEventListener('offline', () => {
      els.offlineBanner.hidden = false;
    });

    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      state.deferredPrompt = event;
      if (state.view === 'settings' && state.ready && !state.modalOpen) renderView({ keepScroll: true });
    });

    window.addEventListener('appinstalled', () => {
      state.deferredPrompt = null;
      showToast('已安装到桌面，可以离线记账啦', { type: 'success' });
      if (state.view === 'settings') renderView({ keepScroll: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        const before = state.today;
        refreshToday();
        if (before !== state.today && state.ready) renderView({ keepScroll: true });
      }
    });

    setInterval(() => {
      if (!state.ready) return;
      const before = state.today;
      refreshToday();
      if (before !== state.today) {
        if (state.view !== 'stats') state.statsMonth = currentMonth();
        renderView({ keepScroll: true });
        showToast('新的一天开始了，今日预算已经自动更新', { type: 'success' });
      }
    }, 30000);
  }

  async function updateSetting(patch) {
    const now = new Date().toISOString();
    const settings = C.normalizeSettings({
      ...state.settings,
      ...patch,
      updatedAt: now,
      updatedBy: DEVICE_ID
    });
    await DB.put('settings', settings);
    await reloadState();
  }

  async function handleProfileSubmit(form) {
    clearFormError(form);
    const familyName = form.querySelector('#familyName').value.trim();
    const meName = form.querySelector('#meName').value.trim();
    const partnerName = form.querySelector('#partnerName').value.trim();
    if (!familyName) { setFormError(form, '请填写家庭账本名称'); return; }
    if (!meName || !partnerName) { setFormError(form, '请填写两个人的昵称'); return; }
    if (meName.length > 16 || partnerName.length > 16) { setFormError(form, '昵称最多 16 个字'); return; }
    const btn = form.querySelector('button[type="submit"]');
    setButtonBusy(btn, true, '保存中');
    try {
      await updateSetting({ familyName, meName, partnerName });
      renderView({ keepScroll: true });
      showToast('家庭资料已保存', { type: 'success' });
    } catch (err) {
      setButtonBusy(btn, false);
      setFormError(form, err.message || '保存失败');
    }
  }

  /* ============================================================
   * PWA、启动与错误处理
   * ============================================================ */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return;
    const hadController = !!navigator.serviceWorker.controller;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing || !hadController) return;
      showToast('应用已更新，重新载入后生效', {
        type: 'success',
        actionLabel: '重新载入',
        duration: 9000,
        onAction: async () => {
          refreshing = true;
          location.reload();
        }
      });
    });
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js');
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              // 新版已安装，controllerchange 会提示重新载入。
            }
          });
        });
      } catch (err) {
        console.warn('Service Worker 注册失败', err);
      }
    });
    // 若应用的异步初始化晚于 load 事件，上面的监听不会触发。这里补一次。
    if (document.readyState === 'complete') {
      (async () => {
        try {
          const reg = await navigator.serviceWorker.register('./sw.js');
          reg.addEventListener('updatefound', () => {
            const worker = reg.installing;
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                // 由 controllerchange 统一提示。
              }
            });
          });
        } catch (err) {
          console.warn('Service Worker 注册失败', err);
        }
      })();
    }
  }

  function showFatal(err) {
    const boot = document.getElementById('boot');
    if (!boot) return;
    const message = err && err.message ? err.message : String(err || '未知错误');
    boot.classList.remove('is-hiding');
    boot.hidden = false;
    boot.innerHTML = `
      <div class="fatal-screen" style="width:100%">
        <div class="fatal-card">
          <div class="fatal-mark" aria-hidden="true">${icon('heart')}</div>
          <h1>账本暂时打不开</h1>
          <p>${esc(message)}</p>
          <p style="margin-top:12px;font-size:12px">请确认浏览器未禁用本地存储，并尝试刷新。若仍失败，请先不要清理站点数据，导出备份后再排查。</p>
          <pre>${esc((err && err.stack) || '')}</pre>
          <button type="button" class="btn btn-primary" style="margin-top:16px" onclick="location.reload()">重新载入</button>
        </div>
      </div>`;
  }

  async function boot() {
    els.app = document.getElementById('app');
    els.view = document.getElementById('view');
    els.nav = document.getElementById('nav');
    els.modalOverlay = document.getElementById('modalOverlay');
    els.modalBox = document.getElementById('modalBox');
    els.toastRoot = document.getElementById('toastRoot');
    els.offlineBanner = document.getElementById('offlineBanner');
    bindEvents();
    applyTheme(initialTheme());
    try {
      await DB.init();
      await reloadState();
      await loadStorageFacts();
      state.ready = true;
      refreshToday();
      const hashView = parseView();
      const storedView = safeStorageGet(LAST_VIEW_KEY);
      const initial = VIEWS.includes(hashView) && location.hash ? hashView :
        (VIEWS.includes(storedView) ? storedView : 'home');
      state.view = initial;
      if (location.hash !== `#${initial}`) history.replaceState(null, '', `#${initial}`);
      els.app.hidden = false;
      renderView({ scrollTop: 'top' });
      const bootEl = document.getElementById('boot');
      if (bootEl) {
        bootEl.classList.add('is-hiding');
        setTimeout(() => { bootEl.hidden = true; }, 380);
      }
      registerServiceWorker();
    } catch (err) {
      console.error(err);
      showFatal(err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
