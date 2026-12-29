import {
  DEFAULT_USER_SETTINGS,
  FIELD_OF_VIEW_RANGE,
  KEY_ACTIONS,
  MINIMAP_CORNERS,
  MOUSE_SENSITIVITY_RANGE,
  sameKey,
  userSettings,
} from "../../src/world/userSettings";

describe("user settings (#138, #211)", () => {
  it("has a default key for every action, each a different key", () => {
    const keys = KEY_ACTIONS.map(
      (action) => DEFAULT_USER_SETTINGS.keys[action],
    );
    expect(keys).toEqual([
      "KeyW",
      "KeyS",
      "KeyA",
      "KeyD",
      "Space",
      "ShiftLeft",
      "KeyC",
      "KeyF",
      "KeyM",
      "Tab",
      "KeyE",
      "KeyQ",
      "KeyR",
      "KeyX",
      "KeyG",
      "KeyT",
      "KeyV",
    ]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("reads settings saved before the inventory key existed (Stage 3 Task 1)", () => {
    const keys = { ...DEFAULT_USER_SETTINGS.keys } as Record<string, string>;
    delete keys.inventory;
    expect(userSettings({ keys })?.keys.inventory).toBe("Tab");
  });

  it("drops with G, unless the player has G for something else (Task 6, #140, #241)", () => {
    const keys = { ...DEFAULT_USER_SETTINGS.keys } as Record<string, string>;
    delete keys.drop;
    expect(userSettings({ keys })?.keys.drop).toBe("KeyG");
    const settings = userSettings({ keys: { ...keys, map: "KeyG" } });
    expect(settings?.keys.map).toBe("KeyG");
    expect(settings?.keys.drop).toBe("KeyB");
  });

  it("chats with T and pings with V, unless they are taken (Task 9, #113, #252)", () => {
    const keys = { ...DEFAULT_USER_SETTINGS.keys } as Record<string, string>;
    delete keys.chat;
    delete keys.ping;
    expect(userSettings({ keys })?.keys).toMatchObject({
      chat: "KeyT",
      ping: "KeyV",
    });
    // someone whose dropping moved to B, and the map to V
    const saved = { ...keys, drop: "KeyB", map: "KeyV" };
    expect(userSettings({ keys: saved })?.keys).toMatchObject({
      map: "KeyV",
      chat: "KeyT",
      ping: "KeyN",
    });
  });

  it("keeps saved keys and gives a new action a free one if its default is taken (#241)", () => {
    const keys = { ...DEFAULT_USER_SETTINGS.keys } as Record<string, string>;
    delete keys.inventory;
    delete keys.buildMenu;
    const saved = { ...keys, map: "Tab", fly: "KeyQ" };

    const settings = userSettings({ keys: saved, fieldOfView: 100 });

    expect(settings?.fieldOfView).toBe(100);
    expect(settings?.keys).toMatchObject(saved);
    const used = Object.values(settings?.keys ?? {});
    expect(new Set(used).size).toBe(KEY_ACTIONS.length);
    // neither may take the default of an action that comes later
    const defaults = Object.values(DEFAULT_USER_SETTINGS.keys);
    expect(defaults).not.toContain(settings?.keys.inventory);
    expect(defaults).not.toContain(settings?.keys.buildMenu);
    // the same record reads the same way every time, and reads back
    expect(userSettings({ keys: saved, fieldOfView: 100 })).toEqual(settings);
    expect(userSettings(settings)).toEqual(settings);
  });

  it("finds a free key for every action, whatever one saved key takes (#241)", () => {
    for (const action of KEY_ACTIONS) {
      for (const other of KEY_ACTIONS) {
        const key = DEFAULT_USER_SETTINGS.keys[other];
        const settings = userSettings({ keys: { [action]: key } });
        expect(settings?.keys[action]).toBe(key);
        expect(new Set(Object.values(settings?.keys ?? {})).size).toBe(
          KEY_ACTIONS.length,
        );
      }
    }
  });

  it("counts both sides of Shift as taken when it looks for a free key", () => {
    const settings = userSettings({ keys: { jump: "ShiftRight" } });
    expect(settings?.keys.jump).toBe("ShiftRight");
    expect(sameKey(settings?.keys.sprint ?? "", "ShiftLeft")).toBe(false);
  });

  it("reads settings saved before the build keys existed (Task 4)", () => {
    const keys = { ...DEFAULT_USER_SETTINGS.keys } as Record<string, string>;
    delete keys.buildMenu;
    delete keys.rotate;
    delete keys.remove;
    expect(userSettings({ keys })?.keys).toMatchObject({
      buildMenu: "KeyQ",
      rotate: "KeyR",
      remove: "KeyX",
    });
  });

  it("holds sprint and crouch by default, with the minimap on", () => {
    expect(DEFAULT_USER_SETTINGS).toMatchObject({
      sprint: "hold",
      crouch: "hold",
      mouseSensitivity: 50,
      fieldOfView: 90,
      alwaysDay: false,
      minimap: true,
      minimapCorner: "top-right",
    });
  });

  it("puts the minimap in any of the four corners", () => {
    expect(MINIMAP_CORNERS).toEqual([
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right",
    ]);
    for (const corner of MINIMAP_CORNERS) {
      expect(userSettings({ minimapCorner: corner })?.minimapCorner).toBe(
        corner,
      );
    }
  });

  it("accepts the defaults and gives a fresh copy", () => {
    const settings = userSettings(DEFAULT_USER_SETTINGS);
    expect(settings).toEqual(DEFAULT_USER_SETTINGS);
    expect(settings).not.toBe(DEFAULT_USER_SETTINGS);
    expect(settings?.keys).not.toBe(DEFAULT_USER_SETTINGS.keys);
  });

  it("fills missing fields and actions with their defaults", () => {
    expect(userSettings({})).toEqual(DEFAULT_USER_SETTINGS);
    expect(
      userSettings({ fieldOfView: 100, keys: { forward: "KeyI" } }),
    ).toEqual({
      ...DEFAULT_USER_SETTINGS,
      fieldOfView: 100,
      keys: { ...DEFAULT_USER_SETTINGS.keys, forward: "KeyI" },
    });
  });

  it("drops actions it does not know", () => {
    const settings = userSettings({ keys: { dance: "KeyP" } });
    expect(settings?.keys).toEqual(DEFAULT_USER_SETTINGS.keys);
  });

  it("refuses two saved actions on the same key", () => {
    expect(
      userSettings({ keys: { forward: "KeyS", back: "KeyS" } }),
    ).toBeNull();
    // the two sides of Shift count as one key
    expect(
      userSettings({ keys: { jump: "ShiftRight", sprint: "ShiftLeft" } }),
    ).toBeNull();
  });

  it.each([
    ["sensitivity", MOUSE_SENSITIVITY_RANGE, "mouseSensitivity"],
    ["field of view", FIELD_OF_VIEW_RANGE, "fieldOfView"],
  ] as const)("keeps the %s within its range", (_name, range, field) => {
    expect(userSettings({ [field]: range.min })).not.toBeNull();
    expect(userSettings({ [field]: range.max })).not.toBeNull();
    expect(userSettings({ [field]: range.min - 1 })).toBeNull();
    expect(userSettings({ [field]: range.max + 1 })).toBeNull();
    expect(userSettings({ [field]: range.min + 0.5 })).toBeNull();
  });

  it("has the ranges of the stage plan", () => {
    expect(MOUSE_SENSITIVITY_RANGE).toEqual({ min: 1, max: 100 });
    expect(FIELD_OF_VIEW_RANGE).toEqual({ min: 60, max: 110 });
  });

  it.each([
    ["not an object", "x"],
    ["an array", []],
    ["keys not an object", { keys: [] }],
    ["an empty key", { keys: { jump: "" } }],
    ["a key with a space", { keys: { jump: "Key W" } }],
    ["a key of 33 characters", { keys: { jump: "K".repeat(33) } }],
    ["a key that is not text", { keys: { jump: 32 } }],
    ["an unknown hold mode", { sprint: "press" }],
    ["always day not a boolean", { alwaysDay: "yes" }],
    ["minimap not a boolean", { minimap: 1 }],
    ["an unknown minimap corner", { minimapCorner: "centre" }],
  ])("refuses %s", (_name, value) => {
    expect(userSettings(value)).toBeNull();
  });

  it("drops fields it does not know", () => {
    expect(userSettings({ volume: 3 })).toEqual(DEFAULT_USER_SETTINGS);
  });

  it("treats both sides of Shift and Control as one key", () => {
    expect(sameKey("ShiftLeft", "ShiftRight")).toBe(true);
    expect(sameKey("ControlRight", "ControlLeft")).toBe(true);
    expect(sameKey("KeyW", "KeyW")).toBe(true);
    expect(sameKey("AltLeft", "AltRight")).toBe(false);
    expect(sameKey("KeyW", "KeyS")).toBe(false);
  });
});
