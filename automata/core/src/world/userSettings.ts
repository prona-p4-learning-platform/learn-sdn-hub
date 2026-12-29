// The settings a player keeps across devices (#138, Stage 2 Task 7b), stored
// in their profile and sent with GetProfile and SaveSettings: key bindings,
// hold or toggle for sprint and crouch (#211), mouse sensitivity, field of
// view, always day (#102), the minimap (#106) and the corner it sits in.
// View distance and graphics quality depend on the GPU and stay on the
// device (the frontend's settings/settings.ts).
//
// One key per action, a KeyboardEvent.code, so the keyboard layout does not
// matter; the two sides of Shift and Control count as one key. The field of
// view is horizontal, in degrees. The guard fills what is missing with the
// defaults and drops actions it does not know, so a record stays readable
// when later stages add actions. A new action whose default key the player
// has bound already gets a free one instead (#241); two saved actions on one
// key are refused.

import { isInteger, isRecord } from "../protocol/fields";

export const KEY_ACTIONS = [
  "forward",
  "back",
  "left",
  "right",
  "jump",
  "sprint",
  "crouch",
  "fly", // platform admins only (#212)
  "map",
  "inventory", // Stage 3 Task 1
  "interact", // Task 3: pick up, and later open and use (#113)
  "buildMenu", // Task 4: the build menu (#113)
  "rotate", // Task 4: turns the ghost
  "remove", // Task 4: removes the building under the crosshair
  "drop", // Task 6: drops the selected hotbar stack (#140)
  "chat", // Task 9: opens the chat (#113)
  "ping", // Task 9: pings what the crosshair points at (#252)
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number];
export type HoldMode = "hold" | "toggle";

export const MINIMAP_CORNERS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
] as const;

export type MinimapCorner = (typeof MINIMAP_CORNERS)[number];

export interface UserSettings {
  keys: Record<KeyAction, string>;
  sprint: HoldMode;
  crouch: HoldMode;
  mouseSensitivity: number; // 1-100; 50 is 0.0025 rad per pixel
  fieldOfView: number; // horizontal, degrees
  alwaysDay: boolean;
  minimap: boolean;
  minimapCorner: MinimapCorner;
}

export const MOUSE_SENSITIVITY_RANGE = { min: 1, max: 100 } as const;
export const FIELD_OF_VIEW_RANGE = { min: 60, max: 110 } as const;

export const DEFAULT_USER_SETTINGS: Readonly<UserSettings> = Object.freeze({
  keys: Object.freeze({
    forward: "KeyW",
    back: "KeyS",
    left: "KeyA",
    right: "KeyD",
    jump: "Space",
    sprint: "ShiftLeft",
    crouch: "KeyC",
    fly: "KeyF",
    map: "KeyM",
    inventory: "Tab",
    interact: "KeyE",
    buildMenu: "KeyQ",
    rotate: "KeyR",
    remove: "KeyX",
    drop: "KeyG",
    chat: "KeyT",
    ping: "KeyV",
  }),
  sprint: "hold",
  crouch: "hold",
  mouseSensitivity: 50,
  fieldOfView: 90,
  alwaysDay: false,
  minimap: true,
  minimapCorner: "top-right",
});

const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;

// where a new action goes when its default key is taken (#241), in this
// order: the letters no action has by default
const SPARE_KEYS = [..."BNZHJKLUIOPY"].map((letter) => `Key${letter}`);

// the key a code stands for: both sides of Shift and Control are one key
function keyOf(code: string): string {
  return code.replace(/^(Shift|Control)(Left|Right)$/, "$1");
}

export function sameKey(a: string, b: string): boolean {
  return keyOf(a) === keyOf(b);
}

function isHoldMode(value: unknown): value is HoldMode {
  return value === "hold" || value === "toggle";
}

function keyBindings(value: unknown): Record<KeyAction, string> | null {
  if (value === undefined) return { ...DEFAULT_USER_SETTINGS.keys };
  if (!isRecord(value)) return null;
  const defaults = DEFAULT_USER_SETTINGS.keys;
  const keys = { ...defaults };
  const used = new Set<string>();
  const missing: KeyAction[] = [];
  for (const action of KEY_ACTIONS) {
    const code = value[action];
    if (code === undefined) {
      missing.push(action);
      continue;
    }
    if (typeof code !== "string" || !KEY_CODE.test(code)) return null;
    if (used.has(keyOf(code))) return null;
    used.add(keyOf(code));
    keys[action] = code;
  }

  const reserved = new Set(Object.values(defaults).map(keyOf));
  for (const action of missing) {
    let code: string | undefined = defaults[action];
    if (used.has(keyOf(code))) {
      code = SPARE_KEYS.find((key) => !used.has(key) && !reserved.has(key));
    }
    if (code === undefined) return null;
    used.add(keyOf(code));
    keys[action] = code;
  }
  return keys;
}

// a fresh, complete copy of the settings, or null if a field is invalid
export function userSettings(value: unknown): UserSettings | null {
  if (!isRecord(value)) return null;
  const keys = keyBindings(value.keys);
  if (!keys) return null;
  const settings: UserSettings = { ...DEFAULT_USER_SETTINGS, keys };

  const {
    sprint,
    crouch,
    mouseSensitivity,
    fieldOfView,
    alwaysDay,
    minimap,
    minimapCorner,
  } = value;
  if (sprint !== undefined) {
    if (!isHoldMode(sprint)) return null;
    settings.sprint = sprint;
  }
  if (crouch !== undefined) {
    if (!isHoldMode(crouch)) return null;
    settings.crouch = crouch;
  }
  if (mouseSensitivity !== undefined) {
    const { min, max } = MOUSE_SENSITIVITY_RANGE;
    if (!isInteger(mouseSensitivity, min, max)) return null;
    settings.mouseSensitivity = mouseSensitivity;
  }
  if (fieldOfView !== undefined) {
    const { min, max } = FIELD_OF_VIEW_RANGE;
    if (!isInteger(fieldOfView, min, max)) return null;
    settings.fieldOfView = fieldOfView;
  }
  if (alwaysDay !== undefined) {
    if (typeof alwaysDay !== "boolean") return null;
    settings.alwaysDay = alwaysDay;
  }
  if (minimap !== undefined) {
    if (typeof minimap !== "boolean") return null;
    settings.minimap = minimap;
  }
  if (minimapCorner !== undefined) {
    const corner = MINIMAP_CORNERS.find((c) => c === minimapCorner);
    if (!corner) return null;
    settings.minimapCorner = corner;
  }
  return settings;
}
