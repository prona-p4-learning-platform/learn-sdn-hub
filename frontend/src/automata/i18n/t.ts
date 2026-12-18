// Looks texts up in the string table (#173). English is the only table so
// far; a second language becomes a second table of type Record<StringKey,
// string> and a choice here.

import {
  type BuildingId,
  type ItemId,
  type OptionSetting,
  type PresetLabel,
  SETTING_OPTIONS,
  isReasonCode,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import { type StringKey, en } from "./en";

export type { StringKey } from "./en";

const table: Readonly<Record<StringKey, string>> = en;

export type TextParams = Readonly<Record<string, string | number>>;

// fills {name} placeholders; a placeholder without a value stays visible,
// so a missing parameter shows up instead of an empty gap
export function t(key: StringKey, params?: TextParams): string {
  const text = table[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in params ? String(params[name]) : placeholder,
  );
}

// the text for a server reason code or one of the client's own codes
export function codeText(code: AnswerCode): string {
  return isReasonCode(code) ? t(`reason.${code}`) : t(code);
}

export function itemName(item: ItemId): string {
  return t(`item.${item}`);
}

// a building's name; the kind's id for one the table does not have yet
// (Stage 4 adds the rest of the catalogue)
export function buildingName(kind: BuildingId): string {
  const key = `building.${kind}`;
  return key in table ? t(key as StringKey) : kind;
}

export function presetText(label: PresetLabel): string {
  return t(`preset.${label}`);
}

export function optionText(setting: OptionSetting, index: number): string {
  return t(`option.${setting}.${SETTING_OPTIONS[setting][index]}` as StringKey);
}

// dates in the browser's locale, as the rest of the platform shows them
export function dateText(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
