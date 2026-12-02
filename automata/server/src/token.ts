import { createHash, timingSafeEqual } from "node:crypto";

// compares a presented AUTOMATA_INTERNAL_TOKEN with the configured one in
// constant time (hashing first makes the lengths equal)
export function tokenMatches(given: string, expected: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(given), digest(expected));
}
