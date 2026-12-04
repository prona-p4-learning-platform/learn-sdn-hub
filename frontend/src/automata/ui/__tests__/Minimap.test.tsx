import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import { MapState } from "../../world/mapState";
import Minimap from "../Minimap";
import { loadMinimapShown, saveMinimapShown } from "../minimapSetting";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => window.localStorage.clear());

describe("Minimap (Task 7a)", () => {
  const state = new MapState({ x: 0, z: 0, yaw: 0 });

  it("shows when switched on and is hidden when switched off", () => {
    const { rerender } = render(<Minimap state={state} tiles={null} shown />);
    expect(
      screen.getByRole("img", { name: t("world.minimap.label") }),
    ).toBeTruthy();
    rerender(<Minimap state={state} tiles={null} shown={false} />);
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("keeps the switch per device, on by default", () => {
    expect(loadMinimapShown()).toBe(true);
    saveMinimapShown(false);
    expect(loadMinimapShown()).toBe(false);
    saveMinimapShown(true);
    expect(loadMinimapShown()).toBe(true);
  });
});
