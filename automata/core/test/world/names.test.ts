import { isValidName } from "../../src/world/names";

// #108, #190: display and world names

describe("name rules", () => {
  it.each([
    "Jürgen Müßig",
    "Ada",
    "a",
    "Class 3b",
    "O'Brien",
    "team_red-2.0",
    "Łukasz Żółć",
    "Ελένη",
    "王小明",
    "über", // a combining diaeresis
    "x".repeat(32),
  ])("accepts %p", (name) => {
    expect(isValidName(name)).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["33 characters", "x".repeat(33)],
    ["a leading space", " Ada"],
    ["a trailing space", "Ada "],
    ["two spaces in a row", "Ada  Lovelace"],
    ["a tab", "Ada\tLovelace"],
    ["a line break", "Ada\nLovelace"],
    ["a no-break space", "Ada Lovelace"],
    ["a zero-width space", "Ada​Lovelace"],
    ["a control character", "Ada\u0007"],
    ["an emoji", "Ada 🙂"],
    ["a symbol", "Ada <3"],
    ["an at sign", "ada@example.org"],
    ["a lone surrogate", "Ada\ud800"],
    ["not a string", 42],
  ])("refuses %s", (_case, name) => {
    expect(isValidName(name)).toBe(false);
  });
});
