import {
  PRESET_LABELS,
  REASON_CODES,
  SETTING_OPTIONS,
} from "@learn-sdn-hub/automata-core";
import { describe, expect, it } from "vitest";

import { en } from "../en";
import { codeText, optionText, presetText, t } from "../t";

// every text the UI shows comes from the string table (#135, #173); a code
// the server can send must never reach the player without a text
describe("string table", () => {
  it("has an English text for every reason code in core", () => {
    const missing = REASON_CODES.filter(
      (code) => !(en as Record<string, string>)[`reason.${code}`]?.trim(),
    );
    expect(missing).toEqual([]);
  });

  it("has an English text for every preset label, custom included", () => {
    const missing = PRESET_LABELS.filter(
      (label) => !(en as Record<string, string>)[`preset.${label}`]?.trim(),
    );
    expect(missing).toEqual([]);
  });

  it("has an English text for every option of every world setting", () => {
    const missing = Object.entries(SETTING_OPTIONS).flatMap(
      ([setting, options]) =>
        options
          .map((option) => `option.${setting}.${option}`)
          .filter((key) => !(en as Record<string, string>)[key]?.trim()),
    );
    expect(missing).toEqual([]);
  });

  it("has no empty text", () => {
    const empty = Object.entries(en)
      .filter(([, text]) => text.trim() === "")
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it("fills placeholders and leaves unknown ones visible", () => {
    expect(t("menu.players", { count: 3, max: 32 })).toBe("3 / 32 players");
    expect(t("menu.players", { count: 3 })).toBe("3 / {max} players");
  });

  it("gives texts for codes, presets and options", () => {
    expect(codeText("invite.expired")).toBe(en["reason.invite.expired"]);
    expect(codeText("client.timeout")).toBe(en["client.timeout"]);
    expect(presetText("custom")).toBe(en["preset.custom"]);
    expect(optionText("worldSize", 2)).toBe(en["option.worldSize.large"]);
  });
});
