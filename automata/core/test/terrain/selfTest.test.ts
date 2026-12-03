import { terrainSelfTest } from "../../src/terrain/selfTest";

// the values the client's terrain worker checks in development builds

it("passes the generation self-test", () => {
  expect(terrainSelfTest()).toEqual([]);
});
