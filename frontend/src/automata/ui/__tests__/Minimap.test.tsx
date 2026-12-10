import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import { MapState } from "../../world/mapState";
import Minimap from "../Minimap";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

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
});
