// Character rules for display names and world names (#108, #190). The
// protocol guards only check the length (isName); the world server applies
// these rules and answers name.invalid, so the client's dialogs can check
// the same function before sending.
//
// 1 to 32 code points: letters of any script, combining marks, digits,
// spaces and - _ . ' ; no space at either end and no two in a row. Names
// need not be unique.

import { isName } from "../protocol/fields";

const NAME_CHARACTERS = /^[\p{L}\p{M}\p{N} _.'-]+$/u;

export function isValidName(value: unknown): value is string {
  return (
    isName(value) &&
    NAME_CHARACTERS.test(value) &&
    !value.startsWith(" ") &&
    !value.endsWith(" ") &&
    !value.includes("  ")
  );
}
