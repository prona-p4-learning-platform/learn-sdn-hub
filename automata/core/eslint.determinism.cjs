// The determinism lint of core (spec section 9): server and client must
// compute the same results, so the code the server checks uses no
// floating-point transcendental functions, no square roots, no randomness
// and no wall-clock time. Imported by eslint.config.mjs and by
// test/lint.test.ts.

const restrictedMath = [
  "sin",
  "cos",
  "tan",
  "pow",
  "exp",
  "log",
  "random",
  "sqrt",
  "hypot",
  "atan2",
  "cbrt",
];

const message =
  "Not deterministic across platforms: use integer or fixed-point math (spec section 9).";

function restrictedProperties(allowed = []) {
  return [
    ...restrictedMath
      .filter((property) => !allowed.includes(property))
      .map((property) => ({ object: "Math", property, message })),
    {
      object: "Date",
      property: "now",
      message: "Pass the time in as a tick or parameter.",
    },
  ];
}

// ** gives floating-point results for most operands; use shifts or products
const restrictedSyntax = [
  { selector: "BinaryExpression[operator='**']", message },
  { selector: "AssignmentExpression[operator='**=']", message },
];

const files = [
  "src/math/**/*.ts",
  "src/terrain/**/*.ts",
  "src/gen/**/*.ts",
  "src/grid/**/*.ts",
  "src/sim/**/*.ts",
  "src/physics/**/*.ts",
  "src/items/**/*.ts",
  "src/rules/**/*.ts",
];

module.exports = [
  {
    files,
    rules: {
      "no-restricted-properties": ["error", ...restrictedProperties()],
      "no-restricted-syntax": ["error", ...restrictedSyntax],
    },
  },
  {
    // isqrt takes Math.sqrt's result as a first guess only and corrects it
    // to the exact integer floor, so this file may call it
    files: ["src/math/fixed.ts"],
    rules: {
      "no-restricted-properties": ["error", ...restrictedProperties(["sqrt"])],
    },
  },
];
