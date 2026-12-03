import * as path from "path";
import { ESLint, type Linter } from "eslint";

// the determinism lint (spec section 9): where the server checks results,
// core uses no floating-point transcendental functions, square roots,
// randomness, wall-clock time or **; Math.sqrt is allowed only in
// src/math/fixed.ts, whose isqrt corrects it. eslint.config.mjs includes
// these rules; ESLint cannot load that ES module inside jest, so the test
// lints with the shared rules directly.

const root = path.join(__dirname, "..");
const determinism = jest.requireActual<Linter.Config[]>(
  "../eslint.determinism.cjs",
);
const eslint = new ESLint({
  cwd: root,
  overrideConfigFile: true,
  overrideConfig: determinism,
});

async function ruleIds(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(root, file),
  });
  const fatal = result.messages.find((message) => message.fatal);
  if (fatal) throw new Error(`${file}: ${fatal.message}`);
  // a file no rule applies to gets a warning without a rule id
  return result.messages.flatMap((message) =>
    message.ruleId === null ? [] : [message.ruleId],
  );
}

const restricted = [
  "Math.sin(1)",
  "Math.cos(1)",
  "Math.tan(1)",
  "Math.pow(2, 3)",
  "Math.exp(1)",
  "Math.log(2)",
  "Math.random()",
  "Math.sqrt(2)",
  "Math.hypot(3, 4)",
  "Math.atan2(1, 2)",
  "Math.cbrt(8)",
  "Date.now()",
];

describe("determinism lint", () => {
  it.each(["math", "terrain", "gen", "grid", "sim", "physics"])(
    "forbids non-deterministic math in src/%s",
    async (folder) => {
      const file = `src/${folder}/example.ts`;
      for (const call of restricted) {
        expect(await ruleIds(file, `export const a = ${call};\n`)).toEqual([
          "no-restricted-properties",
        ]);
      }
      expect(await ruleIds(file, "export const a = 2 ** 3;\n")).toEqual([
        "no-restricted-syntax",
      ]);
      expect(
        await ruleIds(file, "let a = 2;\na **= 3;\nexport { a };\n"),
      ).toEqual(["no-restricted-syntax"]);
      expect(
        await ruleIds(
          file,
          "export const a = Math.imul(3, Math.floor(2.5));\n",
        ),
      ).toEqual([]);
    },
  );

  it("allows Math.sqrt in src/math/fixed.ts only", async () => {
    expect(
      await ruleIds("src/math/fixed.ts", "export const a = Math.sqrt(2);\n"),
    ).toEqual([]);
    expect(
      await ruleIds("src/math/fixed.ts", "export const a = Math.pow(2, 2);\n"),
    ).toEqual(["no-restricted-properties"]);
  });

  it("leaves the protocol and the world settings alone", async () => {
    expect(
      await ruleIds(
        "src/protocol/example.ts",
        "export const a = Date.now();\n",
      ),
    ).toEqual([]);
  });
});
