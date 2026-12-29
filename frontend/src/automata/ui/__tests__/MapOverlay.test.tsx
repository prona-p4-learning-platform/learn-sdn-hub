import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import { MapState } from "../../world/mapState";
import { PingState } from "../../world/pings";
import MapOverlay from "../MapOverlay";

// the map overlay (Task 7a); jsdom draws nothing, so these check the
// markers and the requests

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function renderMap(
  state = new MapState({ x: 100, z: -50, yaw: 0 }),
  onAddMarker = vi.fn((): Promise<AnswerCode> => Promise.resolve("ok")),
  onRemoveMarker = vi.fn((): Promise<AnswerCode> => Promise.resolve("ok")),
  onPing = vi.fn((): Promise<AnswerCode> => Promise.resolve("ok")),
) {
  const onClose = vi.fn();
  render(
    <MapOverlay
      state={state}
      tiles={null}
      onClose={onClose}
      onAddMarker={onAddMarker}
      onRemoveMarker={onRemoveMarker}
      pings={new PingState(() => null)}
      onPing={onPing}
    />,
  );
  return { state, onAddMarker, onRemoveMarker, onPing, onClose };
}

// a click on the map's canvas, which has no size in jsdom: its centre
function clickMap(): void {
  const canvas = screen.getByTestId("map-canvas");
  fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, pointerId: 1 });
  fireEvent.pointerUp(canvas, { clientX: 0, clientY: 0, pointerId: 1 });
}

describe("MapOverlay (Task 7a)", () => {
  it("lists the player's markers, also when they change", () => {
    const { state } = renderMap();
    expect(
      screen.getByText(t("world.map.markers", { count: 0, max: 100 })),
    ).toBeTruthy();

    act(() =>
      state.receive({
        type: "MapMarkers",
        markers: [
          { id: 1, x: 256 * 10, z: 256 * -20, label: "Base" },
          { id: 2, x: 0, z: 0, label: "" },
        ],
      }),
    );
    expect(screen.getByText("Base")).toBeTruthy();
    expect(screen.getByText(t("world.map.unnamedMarker"))).toBeTruthy();
    expect(screen.getByText("10, -20")).toBeTruthy();
  });

  it("lists the player's death crates until they are empty (#146)", () => {
    const { state } = renderMap();
    const name = t("building.deathCrate");
    expect(screen.queryByText(name)).toBeNull();
    act(() =>
      state.receive({
        type: "MapMarkers",
        markers: [],
        crates: [{ entityId: 4, x: 256 * 30, z: 256 * -8 }],
      }),
    );
    expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText("30, -8")).toBeTruthy();
    // only taking the items removes it
    expect(
      screen.queryByRole("button", { name: t("world.map.removeMarker") }),
    ).toBeNull();
    act(() => state.receive({ type: "MapMarkers", markers: [] }));
    expect(screen.queryByText(name)).toBeNull();
  });

  it("adds a marker where the map is clicked", async () => {
    const { onAddMarker } = renderMap();
    clickMap();
    fireEvent.change(screen.getByLabelText(t("world.map.markerLabel")), {
      target: { value: "Ore" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: t("world.map.addMarker") }),
    );

    // the view is centred on the player
    expect(onAddMarker).toHaveBeenCalledWith(100, -50, "Ore");
    await waitFor(() =>
      expect(screen.queryByLabelText(t("world.map.markerLabel"))).toBeNull(),
    );
  });

  it("pings the spot clicked instead, whatever the label (#252)", async () => {
    const { onPing, onAddMarker } = renderMap();
    clickMap();
    fireEvent.change(screen.getByLabelText(t("world.map.markerLabel")), {
      target: { value: " no name" },
    });
    fireEvent.click(screen.getByRole("button", { name: t("world.map.ping") }));
    expect(onPing).toHaveBeenCalledWith(100, -50);
    await waitFor(() =>
      expect(screen.queryByLabelText(t("world.map.markerLabel"))).toBeNull(),
    );
    expect(onAddMarker).not.toHaveBeenCalled();
  });

  it("shows why a ping was refused", async () => {
    renderMap(
      undefined,
      undefined,
      undefined,
      vi.fn((): Promise<AnswerCode> => Promise.resolve("chat.muted")),
    );
    clickMap();
    fireEvent.click(screen.getByRole("button", { name: t("world.map.ping") }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      codeText("chat.muted"),
    );
  });

  it("refuses a label against the name rules and shows the server's refusal", async () => {
    const { onAddMarker } = renderMap(
      undefined,
      vi.fn((): Promise<AnswerCode> => Promise.resolve("marker.limit")),
    );
    clickMap();
    const field = screen.getByLabelText(t("world.map.markerLabel"));
    const add = screen.getByRole("button", { name: t("world.map.addMarker") });
    fireEvent.change(field, { target: { value: " leading space" } });
    expect((add as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(add);
    expect(onAddMarker).toHaveBeenCalledWith(100, -50, "");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      codeText("marker.limit"),
    );
  });

  it("does not add a marker after a drag", () => {
    renderMap();
    const canvas = screen.getByTestId("map-canvas");
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 40, clientY: 0, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 40, clientY: 0, pointerId: 1 });
    expect(screen.queryByLabelText(t("world.map.markerLabel"))).toBeNull();
  });

  it("removes a marker and closes", () => {
    const state = new MapState({ x: 0, z: 0, yaw: 0 });
    state.receive({
      type: "MapMarkers",
      markers: [{ id: 7, x: 0, z: 0, label: "Base" }],
    });
    const { onRemoveMarker, onClose } = renderMap(state);
    fireEvent.click(
      screen.getByRole("button", { name: t("world.map.removeMarker") }),
    );
    expect(onRemoveMarker).toHaveBeenCalledWith(7);
    fireEvent.click(screen.getByRole("button", { name: t("world.map.close") }));
    expect(onClose).toHaveBeenCalled();
  });
});
