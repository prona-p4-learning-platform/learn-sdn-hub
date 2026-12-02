import { isInviteCode } from "@learn-sdn-hub/automata-core";

import {
  INVITE_CODE_LENGTH,
  formatInviteCode,
  isActive,
  newInviteCode,
  normalizeInviteCode,
} from "../../../src/lobby/invites";

// #22, #26, spec section 19: unguessable codes (≥ 64 bits from the CSPRNG)

describe("invite codes", () => {
  it("are 13 characters of Crockford base32 (65 bits)", () => {
    expect(INVITE_CODE_LENGTH * 5).toBeGreaterThanOrEqual(64);
    for (let i = 0; i < 200; i++) {
      expect(newInviteCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{13}$/);
    }
  });

  it("use every character, so no bits are wasted", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) for (const c of newInviteCode()) seen.add(c);
    expect(seen.size).toBe(32);
  });

  it("are shown with dashes, within the protocol's code limit", () => {
    const shown = formatInviteCode("K7QF2M9XHT4PA");
    expect(shown).toBe("K7QF-2M9X-HT4PA");
    expect(isInviteCode(shown)).toBe(true);
  });

  it("are read back from what a user types", () => {
    for (const typed of [
      "K7QF-2M9X-HT4PA",
      "k7qf2m9xht4pa",
      "K7QF-2M9X-HT4PA".replace("0", "O"),
    ]) {
      expect(normalizeInviteCode(typed)).toBe("K7QF2M9XHT4PA");
    }
    expect(normalizeInviteCode("O1IL-0000-00000")).toBe("0111000000000");
  });

  it("refuse what cannot be a code", () => {
    for (const typed of [
      "",
      "K7QF-2M9X-HT4P",
      "K7QF-2M9X-HT4PAA",
      "K7QF-2M9X-HT4PU",
    ]) {
      expect(normalizeInviteCode(typed)).toBeNull();
    }
  });

  it("are active until revoked or expired", () => {
    const now = new Date("2026-12-03T09:00:00Z");
    const invite = {
      code: "K7QF2M9XHT4PA",
      createdBy: "alice",
      createdAt: now,
      expiresAt: new Date(now.getTime() + 1),
      revoked: false,
    };
    expect(isActive(invite, now)).toBe(true);
    expect(isActive({ ...invite, revoked: true }, now)).toBe(false);
    expect(isActive({ ...invite, expiresAt: now }, now)).toBe(false);
  });
});
