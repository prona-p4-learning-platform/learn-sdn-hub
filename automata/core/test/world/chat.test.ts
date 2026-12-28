import { MAX_CHAT_LENGTH, chatText, isChatText } from "../../src/world/chat";

// what counts as a chat message (Stage 3 Task 9, #107)

describe("chat text", () => {
  it.each([
    ["Hallo zusammen", "Hallo zusammen"],
    ["  Grüße,   Zoë \t", "Grüße, Zoë"],
    ["two\nlines\r\nand more", "two lines and more"],
    ["bell\u{7} and null\u{0}", "bell and null"],
    ["👩‍👩‍👧 東京 שלום", "👩‍👩‍👧 東京 שלום"],
    // no message turns the rest of the line around
    ["abc\u{202e}dcba\u{2066}x", "abcdcbax"],
  ])("%j is sent as %j", (typed, text) => {
    expect(chatText(typed)).toBe(text);
    expect(isChatText(text)).toBe(true);
  });

  it.each(["", "   ", "\n\t", "\u{200b}\u{200d}", "\u{d800}"])(
    "%j is no message",
    (typed) => {
      expect(chatText(typed)).toBeNull();
      expect(isChatText(typed)).toBe(false);
    },
  );

  it("counts code points, up to the limit", () => {
    const longest = "🙂".repeat(MAX_CHAT_LENGTH);
    expect(chatText(longest)).toBe(longest);
    expect(isChatText(longest)).toBe(true);
    expect(chatText(`${longest}x`)).toBeNull();
    expect(isChatText(`${longest}x`)).toBe(false);
  });

  it.each([" a", "a  b", "a\nb", "a\u{202e}", 5, null, undefined])(
    "%j does not go over the wire",
    (value) => {
      expect(isChatText(value)).toBe(false);
    },
  );
});
