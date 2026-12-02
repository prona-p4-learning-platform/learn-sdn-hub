import {
  DEFAULT_SETTINGS,
  GENERATOR_VERSION,
  SETTING_OPTIONS,
  WORLD_RADII,
  hashSeedText,
  isWorldSettings,
  resolveSettings,
  settingsInput,
  worldRadius,
} from "../../src/world/settings";

// #23, #45, review B5: generation settings are bounded integers, fixed at
// creation; options and defaults from GDD section 4

const noRandom = (): number => {
  throw new Error("no random seed expected");
};

describe("world settings", () => {
  it("starts at generator version 1", () => {
    expect(GENERATOR_VERSION).toBe(1);
  });

  it("has the options of GDD section 4, in stored order", () => {
    expect(SETTING_OPTIONS).toEqual({
      worldSize: ["small", "medium", "large"],
      relief: ["gentle", "normal", "rugged"],
      biomeSize: ["small", "normal", "large"],
      deposits: ["sparse", "normal", "rich"],
      surfaceResources: ["sparse", "normal", "rich"],
    });
  });

  it("maps world sizes to a radius of 4096, 8192 and 16 384 m (#95)", () => {
    expect(WORLD_RADII).toEqual([4096, 8192, 16_384]);
    expect(worldRadius({ worldSize: 0 })).toBe(4096);
    expect(worldRadius({ worldSize: 2 })).toBe(16_384);
  });

  it("defaults to a medium world with everything normal", () => {
    expect(resolveSettings({}, () => 7)).toEqual({
      seed: 7,
      ...DEFAULT_SETTINGS,
    });
    expect(DEFAULT_SETTINGS).toEqual({
      worldSize: 1,
      relief: 1,
      biomeSize: 1,
      deposits: 1,
      surfaceResources: 1,
    });
  });

  it("keeps the given settings and a numeric seed as they are", () => {
    expect(
      resolveSettings(
        {
          seed: 4_294_967_295,
          worldSize: 2,
          relief: 0,
          biomeSize: 2,
          deposits: 0,
          surfaceResources: 2,
        },
        noRandom,
      ),
    ).toEqual({
      seed: 4_294_967_295,
      worldSize: 2,
      relief: 0,
      biomeSize: 2,
      deposits: 0,
      surfaceResources: 2,
    });
  });

  it("hashes a text seed with FNV-1a over UTF-8", () => {
    // reference vectors of FNV-1a 32
    expect(hashSeedText("a")).toBe(0xe40c292c);
    expect(hashSeedText("foobar")).toBe(0xbf9cf968);
    // multi-byte text hashes its UTF-8 bytes (not Latin-1: 0x77ee4e78), so
    // every client agrees; computed independently
    expect(hashSeedText("Grüße")).toBe(0xb8226e38);
    expect(resolveSettings({ seed: "foobar" }, noRandom).seed).toBe(0xbf9cf968);
  });

  it("asks for a random seed only when none is given", () => {
    const random = jest.fn(() => 2 ** 32 + 5); // wrapped into u32
    expect(resolveSettings({ deposits: 2 }, random).seed).toBe(5);
    expect(random).toHaveBeenCalledTimes(1);
  });

  it("checks creation input against the bounds", () => {
    expect(settingsInput({ seed: "x", relief: 2 })).toEqual({
      seed: "x",
      relief: 2,
    });
    for (const input of [
      null,
      [],
      { worldSize: 3 },
      { biomeSize: -1 },
      { seed: 2 ** 32 },
      { seed: "" },
      { unknown: 1 },
    ]) {
      expect(settingsInput(input)).toBeNull();
    }
  });

  it("recognises complete stored settings only", () => {
    const settings = resolveSettings({}, () => 1);
    expect(isWorldSettings(settings)).toBe(true);
    expect(isWorldSettings({ ...settings, extra: 1 })).toBe(false);
    expect(isWorldSettings({ ...settings, relief: 3 })).toBe(false);
    const { seed: _seed, ...withoutSeed } = settings;
    expect(isWorldSettings(withoutSeed)).toBe(false);
  });
});
