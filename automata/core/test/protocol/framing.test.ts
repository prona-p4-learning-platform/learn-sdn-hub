import {
  MAX_FRAME_BYTES,
  ProtocolError,
  Tag,
  decodeFrame,
  encodeFrame,
  isControlTag,
} from "../../src/protocol/framing";

describe("framing", () => {
  it("round-trips tag and payload", () => {
    const frame = encodeFrame(Tag.Move, Uint8Array.from([1, 2, 3]));

    expect(Array.from(frame)).toEqual([Tag.Move, 1, 2, 3]);

    const { tag, payload } = decodeFrame(frame);

    expect(tag).toBe(Tag.Move);
    expect(Array.from(payload)).toEqual([1, 2, 3]);
  });

  it("accepts a frame of exactly the maximum size", () => {
    const frame = encodeFrame(Tag.Hello, new Uint8Array(MAX_FRAME_BYTES - 1));

    expect(frame.length).toBe(64 * 1024);
    expect(decodeFrame(frame).payload.length).toBe(MAX_FRAME_BYTES - 1);
  });

  it("gives every message a unique tag, control tags below 0x40", () => {
    const tags = Object.values(Tag);

    expect(new Set(tags).size).toBe(tags.length);
    for (const tag of tags) {
      expect(tag).toBeGreaterThanOrEqual(0);
      expect(tag).toBeLessThanOrEqual(0xff);
    }
    expect(isControlTag(Tag.Hello)).toBe(true);
    expect(isControlTag(Tag.SetDisplayName)).toBe(true);
    expect(isControlTag(Tag.Welcome)).toBe(false);
    expect(isControlTag(Tag.PlayerLeft)).toBe(false);
  });

  it("keeps the Notice tag the backend proxy writes without core (#162)", () => {
    expect(Tag.Notice).toBe(0x02);
  });

  it.each([
    ["an empty frame", new Uint8Array(0)],
    ["an unknown control tag", Uint8Array.from([0x00])],
    ["an unknown binary tag", Uint8Array.from([0xff, 1, 2])],
    [
      "a frame over 64 KiB",
      new Uint8Array(MAX_FRAME_BYTES + 1).fill(Tag.Move, 0, 1),
    ],
  ])("rejects %s", (_name, frame) => {
    expect(() => decodeFrame(frame)).toThrow(ProtocolError);
  });

  it("refuses to encode an unknown tag or an oversized payload", () => {
    expect(() => encodeFrame(0xff, new Uint8Array(0))).toThrow(ProtocolError);
    expect(() =>
      encodeFrame(Tag.Move, new Uint8Array(MAX_FRAME_BYTES)),
    ).toThrow(ProtocolError);
  });
});
