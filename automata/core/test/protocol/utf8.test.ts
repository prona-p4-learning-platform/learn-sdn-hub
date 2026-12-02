import { decodeUtf8, encodeUtf8 } from "../../src/util/utf8";

const bytes = (values: number[]): Uint8Array => Uint8Array.from(values);

function utf8Length(codePoint: number): number {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  if (codePoint < 0x10000) return 3;
  return 4;
}

describe("utf8", () => {
  it.each([
    ["", []],
    ["A", [0x41]],
    ["ü", [0xc3, 0xbc]],
    ["ß", [0xc3, 0x9f]],
    ["€", [0xe2, 0x82, 0xac]],
    ["🙂", [0xf0, 0x9f, 0x99, 0x82]],
  ])("encodes and decodes %j", (text, expected) => {
    expect(Array.from(encodeUtf8(text))).toEqual(expected);
    expect(decodeUtf8(bytes(expected))).toBe(text);
  });

  it("round-trips text with umlauts, CJK and emoji", () => {
    const text = "Grüße aus Köln, Jürgen Müßig: 東京 🙂👍🏽";

    expect(decodeUtf8(encodeUtf8(text))).toBe(text);
  });

  it("round-trips every Unicode scalar value", () => {
    const chunk = 0x1000;

    for (let start = 0; start <= 0x10ffff; start += chunk) {
      const codePoints: number[] = [];
      let expectedLength = 0;
      for (let cp = start; cp < start + chunk && cp <= 0x10ffff; cp++) {
        if (cp >= 0xd800 && cp <= 0xdfff) continue; // surrogates are not scalar values
        codePoints.push(cp);
        expectedLength += utf8Length(cp);
      }
      const text = String.fromCodePoint(...codePoints);
      const encoded = encodeUtf8(text);

      expect(encoded.length).toBe(expectedLength);
      expect(decodeUtf8(encoded)).toBe(text);
    }
  });

  it("encodes lone surrogates as U+FFFD", () => {
    expect(Array.from(encodeUtf8("a\ud800b"))).toEqual([
      0x61, 0xef, 0xbf, 0xbd, 0x62,
    ]);
    expect(Array.from(encodeUtf8("\udc00"))).toEqual([0xef, 0xbf, 0xbd]);
    expect(Array.from(encodeUtf8("x\ud83d"))).toEqual([0x78, 0xef, 0xbf, 0xbd]);
  });

  it.each([
    ["a stray continuation byte", [0x80]],
    ["an invalid lead byte", [0xff]],
    ["a truncated two-byte sequence", [0xc3]],
    ["a truncated four-byte sequence", [0xf0, 0x9f, 0x99]],
    ["a missing continuation byte", [0xe2, 0x28, 0xa1]],
    ["an overlong two-byte encoding", [0xc0, 0xaf]],
    ["an overlong three-byte encoding", [0xe0, 0x80, 0xaf]],
    ["an overlong four-byte encoding", [0xf0, 0x80, 0x80, 0xaf]],
    ["an encoded surrogate", [0xed, 0xa0, 0x80]],
    ["a code point above U+10FFFF", [0xf4, 0x90, 0x80, 0x80]],
  ])("rejects %s", (_name, invalid) => {
    expect(() => decodeUtf8(bytes(invalid))).toThrow(RangeError);
  });
});
