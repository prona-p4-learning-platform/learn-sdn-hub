import { AUTOMATA_PROTOCOL_VERSION } from "@learn-sdn-hub/automata-core";
import { act, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "../../../stores/authStore";
import Game from "../../../views/Game";
import { t } from "../../i18n/t";
import { FakeSocket } from "../../net/__tests__/fakeSocket";

// the game view with its real GameConnection; the test plays the server
function renderGame(): void {
  const router = createMemoryRouter(
    [{ path: "/game/:assignment", element: <Game /> }],
    { initialEntries: ["/game/Automata"] },
  );
  render(<RouterProvider router={router} />);
}

function greet(): FakeSocket {
  const socket = FakeSocket.latest();
  act(() => {
    socket.open();
    socket.receive({
      type: "Hello",
      protocolVersion: AUTOMATA_PROTOCOL_VERSION,
    });
  });
  return socket;
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  useAuthStore.setState({ token: "jwt", username: "alice", role: "" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Game view", () => {
  it("connects to the assignment's game socket", () => {
    renderGame();
    expect(FakeSocket.latest().url).toMatch(/\/ws\/game\/Automata$/);
    expect(screen.getByText(t("connection.connecting"))).toBeTruthy();
  });

  it("shows NoWebGpu without navigator.gpu, and the menu still works", async () => {
    expect("gpu" in navigator).toBe(false); // jsdom has no WebGPU
    renderGame();
    greet();
    expect(screen.getByText(t("gpu.title"))).toBeTruthy();
    expect(screen.getByText(t("gpu.menuOnly"))).toBeTruthy();
    expect(
      await screen.findByRole("tab", { name: t("menu.myWorlds") }),
    ).toBeTruthy();
  });

  it("explains server.unavailable and says when it tries again", () => {
    renderGame();
    const socket = FakeSocket.latest();
    act(() => {
      socket.open();
      socket.receive({ type: "Notice", code: "server.unavailable" });
      socket.serverClose(1013);
    });
    expect(screen.getByText(t("reason.server.unavailable"))).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("connection.retryNow") }),
    ).toBeTruthy();
  });

  it("does not reconnect by itself after session.replaced (#181)", () => {
    renderGame();
    const socket = greet();
    act(() => {
      socket.receive({ type: "Notice", code: "session.replaced" });
      socket.serverClose(4409);
    });
    expect(screen.getByText(t("reason.session.replaced"))).toBeTruthy();
    expect(
      screen.getByRole("button", { name: t("connection.reconnect") }),
    ).toBeTruthy();
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("asks for a display name at the first start, suggesting the username (#182)", async () => {
    renderGame();
    const socket = greet();
    act(() => {
      socket.receive({ type: "Notice", code: "displayName.required" });
    });
    const input = await screen.findByLabelText(t("displayName.label"));
    expect((input as HTMLInputElement).value).toBe("alice");
  });
});
