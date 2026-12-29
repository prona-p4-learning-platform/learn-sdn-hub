import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "../../i18n/t";
import { MapState } from "../../world/mapState";
import { PingState } from "../../world/pings";
import Minimap from "../Minimap";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe("Minimap (Task 7a)", () => {
  const state = new MapState({ x: 0, z: 0, yaw: 0 });
  const pings = new PingState(() => null);

  it("shows when switched on and is hidden when switched off", () => {
    const { rerender } = render(
      <Minimap state={state} pings={pings} tiles={null} shown />,
    );
    expect(
      screen.getByRole("img", { name: t("world.minimap.label") }),
    ).toBeTruthy();
    rerender(
      <Minimap state={state} pings={pings} tiles={null} shown={false} />,
    );
    expect(screen.queryByRole("img")).toBeNull();
  });

  it.each([
    ["top-right", { top: "12px", right: "12px" }],
    ["bottom-left", { bottom: "12px", left: "12px" }],
    ["bottom-right", { bottom: "12px", right: "12px" }],
    ["top-left", { top: "12px", left: "12px" }],
  ] as const)("sits in the %s corner", (corner, place) => {
    render(
      <Minimap
        state={state}
        pings={pings}
        tiles={null}
        shown
        corner={corner}
      />,
    );
    const style = getComputedStyle(screen.getByRole("img"));
    const sides = ["top", "right", "bottom", "left"] as const;
    expect(
      Object.fromEntries(
        sides
          .filter((side) => !["", "auto"].includes(style[side]))
          .map((side) => [side, style[side]]),
      ),
    ).toEqual(place);
  });

  it("moves below the open world menu in the top-left corner", () => {
    render(
      <Minimap
        state={state}
        pings={pings}
        tiles={null}
        shown
        corner="top-left"
        menuHeight={100}
      />,
    );
    expect(getComputedStyle(screen.getByRole("img")).top).toBe("124px");
  });
});
