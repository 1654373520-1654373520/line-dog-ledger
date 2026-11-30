'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');

function plan(month, me, partner, other) {
  return {
    month,
    incomesCents: { me: me || 0, partner: partner || 0, other: other || 0 },
    updatedAt: '2026-11-01T00:00:00.000Z',
    updatedBy: 'dev-a'
  };
}

function expense(id, month, amount, name) {
  return {
    id, month, name: name || id, amountCents: amount, note: '',
    updatedAt: '2026-11-01T00:00:00.000Z', updatedBy: 'dev-a', deletedAt: null
  };
}

function tx(id, date, amount, extra) {
  return {
    id, date, time: '12:00', amountCents: amount,
    categoryId: 'cat-food', categoryName: '日常饮食', payer: 'me', note: '',
    createdAt: `${date}T04:00:00.000Z`, updatedAt: `${date}T04:00:00.000Z`,
    updatedBy: 'dev-a', deletedAt: null, ...(extra || {})
  };
}

function baseData(month, txs) {
  return {
    settings: { ...C.DEFAULT_SETTINGS },
    plans: [plan(month, 600000, 400000, 0)],
    fixedExpenses: [
      expense('e1', month, 150000, '房租'),
      expense('e2', month, 20000, '水电'),
      expense('e3', month, 30000, '交通'),
      expense('e4', month, 50000, '其他')
    ],
    transactions: txs || [],
    categories: C.DEFAULT_CATEGORIES.map(c => ({ ...c, archived: false }))
  };
}

test('金额输入以整数分解析，避免浮点误差', () => {
  assert.equal(C.parseYuan('0.1'), 10);
  assert.equal(C.parseYuan('10.10'), 1010);
  assert.equal(C.parseYuan('1,234.56'), 123456);
  assert.equal(C.parseYuan('100'), 10000);
  assert.throws(() => C.parseYuan('0.001'));
  assert.throws(() => C.parseYuan('12.345'));
  assert.throws(() => C.parseYuan('0'));
  assert.throws(() => C.parseYuan('-1'));
  assert.equal(C.formatYuan(123456), '¥1,234.56');
  assert.equal(C.formatYuan(-50), '-¥0.50');
  assert.equal(C.parseYuanAllowZero('0'), 0);
});

test('月份天数正确处理 30/31 天与闰年 2 月', () => {
  assert.equal(C.daysInMonth('2026-11'), 30);
  assert.equal(C.daysInMonth('2026-12'), 31);
  assert.equal(C.daysInMonth('2028-02'), 29);
  assert.equal(C.daysInMonth('2027-02'), 28);
  assert.equal(C.addMonths('2026-12', 1), '2027-01');
  assert.equal(C.addDays('2028-02-28', 1), '2028-02-29');
});

test('10000 收入 - 2500 固定开支 = 7500，30 天日预算 250', () => {
  const b = C.computeMonth('2026-11', baseData('2026-11'));
  assert.equal(b.incomeCents, 1000000);
  assert.equal(b.fixedTotalCents, 250000);
  assert.equal(b.disposableCents, 750000);
  assert.equal(b.totalBudgetCents, 750000);
  assert.equal(b.days, 30);
  assert.equal(b.averageDailyCents, 25000);
  assert.equal(b.dayList[0].baseCents, 25000);
  assert.equal(b.dayList[29].baseCents, 25000);
});

test('逐日动态结转：1号余70 -> 2号可用320 -> 余120 -> 3号可用370', () => {
  const data = baseData('2026-11', [
    tx('t1', '2026-11-01', 18000),
    tx('t2', '2026-11-02', 20000),
    tx('t3', '2026-11-03', 30000),
    tx('t4', '2026-11-04', 20000)
  ]);
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.dayList[0].availableCents, 25000);
  assert.equal(b.dayList[0].carryOutCents, 7000);
  assert.equal(b.dayList[1].availableCents, 32000);
  assert.equal(b.dayList[1].carryOutCents, 12000);
  assert.equal(b.dayList[2].availableCents, 37000);
  assert.equal(b.dayList[2].carryOutCents, 7000);
  assert.equal(b.dayList[3].availableCents, 32000);
  assert.equal(b.dayList[3].carryOutCents, 12000);
});

test('超支 50 后，下一天可用预算自动扣减 50', () => {
  const data = baseData('2026-11', [
    tx('t1', '2026-11-01', 25000),
    tx('t2', '2026-11-02', 30000)
  ]);
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.dayList[1].carryInCents, 0);
  assert.equal(b.dayList[1].overCents, 5000);
  assert.equal(b.dayList[1].carryOutCents, -5000);
  assert.equal(b.dayList[2].availableCents, 20000);
  assert.equal(b.totalOverCents, 5000);
  assert.equal(b.currentDeficitCents, 5000);
});

test('修改过去消费，后续预算自动重算', () => {
  const txs = [
    tx('t1', '2026-11-01', 18000),
    tx('t2', '2026-11-02', 20000)
  ];
  const before = C.computeMonth('2026-11', baseData('2026-11', txs));
  assert.equal(before.dayList[1].availableCents, 32000);
  txs[0] = { ...txs[0], amountCents: 20000, updatedAt: '2026-11-05T00:00:00.000Z' };
  const after = C.computeMonth('2026-11', baseData('2026-11', txs));
  assert.equal(after.dayList[0].carryOutCents, 5000);
  assert.equal(after.dayList[1].availableCents, 30000);
  assert.notEqual(before.dayList[1].availableCents, after.dayList[1].availableCents);
});

test('删除消费（tombstone）后，后续预算自动恢复', () => {
  const txs = [
    tx('t1', '2026-11-01', 18000),
    tx('t2', '2026-11-02', 20000)
  ];
  txs[0] = { ...txs[0], deletedAt: '2026-11-03T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z' };
  const b = C.computeMonth('2026-11', baseData('2026-11', txs));
  assert.equal(b.dayList[0].spentCents, 0);
  assert.equal(b.dayList[0].carryOutCents, 25000);
  assert.equal(b.dayList[1].availableCents, 50000);
});

test('默认跨月清零，不把上月结余重复计入', () => {
  const nov = baseData('2026-11', [tx('t1', '2026-11-01', 18000)]);
  const dec = {
    settings: { ...C.DEFAULT_SETTINGS, carryOverMonthEnd: false },
    plans: [plan('2026-12', 600000, 400000, 0)],
    fixedExpenses: [],
    transactions: []
  };
  const decBudget = C.computeMonth('2026-12', {
    ...dec,
    plans: [...nov.plans, ...dec.plans],
    fixedExpenses: [...nov.fixedExpenses],
    transactions: nov.transactions
  });
  assert.equal(decBudget.carryInCents, 0);
  assert.equal(decBudget.totalBudgetCents, 1000000);
});

test('开启月末结余结转时，上月正结余只计入一次', () => {
  const data = {
    settings: { ...C.DEFAULT_SETTINGS, carryOverMonthEnd: true },
    plans: [plan('2026-11', 600000, 400000, 0), plan('2026-12', 600000, 400000, 0)],
    fixedExpenses: [
      expense('e1', '2026-11', 250000),
      expense('e2', '2026-12', 250000)
    ],
    transactions: [tx('t1', '2026-11-01', 18000)]
  };
  const nov = C.computeMonth('2026-11', data);
  const dec = C.computeMonth('2026-12', data);
  assert.equal(nov.finalCarryCents, 750000 - 18000);
  assert.equal(dec.carryInCents, nov.finalCarryCents);
  assert.equal(dec.totalBudgetCents, 750000 + dec.carryInCents);
  // 再算一次不应累加
  const decAgain = C.computeMonth('2026-12', data);
  assert.equal(decAgain.carryInCents, nov.finalCarryCents);
});

test('负结余不转入下月，只结转正结余', () => {
  const data = {
    settings: { ...C.DEFAULT_SETTINGS, carryOverMonthEnd: true },
    plans: [plan('2026-11', 0, 0, 0), plan('2026-12', 0, 0, 0)],
    fixedExpenses: [],
    transactions: [tx('t1', '2026-11-01', 100)]
  };
  const dec = C.computeMonth('2026-12', data);
  assert.equal(dec.carryInCents, 0);
});

test('按分平均分配后总和严格等于预算', () => {
  const parts = C.allocateEvenly(10001, 3);
  assert.deepEqual(parts, [3334, 3334, 3333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 10001);
  const neg = C.allocateEvenly(-100, 3);
  assert.equal(neg.reduce((a, b) => a + b, 0), -100);
});

test('分类统计百分比按真实数据计算并合计约 100%', () => {
  const txs = [
    tx('t1', '2026-11-01', 3000, { categoryId: 'cat-food', categoryName: '日常饮食' }),
    tx('t2', '2026-11-02', 1000, { categoryId: 'cat-food', categoryName: '日常饮食' }),
    tx('t3', '2026-11-03', 6000, { categoryId: 'cat-shopping', categoryName: '购物' })
  ];
  const stats = C.categoryBreakdown(txs, C.DEFAULT_CATEGORIES);
  assert.equal(stats.totalCents, 10000);
  assert.equal(stats.rows[0].id, 'cat-shopping');
  assert.equal(stats.rows[0].percent, 60);
  assert.equal(stats.rows[1].percent, 40);
});

test('成员消费统计与占比正确', () => {
  const settings = { ...C.DEFAULT_SETTINGS, meName: '阿白', partnerName: '小棕' };
  const txs = [
    tx('t1', '2026-11-01', 3000, { payer: 'me' }),
    tx('t2', '2026-11-01', 2000, { payer: 'partner' }),
    tx('t3', '2026-11-01', 5000, { payer: 'shared' })
  ];
  const m = C.memberBreakdown(txs, settings);
  assert.equal(m.totalCents, 10000);
  assert.equal(m.me.label, '阿白');
  assert.equal(m.me.percent, 30);
  assert.equal(m.partner.percent, 20);
  assert.equal(m.shared.percent, 50);
});

test('重复导入相同数据不会产生重复记录', () => {
  const data = baseData('2026-11', [tx('t1', '2026-11-01', 18000)]);
  const bundle = C.buildBundle(data, { scope: 'all', deviceId: 'dev-a' });
  const result = C.mergeData(data, bundle.data);
  assert.equal(result.data.transactions.length, 1);
  assert.equal(result.stats.newRecords, 0);
  assert.equal(result.stats.unchangedRecords > 0, true);
});

test('两台设备分别新增不同消费后可以合并', () => {
  const local = baseData('2026-11', [tx('a1', '2026-11-01', 10000)]);
  const incoming = baseData('2026-11', [tx('b1', '2026-11-02', 20000)]);
  const result = C.mergeData(local, incoming);
  assert.equal(result.data.transactions.length, 2);
  assert.deepEqual(result.data.transactions.map(t => t.id).sort(), ['a1', 'b1']);
  assert.equal(result.stats.newRecords, 1);
});

test('同一记录修改版本按时间合并，旧版本不会覆盖新版本', () => {
  const local = baseData('2026-11', [tx('t1', '2026-11-01', 30000, {
    updatedAt: '2026-11-05T00:00:00.000Z'
  })]);
  const older = baseData('2026-11', [tx('t1', '2026-11-01', 10000, {
    updatedAt: '2026-11-04T00:00:00.000Z'
  })]);
  const r1 = C.mergeData(local, older);
  assert.equal(r1.data.transactions[0].amountCents, 30000);
  const newer = baseData('2026-11', [tx('t1', '2026-11-01', 40000, {
    updatedAt: '2026-11-06T00:00:00.000Z'
  })]);
  const r2 = C.mergeData(local, newer);
  assert.equal(r2.data.transactions[0].amountCents, 40000);
});

test('删除 tombstone 参与同步，不会被旧导入复活', () => {
  const old = baseData('2026-11', [tx('t1', '2026-11-01', 10000)]);
  const deleted = baseData('2026-11', [tx('t1', '2026-11-01', 10000, {
    deletedAt: '2026-11-07T00:00:00.000Z',
    updatedAt: '2026-11-07T00:00:00.000Z'
  })]);
  const r = C.mergeData(old, deleted);
  assert.ok(r.data.transactions[0].deletedAt);
  assert.equal(r.stats.deletedRecords, 1);
  const r2 = C.mergeData(r.data, old);
  assert.ok(r2.data.transactions[0].deletedAt, '旧数据不应复活删除记录');
  const budget = C.computeMonth('2026-11', r2.data);
  assert.equal(budget.totalSpentCents, 0);
});

test('合并只新增，不清空本地其他月份数据', () => {
  const local = baseData('2026-11', [tx('n1', '2026-11-11', 10000)]);
  local.plans.push(plan('2026-12', 500000, 500000, 0));
  const incoming = C.buildBundle(baseData('2026-12', [tx('d1', '2026-12-01', 5000)]), {
    scope: 'month', month: '2026-12'
  }).data;
  const r = C.mergeData(local, incoming);
  assert.ok(r.data.transactions.find(t => t.id === 'n1'));
  assert.ok(r.data.transactions.find(t => t.id === 'd1'));
  assert.ok(r.data.plans.find(p => p.month === '2026-11'));
  assert.ok(r.data.plans.find(p => p.month === '2026-12'));
});

test('导出包校验、月份范围与统计', () => {
  const data = baseData('2026-11', [
    tx('t1', '2026-11-01', 10000),
    tx('t2', '2026-12-01', 20000)
  ]);
  const all = C.buildBundle(data, { scope: 'all', deviceId: 'dev-a' });
  assert.equal(C.validateBundle(all), true);
  assert.equal(all.data.transactions.length, 2);
  const nov = C.buildBundle(data, { scope: 'month', month: '2026-11', deviceId: 'dev-a' });
  assert.equal(nov.data.transactions.length, 1);
  assert.equal(nov.month, '2026-11');
  assert.throws(() => C.validateBundle({ format: 'nope' }));
});

test('月度存款 = 收入 - 固定开支 - 日常消费（不重复计算）', () => {
  const data = baseData('2026-11', [tx('t1', '2026-11-01', 18000)]);
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.savingsCents, 1000000 - 250000 - 18000);
  assert.equal(b.remainingCents, 750000 - 18000);
  assert.equal(b.fixedTotalCents, 250000);
});

test('消费日期必须落在目标月份，不会串月', () => {
  const data = baseData('2026-11', [
    tx('t1', '2026-11-30', 1000),
    tx('t2', '2026-12-01', 9000)
  ]);
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.totalSpentCents, 1000);
});

/* ---------------- v1.1 主动存款 / 起始日 / 存款统计 ---------------- */

function v11Data(options) {
  const o = options || {};
  const month = o.month || '2026-11';
  return {
    settings: { ...C.DEFAULT_SETTINGS, carryOverMonthEnd: !!o.carry },
    plans: [C.normalizePlan({
      month,
      incomesCents: { me: 500000, partner: 500000, other: 0 },
      savingsCents: o.savings == null ? 200000 : o.savings,
      budgetStartMode: o.startDate ? 'custom' : 'month',
      budgetStartDate: o.startDate || `${month}-01`,
      updatedAt: '2026-11-01T00:00:00.000Z',
      updatedBy: 'dev-a'
    })],
    fixedExpenses: [
      expense('v1', month, 200000, '必要开支')
    ],
    transactions: o.transactions || [],
    categories: C.DEFAULT_CATEGORIES.map(c => ({ ...c, archived: false }))
  };
}

test('v1.1 测试1：主动存款 2000、固定 2000，收入 10000，可支配 6000', () => {
  const b = C.computeMonth('2026-11', v11Data());
  assert.equal(b.incomeCents, 1000000);
  assert.equal(b.activeSavingsCents, 200000);
  assert.equal(b.fixedTotalCents, 200000);
  assert.equal(b.disposableCents, 600000);
});

test('v1.1 测试2：主动存款 2000 + 剩余 1500 = 本月存款 3500', () => {
  const data = v11Data({
    transactions: [
      tx('s1', '2026-11-27', 100000),
      tx('s2', '2026-11-28', 120000),
      tx('s3', '2026-11-29', 120000),
      tx('s4', '2026-11-30', 110000)
    ]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.totalSpentCents, 450000);
  assert.equal(b.disposableRemainingCents, 150000);
  assert.equal(b.savingsCents, 350000);
});

test('v1.1 测试3：11月27日开始，6000 分 4 天，每天 1500', () => {
  const b = C.computeMonth('2026-11', v11Data({ startDate: '2026-11-27' }));
  assert.equal(b.budgetStartDate, '2026-11-27');
  assert.equal(b.budgetDays, 4);
  assert.equal(b.averageDailyCents, 150000);
  assert.deepEqual(
    b.dayList.slice(26).map(d => d.baseCents),
    [150000, 150000, 150000, 150000]
  );
  assert.equal(b.dayList[25].inBudgetPeriod, false);
  assert.equal(b.dayList[25].baseCents, 0);
  assert.equal(b.dayList[25].carryOutCents, 0);
});

test('v1.1 测试4：起始日前消费计入月度统计，但不参与结转', () => {
  const data = v11Data({
    startDate: '2026-11-27',
    transactions: [
      tx('old1', '2026-11-01', 300000),
      tx('old2', '2026-11-26', 200000),
      tx('active1', '2026-11-27', 100000)
    ]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.preStartSpentCents, 500000);
  assert.equal(b.activeSpentCents, 100000);
  assert.equal(b.totalSpentCents, 600000);
  assert.equal(b.dayList[0].spentCents, 300000);
  assert.equal(b.dayList[0].carryOutCents, 0);
  assert.equal(b.dayList[26].availableCents, 150000);
  assert.equal(b.dayList[26].carryOutCents, 50000);
  // 月度统计仍包含起始日前消费
  const stats = C.categoryBreakdown(data.transactions, data.categories);
  assert.equal(stats.totalCents, 600000);
});

test('v1.1 测试5：27日少花500，28日可用增加500', () => {
  const data = v11Data({
    startDate: '2026-11-27',
    transactions: [tx('c1', '2026-11-27', 100000)]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.dayList[26].baseCents, 150000);
  assert.equal(b.dayList[26].carryOutCents, 50000);
  assert.equal(b.dayList[27].availableCents, 200000);
});

test('v1.1 测试6：27日超支100，28日可用减少100', () => {
  const data = v11Data({
    startDate: '2026-11-27',
    transactions: [tx('o1', '2026-11-27', 160000)]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.dayList[26].overCents, 10000);
  assert.equal(b.dayList[26].carryOutCents, -10000);
  assert.equal(b.dayList[27].availableCents, 140000);
});

test('v1.1 测试8：本月存款不重复叠加期末结转', () => {
  const data = v11Data({
    startDate: '2026-11-27',
    transactions: [
      tx('d1', '2026-11-27', 100000),
      tx('d2', '2026-11-28', 120000),
      tx('d3', '2026-11-29', 120000),
      tx('d4', '2026-11-30', 110000)
    ]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.finalCarryCents, 150000);
  assert.equal(b.savingsCents, 350000);
  assert.equal(b.savingsCents, b.activeSavingsCents + b.disposableRemainingCents);
  assert.notEqual(b.savingsCents, b.activeSavingsCents + b.disposableRemainingCents + b.finalCarryCents);
});

test('v1.1 每月主动存款与起始日互相独立', () => {
  const nov = v11Data({ startDate: '2026-11-27' });
  const dec = v11Data({
    month: '2026-12',
    savings: 0,
    startDate: '2026-12-01'
  });
  const data = {
    ...nov,
    plans: [...nov.plans, ...dec.plans],
    fixedExpenses: [...nov.fixedExpenses, ...dec.fixedExpenses],
    transactions: []
  };
  const nb = C.computeMonth('2026-11', data);
  const db = C.computeMonth('2026-12', data);
  assert.equal(nb.activeSavingsCents, 200000);
  assert.equal(nb.budgetStartDate, '2026-11-27');
  assert.equal(db.activeSavingsCents, 0);
  assert.equal(db.budgetStartDate, '2026-12-01');
});

test('v1.1 超支导致存款为负时正确显示负数', () => {
  const data = v11Data({
    startDate: '2026-11-27',
    transactions: [tx('neg', '2026-11-27', 900000)]
  });
  const b = C.computeMonth('2026-11', data);
  assert.equal(b.disposableRemainingCents, -300000);
  assert.equal(b.savingsCents, -100000);
});

test('v1.1 旧计划默认主动存款 0、从月初开始', () => {
  const old = C.normalizePlan({
    month: '2026-11',
    incomesCents: { me: 500000, partner: 500000, other: 0 },
    updatedAt: '2026-11-01T00:00:00.000Z',
    updatedBy: 'old-device'
  });
  assert.equal(old.savingsCents, 0);
  assert.equal(old.budgetStartMode, 'month');
  assert.equal(old.budgetStartDate, '2026-11-01');
});

test('v1.1 自定义起始日期越界自动回退月初', () => {
  assert.equal(C.normalizeBudgetStartDate('2026-11', '2026-12-01'), '2026-11-01');
  assert.equal(C.normalizeBudgetStartDate('2026-11', '2026-11-31'), '2026-11-01');
  assert.equal(C.normalizeBudgetStartDate('2026-11', '2026-11-27'), '2026-11-27');
  assert.equal(C.budgetDayCount('2026-11', '2026-11-27'), 4);
});

test('v1.1 新记录未指定付款人，计入未指定历史桶', () => {
  const txNew = tx('n1', '2026-11-27', 1000, { payer: null });
  const m = C.memberBreakdown([txNew], C.DEFAULT_SETTINGS);
  assert.equal(m.unassigned.amountCents, 1000);
  assert.equal(m.hasHistoricalPayer, false);
  const txOld = tx('n2', '2026-11-27', 1000, { payer: 'partner' });
  const m2 = C.memberBreakdown([txNew, txOld], C.DEFAULT_SETTINGS);
  assert.equal(m2.unassigned.amountCents, 1000);
  assert.equal(m2.partner.amountCents, 1000);
  assert.equal(m2.hasHistoricalPayer, true);
});

/* ---------------- 累计总存款 ---------------- */

function savingsPlan(month, activeSavingsCents, incomeCents) {
  return {
    month,
    incomesCents: { me: incomeCents || 1000000, partner: 0, other: 0 },
    savingsCents: activeSavingsCents,
    budgetStartMode: 'month',
    budgetStartDate: `${month}-01`,
    updatedAt: '2026-11-01T00:00:00.000Z',
    updatedBy: 'dev-a'
  };
}

function savingsData() {
  const months = [
    ['2026-08', 200000, 600000],
    ['2026-09', 200000, 650000],
    ['2026-10', 150000, 670000],
    ['2026-11', 200000, 550000]
  ];
  return {
    settings: { ...C.DEFAULT_SETTINGS, carryOverMonthEnd: false },
    plans: months.map(([m, active]) => savingsPlan(m, active)),
    fixedExpenses: months.map(([m], i) => expense(`fixed-${i}`, m, 100000, '固定开支')),
    transactions: months.map(([m, , spent], i) => tx(`tx-${i}`, `${m}-15`, spent, { categoryId: `cat-${i}` })),
    categories: C.DEFAULT_CATEGORIES.map(c => ({ ...c, archived: false }))
  };
}

test('累计存款：4 个月合计 11300，元/分精度正确', () => {
  const data = savingsData();
  const summary = C.cumulativeSavings(data, '2026-11');
  assert.equal(summary.rows.length, 4);
  assert.deepEqual(summary.rows.map(r => r.savingsCents), [300000, 250000, 230000, 350000]);
  assert.equal(summary.totalCents, 1130000);
  assert.equal(summary.currentMonthCents, 350000);
  assert.equal(summary.historicalCents, 780000);
  assert.equal(summary.recordedMonths, 4);
});

test('累计存款：重复月份只统计一次，未来月份不计入当前累计', () => {
  const data = savingsData();
  data.plans.push(savingsPlan('2026-08', 200000));
  const summary = C.cumulativeSavings(data, '2026-11');
  assert.equal(summary.rows.length, 4);
  assert.equal(summary.totalCents, 1130000);

  const dec = savingsPlan('2026-12', 100000);
  data.plans.push(dec);
  data.transactions.push(tx('dec-none', '2026-12-01', 0, { amountCents: 0 }));
  assert.equal(C.cumulativeSavings(data, '2026-11').totalCents, 1130000);
  const withDec = C.cumulativeSavings(data, '2026-12');
  assert.equal(withDec.totalCents, 2130000);
  assert.equal(withDec.rows.length, 5);
  assert.equal(withDec.currentMonthCents, 1000000);
});

test('累计存款：新增月份会自动增加合计', () => {
  const data = savingsData();
  const beforeData = {
    ...data,
    plans: data.plans.filter(p => p.month !== '2026-11'),
    fixedExpenses: data.fixedExpenses.filter(e => e.month !== '2026-11'),
    transactions: data.transactions.filter(t => !t.date.startsWith('2026-11'))
  };
  assert.equal(C.cumulativeSavings(beforeData, '2026-10').totalCents, 780000);
  assert.equal(C.cumulativeSavings(data, '2026-11').totalCents, 1130000);
});

test('累计存款：修改历史主动存款只重分配预算，不重复计入存款', () => {
  const activeChanged = savingsData();
  activeChanged.plans = activeChanged.plans.map(p =>
    p.month === '2026-09' ? { ...p, savingsCents: 300000 } : p
  );
  const baseSep = C.computeMonth('2026-09', savingsData());
  const changedSep = C.computeMonth('2026-09', activeChanged);
  assert.equal(changedSep.activeSavingsCents, 300000);
  assert.equal(changedSep.disposableRemainingCents, baseSep.disposableRemainingCents - 100000);
  assert.equal(changedSep.savingsCents, baseSep.savingsCents);
  assert.equal(
    C.cumulativeSavings(activeChanged, '2026-11').totalCents,
    C.cumulativeSavings(savingsData(), '2026-11').totalCents
  );

  const incomeChanged = savingsData();
  incomeChanged.plans = incomeChanged.plans.map(p =>
    p.month === '2026-09' ? { ...p, incomesCents: { ...p.incomesCents, me: 1100000 } } : p
  );
  assert.equal(C.cumulativeSavings(incomeChanged, '2026-11').totalCents, 1230000);
});

test('累计存款：修改历史消费会同步减少本月存款与累计', () => {
  const spendChanged = savingsData();
  spendChanged.transactions = spendChanged.transactions.map(t =>
    t.date.slice(0, 7) === '2026-09' ? { ...t, amountCents: 700000 } : t
  );
  assert.equal(C.cumulativeSavings(spendChanged, '2026-11').totalCents, 1080000);
});

test('累计存款：负数月份按负数计入，不强行归零', () => {
  const data = savingsData();
  data.transactions = data.transactions.map(t =>
    t.date.slice(0, 7) === '2026-10' ? { ...t, amountCents: 1200000 } : t
  );
  const oct = C.computeMonth('2026-10', data);
  assert.equal(oct.savingsCents, -300000);
  const summary = C.cumulativeSavings(data, '2026-11');
  assert.equal(summary.rows.find(r => r.month === '2026-10').savingsCents, -300000);
  assert.equal(summary.totalCents, 600000);
});

test('累计存款：不把每日结转余额重复加进合计', () => {
  const data = savingsData();
  data.settings = { ...data.settings, carryOverMonthEnd: true };
  const summary = C.cumulativeSavings(data, '2026-11');
  const manual = summary.rows.reduce((sum, row) => sum + row.savingsCents, 0);
  assert.equal(summary.totalCents, manual);
  const withCarryAdded = summary.rows.reduce((sum, row) => {
    const b = C.computeMonth(row.month, data);
    return sum + row.activeSavingsCents + row.disposableRemainingCents + b.finalCarryCents;
  }, 0);
  assert.notEqual(summary.totalCents, withCarryAdded);
});
