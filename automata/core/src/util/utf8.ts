// UTF-8 without TextEncoder/TextDecoder: core declares no environment
// globals (review A3), so the protocol encodes its strings itself

const REPLACEMENT_CHARACTER = 0xfffd;
// String.fromCharCode takes its code units as arguments: decode in chunks
// so long strings stay far below the engines' argument limits
const DECODE_CHUNK = 0x1000;

// encodes like TextEncoder: lone surrogates become U+FFFD
export function encodeUtf8(text: string): Uint8Array {
  // at most 3 bytes per UTF-16 code unit (a surrogate pair: 4 bytes for 2)
  const out = new Uint8Array(text.length * 3);
  let n = 0;

  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);

    if (cp >= 0xd800 && cp <= 0xdfff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (cp <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else {
        cp = REPLACEMENT_CHARACTER;
      }
    }

    if (cp < 0x80) {
      out[n++] = cp;
    } else if (cp < 0x800) {
      out[n++] = 0xc0 | (cp >> 6);
      out[n++] = 0x80 | (cp & 0x3f);
    } else if (cp < 0x10000) {
      out[n++] = 0xe0 | (cp >> 12);
      out[n++] = 0x80 | ((cp >> 6) & 0x3f);
      out[n++] = 0x80 | (cp & 0x3f);
    } else {
      out[n++] = 0xf0 | (cp >> 18);
      out[n++] = 0x80 | ((cp >> 12) & 0x3f);
      out[n++] = 0x80 | ((cp >> 6) & 0x3f);
      out[n++] = 0x80 | (cp & 0x3f);
    }
  }

  return out.slice(0, n);
}

// strict decoding: throws a RangeError on anything that is not well-formed
// UTF-8 (stray or missing continuation bytes, overlong forms, surrogates,
// code points above U+10FFFF, truncated sequences)
export function decodeUtf8(bytes: Uint8Array): string {
  let result = "";
  const units: number[] = [];
  let i = 0;

  while (i < bytes.length) {
    const lead = bytes[i];
    let cp: number;
    let continuation: number;
    let minimum: number;

    if (lead < 0x80) {
      cp = lead;
      continuation = 0;
      minimum = 0;
    } else if (lead >= 0xc2 && lead <= 0xdf) {
      cp = lead & 0x1f;
      continuation = 1;
      minimum = 0x80;
    } else if (lead >= 0xe0 && lead <= 0xef) {
      cp = lead & 0x0f;
      continuation = 2;
      minimum = 0x800;
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      cp = lead & 0x07;
      continuation = 3;
      minimum = 0x10000;
    } else {
      throw new RangeError(`invalid UTF-8 lead byte at ${i}`);
    }

    if (i + continuation >= bytes.length) {
      throw new RangeError(`truncated UTF-8 sequence at ${i}`);
    }
    for (let k = 1; k <= continuation; k++) {
      const byte = bytes[i + k];
      if ((byte & 0xc0) !== 0x80) {
        throw new RangeError(`invalid UTF-8 continuation byte at ${i + k}`);
      }
      cp = (cp << 6) | (byte & 0x3f);
    }
    if (cp < minimum || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      throw new RangeError(`invalid UTF-8 code point at ${i}`);
    }

    if (cp >= 0x10000) {
      const offset = cp - 0x10000;
      units.push(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
    } else {
      units.push(cp);
    }
    i += continuation + 1;

    if (units.length >= DECODE_CHUNK) {
      result += String.fromCharCode(...units);
      units.length = 0;
    }
  }

  return result + String.fromCharCode(...units);
}
