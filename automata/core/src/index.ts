// version of the wire protocol between the frontend and the world server;
// both sides exchange it in Hello and refuse to talk on a mismatch (spec
// section 7)
// 3: Stage 3 (inventory and the in-world requests by subject)
export const AUTOMATA_PROTOCOL_VERSION = 3;

export * from "./catalog";
export * from "./gen";
export * from "./grid";
export * from "./items";
export * from "./math";
export * from "./mesh";
export * from "./physics";
export * from "./protocol";
export * from "./rules";
export * from "./terrain";
export * from "./world";
