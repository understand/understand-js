import nodeCrypto from 'crypto';
import sha1 from 'applicationRoot/utils/sha1';
import uuid from 'applicationRoot/utils/uuid';

const reference = text =>
  nodeCrypto
    .createHash('sha1')
    .update(text, 'utf8')
    .digest('hex');

const randomText = (length, maxCode) => {
  let text = '';

  for (let i = 0; i < length; i++) {
    let code = Math.floor(Math.random() * maxCode);

    // keep the text valid UTF-16: lone surrogates have no single correct encoding
    if (code >= 0xd800 && code < 0xe000) {
      code = 0x41;
    }

    text += String.fromCharCode(code);
  }

  return text;
};

describe('sha1', () => {
  test('matches the known SHA-1 test vectors', () => {
    expect(sha1('')).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(sha1('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(
      sha1('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')
    ).toBe('84983e441c3bd26ebaae4aa1f95129e5e54670f1');
  });

  test('matches Node crypto for ASCII, multi-byte and emoji text', () => {
    const inputs = [
      'TypeError#https://example.com/app.js#42',
      'ünïcödé — 日本語 — emoji 😀👍🏽',
      '\u0000\u007f\u0080߿ࠀ￿'
    ];

    // lengths around the 55/56/64 byte padding boundaries
    for (let length = 0; length < 200; length++) {
      inputs.push('x'.repeat(length), 'é'.repeat(length), '日'.repeat(length));
    }

    for (let i = 0; i < 300; i++) {
      inputs.push(randomText(Math.floor(Math.random() * 300), 0xffff));
    }

    for (const input of inputs) {
      expect(sha1(input)).toBe(reference(input));
    }
  });

  // group_id and session_id come from ASCII text (class names, URLs, user
  // agents): they must stay identical to what the old js-sha1 dependency produced
  test('produces the same output as js-sha1 (browser path) for ASCII text', () => {
    window.JS_SHA1_NO_NODE_JS = true;
    let jsSha1;
    jest.isolateModules(() => {
      jsSha1 = require('js-sha1');
    });

    const inputs = ['undefined#undefined#undefined'];

    for (let i = 0; i < 300; i++) {
      inputs.push(randomText(Math.floor(Math.random() * 400), 0x80));
    }

    for (const input of inputs) {
      expect(sha1(input)).toBe(jsSha1(input));
    }
  });
});

describe('uuid', () => {
  test('returns RFC 4122 version 4 UUIDs', () => {
    const seen = new Set();

    for (let i = 0; i < 500; i++) {
      const id = uuid();

      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
      seen.add(id);
    }

    expect(seen.size).toBe(500);
  });
});
