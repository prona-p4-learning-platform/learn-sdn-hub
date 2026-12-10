import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_USER_SETTINGS,
  type UserSettings,
} from "@learn-sdn-hub/automata-core";

import { t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import {
  DEFAULT_DEVICE_SETTINGS,
  type DeviceSettings,
} from "../../settings/settings";
import SettingsDialog from "../SettingsDialog";

// the settings menu (Task 7b, #138, #211)

function defaults(): UserSettings {
  return { ...DEFAULT_USER_SETTINGS, keys: { ...DEFAULT_USER_SETTINGS.keys } };
}

function renderDialog({
  settings = defaults(),
  device = DEFAULT_DEVICE_SETTINGS,
  isPlatformAdmin = false,
  answer = "ok",
}: {
  settings?: UserSettings;
  device?: DeviceSettings;
  isPlatformAdmin?: boolean;
  answer?: AnswerCode;
} = {}) {
  const onSave = vi.fn((_settings: UserSettings, _device: DeviceSettings) =>
    Promise.resolve(answer),
  );
  const onClose = vi.fn();
  render(
    <SettingsDialog
      open
      settings={settings}
      device={device}
      isPlatformAdmin={isPlatformAdmin}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  return { onSave, onClose };
}

function save(): void {
  fireEvent.click(screen.getByRole("button", { name: t("common.save") }));
}

function rebind(action: string): void {
  fireEvent.click(
    screen.getByRole("button", {
      name: t("settings.rebind", {
        action: t(`settings.action.${action}` as never),
      }),
    }),
  );
}

function press(code: string): void {
  fireEvent.keyDown(window, { code });
}

describe("SettingsDialog", () => {
  it("captures a new key for an action and sends it on Save", async () => {
    const { onSave, onClose } = renderDialog();
    rebind("forward");
    expect(screen.getByText(t("settings.pressKey"))).toBeTruthy();
    press("KeyI");
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].keys.forward).toBe("KeyI");
  });

  it("refuses a key another action already uses", () => {
    const { onSave } = renderDialog();
    rebind("jump");
    press("KeyW");
    expect(
      screen.getByText(
        t("settings.keyInUse", {
          key: "W",
          action: t("settings.action.forward"),
        }),
      ),
    ).toBeTruthy();
    save();
    expect(onSave.mock.calls[0][0].keys.jump).toBe("Space");
  });

  it("cancels capturing with Esc", () => {
    const { onSave } = renderDialog();
    rebind("crouch");
    press("Escape");
    expect(screen.queryByText(t("settings.pressKey"))).toBeNull();
    save();
    expect(onSave.mock.calls[0][0].keys.crouch).toBe("KeyC");
  });

  it("offers flying only to platform admins", () => {
    renderDialog();
    expect(screen.queryByText(t("settings.action.fly"))).toBeNull();
  });

  it("keeps sensitivity and field of view within their ranges", () => {
    const { onSave } = renderDialog();
    const fov = screen.getByRole<HTMLInputElement>("slider", {
      name: t("settings.fieldOfView"),
    });
    fireEvent.change(fov, { target: { value: "200" } });
    const sensitivity = screen.getByRole<HTMLInputElement>("slider", {
      name: t("settings.mouseSensitivity"),
    });
    fireEvent.change(sensitivity, { target: { value: "-5" } });
    save();
    const sent = onSave.mock.calls[0][0];
    expect(sent.fieldOfView).toBe(110);
    expect(sent.mouseSensitivity).toBe(1);
  });

  it("sends the switches and the device settings", () => {
    const { onSave } = renderDialog();
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("settings.toggle.sprint") }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("settings.alwaysDay") }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("settings.minimap") }),
    );
    fireEvent.change(screen.getByLabelText(t("settings.viewDistance")), {
      target: { value: "768" },
    });
    fireEvent.change(screen.getByLabelText(t("settings.quality")), {
      target: { value: "low" },
    });
    save();
    const [settings, device] = onSave.mock.calls[0];
    expect(settings).toMatchObject({
      sprint: "toggle",
      crouch: "hold",
      alwaysDay: true,
      minimap: false,
    });
    expect(device).toEqual({ viewDistance: 768, quality: "low" });
  });

  it("sends the minimap corner, which needs the minimap on", () => {
    const { onSave } = renderDialog();
    const corner = screen.getByLabelText(t("settings.minimapCorner"));
    fireEvent.change(corner, { target: { value: "bottom-left" } });
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("settings.minimap") }),
    );
    expect((corner as HTMLSelectElement).disabled).toBe(true);
    save();
    expect(onSave.mock.calls[0][0]).toMatchObject({
      minimap: false,
      minimapCorner: "bottom-left",
    });
  });

  it("resets to the defaults", () => {
    const changed = {
      ...defaults(),
      fieldOfView: 100,
      alwaysDay: true,
      minimapCorner: "bottom-left" as const,
    };
    const { onSave } = renderDialog({ settings: changed });
    fireEvent.click(screen.getByRole("button", { name: t("settings.reset") }));
    save();
    expect(onSave.mock.calls[0][0]).toEqual(DEFAULT_USER_SETTINGS);
    expect(onSave.mock.calls[0][1]).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("stays open and shows the server's answer when saving fails", async () => {
    const { onClose } = renderDialog({ answer: "server.unavailable" });
    save();
    expect(
      await screen.findByText(t("reason.server.unavailable")),
    ).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
