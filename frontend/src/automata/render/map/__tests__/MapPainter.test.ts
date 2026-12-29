import { afterEach, describe, expect, it, vi } from "vitest";

import { t } from "../../../i18n/t";
import { mapContent } from "../../../ui/useMapPainting";
import { MapState } from "../../../world/mapState";
import { PingState } from "../../../world/pings";
import { MapPainter } from "../MapCanvas";

// what the map and the minimap draw; the canvas only notes the texts

function canvas() {
  const texts: [string, number, number][] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_target, name) =>
        name === "fillText"
          ? (text: string, x: number, y: number) => texts.push([text, x, y])
          : () => {},
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  return { ctx, texts };
}

const view = {
  width: 200,
  height: 100,
  centreX: 0,
  centreZ: 0,
  metresPerPixel: 2,
};

afterEach(() => vi.restoreAllMocks());

describe("the map's pings (Stage 3 Task 9, #252)", () => {
  it("show with the sender's name while they last", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const state = new MapState({ x: 0, z: 0, yaw: 0 });
    const pings = new PingState((id) => (id === 2 ? "Bob" : null));
    const now = performance.now();
    pings.receive({ type: "Ping", playerId: 2, x: 256 * 40, y: 0, z: 0 }, now);
    pings.receive({ type: "Ping", playerId: 1, x: 0, y: 0, z: 256 * -20 }, now);
    const { ctx, texts } = canvas();
    new MapPainter().draw(ctx, view, mapContent(state, null, pings));
    expect(texts.map(([text]) => text)).toEqual(["Bob", t("ping.you")]);
    expect(texts[0][1]).toBe(120); // 40 m east of the centre
    expect(texts[1][2]).toBeLessThan(40); // above the point 20 m north

    vi.spyOn(performance, "now").mockReturnValue(now + 10_000);
    texts.length = 0;
    new MapPainter().draw(ctx, view, mapContent(state, null, pings));
    expect(texts).toEqual([]);
  });
});
