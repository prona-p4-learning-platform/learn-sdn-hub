import {
  MAX_MARKERS,
  MAX_MARKER_LABEL_LENGTH,
  isMapMarker,
  isMarkerLabel,
} from "../../src/world/markers";

describe("map markers", () => {
  it("allows 100 markers per player with labels of up to 32 code points", () => {
    expect(MAX_MARKERS).toBe(100);
    expect(MAX_MARKER_LABEL_LENGTH).toBe(32);
  });

  it.each(["", "Base", "Höhle 2", "x".repeat(32), "王小明's ore"])(
    "accepts the label %p",
    (label) => {
      expect(isMarkerLabel(label)).toBe(true);
    },
  );

  it.each([
    ["33 characters", "x".repeat(33)],
    ["a leading space", " Base"],
    ["a line break", "a\nb"],
    ["a lone surrogate", "\ud800"],
    ["a number", 3],
  ])("refuses a label with %s", (_name, label) => {
    expect(isMarkerLabel(label)).toBe(false);
  });

  it("checks a marker's fields", () => {
    expect(isMapMarker({ id: 1, x: -256, z: 512, label: "" })).toBe(true);
    expect(isMapMarker({ id: -1, x: 0, z: 0, label: "" })).toBe(false);
    expect(isMapMarker({ id: 1, x: 0.5, z: 0, label: "" })).toBe(false);
    expect(isMapMarker({ id: 1, x: 0, z: 2 ** 31, label: "" })).toBe(false);
    expect(isMapMarker({ id: 1, x: 0, z: 0 })).toBe(false);
  });
});
