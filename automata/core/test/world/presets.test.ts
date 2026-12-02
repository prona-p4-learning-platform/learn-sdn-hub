import { isPresetLabel, presetOf } from "../../src/world/presets";

// #45, #189: presets set deposits and surface resources; a world's preset is
// derived from its stored settings

describe("presets", () => {
  it.each([
    [1, 1, "standard"],
    [0, 0, "scarce"],
    [2, 2, "plentiful"],
    [0, 2, "custom"],
    [1, 0, "custom"],
  ] as const)(
    "names deposits %p and surface resources %p %p",
    (deposits, surfaceResources, label) => {
      expect(presetOf({ deposits, surfaceResources })).toBe(label);
    },
  );

  it("ignores size, relief and biome size", () => {
    expect(
      presetOf({
        deposits: 0,
        surfaceResources: 0,
        worldSize: 2,
        relief: 0,
        biomeSize: 2,
      } as Parameters<typeof presetOf>[0]),
    ).toBe("scarce");
  });

  it("knows its labels", () => {
    for (const label of ["standard", "scarce", "plentiful", "custom"]) {
      expect(isPresetLabel(label)).toBe(true);
    }
    expect(isPresetLabel("rich")).toBe(false);
    expect(isPresetLabel(1)).toBe(false);
  });
});
