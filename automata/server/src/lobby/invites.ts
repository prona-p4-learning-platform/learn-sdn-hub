import { randomBytes } from "node:crypto";

import type { InviteRecord } from "../store/Store";

// Invite codes (#22, #26, spec section 19): 13 characters of Crockford's
// base32, 65 bits from the CSPRNG, shown as XXXX-XXXX-XXXXX. Redemption
// accepts lower case, missing dashes and the look-alikes O, I and L, so a
// code read aloud or typed by hand still works.

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const INVITE_CODE_LENGTH = 13;

export function newInviteCode(): string {
  let bits = BigInt(`0x${randomBytes(9).toString("hex")}`); // 72 bits
  let code = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += ALPHABET[Number(bits & BigInt(31))];
    bits >>= BigInt(5);
  }
  return code;
}

export function formatInviteCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

// the stored form of what a user typed, or null if it cannot be a code
export function normalizeInviteCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/-/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (code.length !== INVITE_CODE_LENGTH) return null;
  for (const char of code) {
    if (!ALPHABET.includes(char)) return null;
  }
  return code;
}

// usable: neither revoked nor expired
export function isActive(invite: InviteRecord, now: Date): boolean {
  return !invite.revoked && invite.expiresAt > now;
}
