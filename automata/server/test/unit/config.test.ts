import { ConfigError, loadConfig } from "../../src/config";

// spec section 17: the world server's environment variables
describe("loadConfig", () => {
  const token = { AUTOMATA_INTERNAL_TOKEN: "s3cret-token" };

  it.each([
    ["missing", {}],
    ["empty", { AUTOMATA_INTERNAL_TOKEN: "" }],
    ["blank", { AUTOMATA_INTERNAL_TOKEN: "   " }],
  ])("fails fast with the internal token %s", (_case, env) => {
    expect(() => loadConfig(env, 8)).toThrow(ConfigError);
    expect(() => loadConfig(env, 8)).toThrow(/AUTOMATA_INTERNAL_TOKEN/);
  });

  it("applies the defaults", () => {
    expect(loadConfig(token, 8)).toEqual({
      internalToken: "s3cret-token",
      port: 3002,
      mongodbUrl: undefined,
      workers: 7,
      idleUnloadMinutes: 10,
      maxLoadedWorlds: 50,
      devCommands: false,
      limits: {
        maxWorldsPerUser: 3,
        maxWorldRadius: 16_384,
        maxPlayersPerWorld: 64,
        maxBuildingsPerWorld: 20_000,
        deleteGraceDays: 7,
      },
    });
  });

  it("uses at least one worker on a single CPU", () => {
    expect(loadConfig(token, 1).workers).toBe(1);
  });

  it("reads every variable", () => {
    expect(
      loadConfig(
        {
          ...token,
          AUTOMATA_PORT: "4002",
          MONGODB_URL: "mongodb://localhost:27017/learn-sdn-hub",
          AUTOMATA_WORKERS: "3",
          AUTOMATA_IDLE_UNLOAD_MINUTES: "1",
          AUTOMATA_MAX_LOADED_WORLDS: "5",
          AUTOMATA_MAX_WORLDS_PER_USER: "10",
          AUTOMATA_MAX_WORLD_RADIUS: "8192",
          AUTOMATA_MAX_PLAYERS_PER_WORLD: "16",
          AUTOMATA_MAX_BUILDINGS_PER_WORLD: "5000",
          AUTOMATA_DELETE_GRACE_DAYS: "0",
          AUTOMATA_DEV_COMMANDS: "1",
        },
        8,
      ),
    ).toEqual({
      internalToken: "s3cret-token",
      port: 4002,
      mongodbUrl: "mongodb://localhost:27017/learn-sdn-hub",
      workers: 3,
      idleUnloadMinutes: 1,
      maxLoadedWorlds: 5,
      devCommands: true,
      limits: {
        maxWorldsPerUser: 10,
        maxWorldRadius: 8192,
        maxPlayersPerWorld: 16,
        maxBuildingsPerWorld: 5000,
        deleteGraceDays: 0,
      },
    });
  });

  it("treats empty variables as unset", () => {
    const config = loadConfig(
      { ...token, AUTOMATA_PORT: "", MONGODB_URL: "", AUTOMATA_WORKERS: " " },
      4,
    );
    expect(config.port).toBe(3002);
    expect(config.mongodbUrl).toBeUndefined();
    expect(config.workers).toBe(3);
  });

  it.each([
    ["AUTOMATA_PORT", "abc"],
    ["AUTOMATA_PORT", "0"],
    ["AUTOMATA_PORT", "65536"],
    ["AUTOMATA_WORKERS", "0"],
    ["AUTOMATA_WORKERS", "1.5"],
    ["AUTOMATA_IDLE_UNLOAD_MINUTES", "-1"],
    ["AUTOMATA_IDLE_UNLOAD_MINUTES", "0"],
    ["AUTOMATA_MAX_LOADED_WORLDS", "0"],
    ["AUTOMATA_MAX_LOADED_WORLDS", "1e3"],
    ["AUTOMATA_MAX_WORLDS_PER_USER", "0"],
    ["AUTOMATA_MAX_WORLD_RADIUS", "4095"],
    ["AUTOMATA_MAX_WORLD_RADIUS", "16385"],
    ["AUTOMATA_MAX_PLAYERS_PER_WORLD", "0"],
    ["AUTOMATA_MAX_PLAYERS_PER_WORLD", "65536"],
    ["AUTOMATA_MAX_BUILDINGS_PER_WORLD", "0"],
    ["AUTOMATA_DELETE_GRACE_DAYS", "-1"],
    ["AUTOMATA_DELETE_GRACE_DAYS", "366"],
    ["AUTOMATA_DEV_COMMANDS", "yes"],
    ["AUTOMATA_DEV_COMMANDS", "2"],
  ])("rejects %s=%s", (name, value) => {
    expect(() => loadConfig({ ...token, [name]: value }, 8)).toThrow(
      new RegExp(name),
    );
  });

  it("turns the development commands on with 1 or true only (#227)", () => {
    for (const [value, on] of [
      ["1", true],
      ["true", true],
      ["0", false],
      ["false", false],
      ["", false],
    ] as const) {
      expect(
        loadConfig({ ...token, AUTOMATA_DEV_COMMANDS: value }, 8).devCommands,
      ).toBe(on);
    }
  });

  it("never puts the token into an error message", () => {
    let message = "";
    try {
      loadConfig({ ...token, AUTOMATA_PORT: "x" }, 8);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/AUTOMATA_PORT/);
    expect(message).not.toContain("s3cret");
  });
});
