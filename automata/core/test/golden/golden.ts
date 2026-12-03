import * as fs from "fs";
import * as path from "path";

// Golden vectors (review B5): generation output pinned per generatorVersion
// in v<N>/<name>.json. Each case is a list of rows (inputs, then outputs).
// A test computes the rows and compares them with the file; with
// AUTOMATA_GOLDEN=write it writes the file instead. CI never writes: a
// missing or different file fails. See README.md for when a change is a
// version bump.

export type GoldenRow = readonly (number | string)[];
export type GoldenCases = Record<string, readonly GoldenRow[]>;

const WRITE = process.env.AUTOMATA_GOLDEN === "write";

export function goldenFile(version: number, name: string): string {
  return path.join(__dirname, `v${version}`, `${name}.json`);
}

// one row per line, so a diff shows which rows changed; spaced as
// Prettier spaces JSON arrays
function format(cases: GoldenCases): string {
  const blocks = Object.entries(cases).map(
    ([key, rows]) =>
      `  ${JSON.stringify(key)}: [\n` +
      rows
        .map((row) => `    [${row.map((v) => JSON.stringify(v)).join(", ")}]`)
        .join(",\n") +
      "\n  ]",
  );
  return `{\n${blocks.join(",\n")}\n}\n`;
}

interface Mismatch {
  key: string;
  index: number;
  expected: GoldenRow | undefined;
  actual: GoldenRow | undefined;
}

function firstMismatch(
  expected: GoldenCases,
  actual: GoldenCases,
): Mismatch | null {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const key of keys) {
    const want = expected[key] ?? [];
    const got = actual[key] ?? [];
    for (let i = 0; i < Math.max(want.length, got.length); i++) {
      if (JSON.stringify(want[i]) !== JSON.stringify(got[i])) {
        return { key, index: i, expected: want[i], actual: got[i] };
      }
    }
  }
  return null;
}

export function expectGolden(
  version: number,
  name: string,
  actual: GoldenCases,
): void {
  const file = goldenFile(version, name);
  if (WRITE) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, format(actual));
    return;
  }
  if (!fs.existsSync(file)) {
    throw new Error(
      `missing golden file ${file}; write it with AUTOMATA_GOLDEN=write`,
    );
  }
  const expected = JSON.parse(fs.readFileSync(file, "utf8")) as GoldenCases;
  expect(firstMismatch(expected, actual)).toBeNull();
}
