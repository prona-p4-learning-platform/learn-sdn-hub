// Reason codes: the server and the backend proxy never send display text,
// only these codes; the frontend's string table gives each one its text
// (#166, #173). Stage 1 Task 6 adds the codes of the lobby rules.
export const REASON_CODES = [
  "ok",

  // connection
  "protocol.version", // Hello with a different protocol version
  "protocol.malformed", // a frame or message the receiver cannot accept
  "server.unavailable", // no world server configured or reachable (proxy)
  "access.denied", // the game assignment is not in the user's list (proxy, review A4)

  // requests
  "permission.denied",
  "rate.limited",
  "world.notFound",
  "world.full",
  "invite.invalid",
  "invite.expired",
] as const;

export type ReasonCode = (typeof REASON_CODES)[number];

const knownCodes: ReadonlySet<string> = new Set(REASON_CODES);

export function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === "string" && knownCodes.has(value);
}
