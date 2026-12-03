// version of the wire protocol between the frontend and the world server;
// both sides exchange it in Hello and refuse to talk on a mismatch (spec
// section 7)
export const AUTOMATA_PROTOCOL_VERSION = 1;

export * from "./gen";
export * from "./math";
export * from "./mesh";
export * from "./protocol";
export * from "./terrain";
export * from "./world";
