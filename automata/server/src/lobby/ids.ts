import { randomBytes } from "node:crypto";

// Identifiers the lobby generates, all from the CSPRNG (spec section 19).

// world ids and member ids (#177): 96 bits as 16 base64url characters,
// which the protocol's id check accepts
export function newId(): string {
  return randomBytes(12).toString("base64url");
}

// a seed for a world created without one (#23)
export function randomSeed(): number {
  return randomBytes(4).readUInt32LE(0);
}
