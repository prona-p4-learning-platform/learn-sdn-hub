import { AUTOMATA_PROTOCOL_VERSION } from "../src";

describe("automata-core", () => {
  it("exports the protocol version", () => {
    expect(AUTOMATA_PROTOCOL_VERSION).toBe(2);
  });
});
