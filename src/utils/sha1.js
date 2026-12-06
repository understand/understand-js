/**
 * Minimal SHA-1 (hex digest of the UTF-8 encoding of a string).
 *
 * Replaces the `js-sha1` package, which runs `eval("require('crypto')")` as soon
 * as it detects Node.js and therefore crashes when the SDK is loaded as an ES
 * module (Node ESM, Next.js server code).
 *
 * For ASCII input (class names, URLs: what `group_id` is built from) the output is
 * identical to js-sha1, so existing error groups do not change. For multi-byte
 * text this returns the correct SHA-1; js-sha1 0.6's browser code path produced
 * wrong digests when multi-byte characters crossed a 64-byte block boundary.
 */

/**
 * @param  {string} text
 * @return {number[]} UTF-8 bytes
 */
function utf8Bytes(text) {
  const bytes = [];

  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);

    // Combine surrogates into one code point like js-sha1 did: any 0xD800-0xDFFF
    // unit consumes the next unit (0 when missing), even when the pair is malformed.
    if (code >= 0xd800 && code < 0xe000) {
      i++;
      code =
        0x10000 +
        (((code & 0x3ff) << 10) | ((text.charCodeAt(i) || 0) & 0x3ff));
    }

    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }

  return bytes;
}

function rotl(value, bits) {
  return (value << bits) | (value >>> (32 - bits));
}

/**
 * @param  {string} message
 * @return {string} 40 character lowercase hex digest
 */
export default function sha1(message) {
  const bytes = utf8Bytes(String(message));
  const bitLength = bytes.length * 8;

  // padding: 0x80, zeros, then the 64-bit message length (big endian)
  bytes.push(0x80);

  while (bytes.length % 64 !== 56) {
    bytes.push(0);
  }

  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;

  bytes.push(
    (high >>> 24) & 0xff,
    (high >>> 16) & 0xff,
    (high >>> 8) & 0xff,
    high & 0xff,
    (low >>> 24) & 0xff,
    (low >>> 16) & 0xff,
    (low >>> 8) & 0xff,
    low & 0xff
  );

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Array(80);

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] =
        (bytes[j] << 24) |
        (bytes[j + 1] << 16) |
        (bytes[j + 2] << 8) |
        bytes[j + 3];
    }

    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f;
      let k;

      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  return [h0, h1, h2, h3, h4]
    .map(h => ('00000000' + (h >>> 0).toString(16)).slice(-8))
    .join('');
}
