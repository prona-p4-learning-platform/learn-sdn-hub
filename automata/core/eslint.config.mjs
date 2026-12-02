// @ts-check

import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";
import globals from "globals";

// server and client must compute the same results: no floating-point
// transcendental functions, randomness or wall-clock time in anything the
// server checks (spec section 9)
const nondeterministic = [
  ...["sin", "cos", "tan", "pow", "exp", "log", "random"].map((property) => ({
    object: "Math",
    property,
    message:
      "Not deterministic across platforms: use integer or fixed-point math (spec section 9).",
  })),
  {
    object: "Date",
    property: "now",
    message: "Pass the time in as a tick or parameter.",
  },
];

export default tseslint.config(
  {
    // core runs in Node and in the browser: no environment globals
    languageOptions: {
      globals: {
        ...globals.es2020,
      },
    },
  },
  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  eslintConfigPrettier,
  {
    // enable type checking for TypeScript files
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: dirname(fileURLToPath(import.meta.url)),
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          varsIgnorePattern: "^_",
          argsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  {
    files: [
      "src/terrain/**/*.ts",
      "src/gen/**/*.ts",
      "src/grid/**/*.ts",
      "src/sim/**/*.ts",
    ],
    rules: {
      "no-restricted-properties": ["error", ...nondeterministic],
    },
  },
  {
    // disable type checking for plain JS files (tool configs, run by Node)
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "off",
    },
  },
  {
    // disable warnings for require() calls in CJS files
    files: ["**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    ignores: ["node_modules/"],
  },
);
