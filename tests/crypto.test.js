'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const Crypto = require('../js/crypto.js');

function makeBundle() {
  return C.buildBundle({
    settings: { ...C.DEFAULT_SETTINGS, familyName: '小狗之家' },
    categories: C.DEFAULT_CATEGORIES,
    plans: [{
      month: '2026-11',
      incomesCents: { me: 600000, partner: 400000, other: 0 },
      updatedAt: '2026-11-01T00:00:00.000Z', updatedBy: 'dev-a'
    }],
    fixedExpenses: [],
    transactions: [{
      id: 't1', date: '2026-11-27', time: '12:30', amountCents: 10800,
      categoryId: 'cat-food', categoryName: '日常饮食', payer: 'me',
      note: '午餐', createdAt: '2026-11-27T04:30:00.000Z',
      updatedAt: '2026-11-27T04:30:00.000Z', updatedBy: 'dev-a', deletedAt: null
    }]
  }, { scope: 'all', deviceId: 'dev-a' });
}

test('AES-GCM 加密导出/解密还原完整数据', async () => {
  const bundle = makeBundle();
  const encrypted = await Crypto.encryptData(bundle, '我们的纪念日2026');
  assert.equal(encrypted.format, Crypto.ENCRYPTED_FORMAT);
  assert.equal(encrypted.cipher.name, 'AES-GCM');
  assert.equal(encrypted.kdf.iterations, 310000);
  assert.ok(!JSON.stringify(encrypted).includes('小狗之家'));
  assert.ok(!JSON.stringify(encrypted).includes('午餐'));
  const decrypted = await Crypto.decryptData(encrypted, '我们的纪念日2026');
  assert.deepEqual(decrypted, bundle);
});

test('错误密码无法解密且提示明确', async () => {
  const encrypted = await Crypto.encryptData(makeBundle(), 'correct-password');
  await assert.rejects(
    () => Crypto.decryptData(encrypted, 'wrong-password'),
    /密码不正确/
  );
});

test('相同内容每次加密 salt 与 IV 不同', async () => {
  const bundle = makeBundle();
  const a = await Crypto.encryptData(bundle, 'same-password');
  const b = await Crypto.encryptData(bundle, 'same-password');
  assert.notEqual(a.kdf.salt, b.kdf.salt);
  assert.notEqual(a.cipher.iv, b.cipher.iv);
  assert.notEqual(a.payload, b.payload);
});

test('拒绝过短密码与损坏文件', async () => {
  await assert.rejects(() => Crypto.encryptData(makeBundle(), '123'), /至少/);
  await assert.rejects(
    () => Crypto.decryptData({ format: 'line-dog-ledger-encrypted', version: 1, kdf: {}, cipher: {}, payload: '' }, '123456'),
    /损坏/
  );
});

test('加密后的 JSON 文件仍可被 JSON 序列化传输', async () => {
  const encrypted = await Crypto.encryptData(makeBundle(), '123456');
  const text = JSON.stringify(encrypted);
  const parsed = JSON.parse(text);
  assert.equal(Crypto.isEncryptedEnvelope(parsed), true);
  const decrypted = await Crypto.decryptData(parsed, '123456');
  assert.equal(decrypted.data.transactions[0].amountCents, 10800);
});
