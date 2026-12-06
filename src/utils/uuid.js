import { getGlobalObject } from './helpers';

/**
 * Random UUID v4.
 *
 * Replaces the `uuid-random` package, which relies on CommonJS `module`/`require`
 * detection and does not work when the SDK is loaded as an ES module.
 * Uses the Web Crypto API (browsers, Node.js 18+, edge runtimes) when available.
 *
 * @return {string}
 */
export default function uuid() {
  const global = getGlobalObject();
  const crypto = global.crypto || global.msCrypto;
  const bytes = new Array(16);

  if (crypto && typeof crypto.getRandomValues === 'function') {
    const random = crypto.getRandomValues(new Uint8Array(16));

    for (let i = 0; i < 16; i++) {
      bytes[i] = random[i];
    }
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  // version 4 and RFC 4122 variant
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.map(b => ('0' + b.toString(16)).slice(-2)).join('');

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join('-');
}
