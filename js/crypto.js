/* ============================================================
 * 线条小狗 · 情侣家庭记账本
 * crypto.js — 共享文件的 AES-GCM 加密 / 解密
 *
 * - 密钥由用户密码经 PBKDF2-SHA256（310,000 次）派生。
 * - 每次导出使用新的随机 salt 与 IV。
 * - 加密文件仍是可传输的 JSON；密码不会写入文件，也不会保存到本地。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.LedgerCrypto = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ENCRYPTED_FORMAT = 'line-dog-ledger-encrypted';
  const ENCRYPTED_VERSION = 1;
  const KDF_ITERATIONS = 310000;
  const AAD = new TextEncoder().encode('line-dog-ledger:v1');

  function cryptoObj() {
    const c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!c || !c.subtle) {
      throw new Error('当前环境不支持 Web Crypto。请通过 HTTPS 或 localhost 打开应用。');
    }
    return c;
  }

  function randomBytes(length) {
    const c = cryptoObj();
    const bytes = new Uint8Array(length);
    c.getRandomValues(bytes);
    return bytes;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    if (typeof btoa === 'function') return btoa(binary);
    return Buffer.from(bytes).toString('base64');
  }

  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      const bin = atob(String(b64));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    return new Uint8Array(Buffer.from(String(b64), 'base64'));
  }

  function textToBytes(text) {
    return new TextEncoder().encode(text);
  }

  function bytesToText(bytes) {
    return new TextDecoder().decode(bytes);
  }

  async function deriveKey(password, salt, iterations) {
    const c = cryptoObj();
    if (!password || String(password).length < 4) {
      throw new Error('共享密码至少需要 4 个字符');
    }
    const material = await c.subtle.importKey(
      'raw',
      textToBytes(String(password)),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return c.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt,
        iterations: iterations || KDF_ITERATIONS,
        hash: 'SHA-256'
      },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptData(payload, password) {
    if (!payload || typeof payload !== 'object') throw new Error('没有可导出的数据');
    const c = cryptoObj();
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(password, salt, KDF_ITERATIONS);
    const plaintext = textToBytes(JSON.stringify(payload));
    const cipher = await c.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: AAD, tagLength: 128 },
      key,
      plaintext
    );
    return {
      format: ENCRYPTED_FORMAT,
      version: ENCRYPTED_VERSION,
      createdAt: new Date().toISOString(),
      kdf: {
        name: 'PBKDF2',
        hash: 'SHA-256',
        iterations: KDF_ITERATIONS,
        salt: bytesToBase64(salt)
      },
      cipher: {
        name: 'AES-GCM',
        iv: bytesToBase64(iv),
        tagLength: 128
      },
      payload: bytesToBase64(new Uint8Array(cipher))
    };
  }

  function isEncryptedEnvelope(obj) {
    return !!obj && typeof obj === 'object' &&
      obj.format === ENCRYPTED_FORMAT &&
      !!obj.kdf && !!obj.cipher &&
      typeof obj.payload === 'string';
  }

  async function decryptData(envelope, password) {
    if (!isEncryptedEnvelope(envelope)) throw new Error('这不是加密的家庭账本文件');
    if (envelope.version !== ENCRYPTED_VERSION) {
      throw new Error('加密文件版本不受支持，请升级应用');
    }
    if (!password) throw new Error('请输入共享密码');
    const c = cryptoObj();
    let salt;
    let iv;
    try {
      salt = base64ToBytes(envelope.kdf.salt);
      iv = base64ToBytes(envelope.cipher.iv);
    } catch (_) {
      throw new Error('加密文件已损坏');
    }
    if (!salt.length || !iv.length) throw new Error('加密文件已损坏');
    const iterations = Number(envelope.kdf.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 2000000) {
      throw new Error('加密参数异常，已拒绝解密');
    }
    const key = await deriveKey(password, salt, iterations);
    try {
      const plain = await c.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: AAD, tagLength: 128 },
        key,
        base64ToBytes(envelope.payload)
      );
      const text = bytesToText(plain);
      return JSON.parse(text);
    } catch (_) {
      throw new Error('密码不正确，或文件已经损坏');
    }
  }

  function isEncryptedFileObject(obj) {
    return isEncryptedEnvelope(obj);
  }

  return {
    ENCRYPTED_FORMAT,
    ENCRYPTED_VERSION,
    KDF_ITERATIONS,
    encryptData,
    decryptData,
    isEncryptedEnvelope,
    isEncryptedFileObject,
    bytesToBase64,
    base64ToBytes
  };
});
