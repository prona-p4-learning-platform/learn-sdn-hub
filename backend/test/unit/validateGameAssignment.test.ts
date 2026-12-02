import type { EnvironmentDescription, Shell } from "../../src/Environment";
import { validateGameAssignment } from "../../src/game/validateGameAssignment";
import { environmentsFromDocuments } from "../../src/database/MongoDBPersister";

const game: EnvironmentDescription = {
  type: "game",
  description: "a game",
  assignmentLabSheet: "../assignments/game.md",
  assignmentLabSheetLocation: "backend",
  terminals: [],
  editableFiles: [],
  stopCommands: [],
};

const shell: Shell = {
  type: "Shell",
  name: "bash",
  executable: "bash",
  cwd: "/home/p4",
  params: [],
  provideTty: true,
};

describe("validateGameAssignment", () => {
  it("accepts a game assignment with only type, description and lab sheet", () => {
    expect(() => validateGameAssignment("game.ts", game)).not.toThrow();
  });

  it("accepts a lab sheet stored in the database", () => {
    expect(() =>
      validateGameAssignment("game.ts", {
        ...game,
        assignmentLabSheetLocation: "database",
        sheetId: "65f0c0ffee0000000000abcd",
      }),
    ).not.toThrow();
  });

  it("tolerates maxBonusPoints, which the admin UI writes on every update", () => {
    expect(() =>
      validateGameAssignment("game.ts", { ...game, maxBonusPoints: 0 }),
    ).not.toThrow();
  });

  it("accepts a document without the empty terminal and file lists", () => {
    const {
      terminals: _t,
      editableFiles: _e,
      stopCommands: _s,
      ...bare
    } = game;

    expect(() =>
      validateGameAssignment("game", bare as EnvironmentDescription),
    ).not.toThrow();
  });

  it.each<[string, Partial<EnvironmentDescription>]>([
    ["steps", { steps: [] }],
    ["terminals", { terminals: [[shell]] }],
    ["editableFiles", { editableFiles: [{ absFilePath: "/x", alias: "x" }] }],
    ["stopCommands", { stopCommands: [shell] }],
    ["isExam", { isExam: true }],
    ["durationMinutes", { durationMinutes: 30 }],
    ["providerImage", { providerImage: "prona/p4-container" }],
    ["providerProxmoxTemplateTag", { providerProxmoxTemplateTag: "tag" }],
    ["topologyUrl", { topologyUrl: "https://example.org/lab.clab.yml" }],
    ["submissionPrepareCommand", { submissionPrepareCommand: "true" }],
    ["useCollaboration", { useCollaboration: true }],
    ["assignmentLabSheetLocation", { assignmentLabSheetLocation: "instance" }],
  ])("rejects %s, naming the source", (field, change) => {
    expect(() =>
      validateGameAssignment("broken-game.ts", { ...game, ...change }),
    ).toThrow(new RegExp(`broken-game\\.ts.*${field}`));
  });

  it.each(["description", "assignmentLabSheet"] as const)(
    "requires %s",
    (field) => {
      const env: Partial<EnvironmentDescription> = { ...game };
      delete env[field];

      expect(() =>
        validateGameAssignment("broken-game.ts", env as EnvironmentDescription),
      ).toThrow(new RegExp(`broken-game\\.ts.*${field}`));
    },
  );

  it("leaves other assignment types untouched", () => {
    const lab: EnvironmentDescription = {
      ...game,
      type: "normal",
      terminals: [[shell]],
      steps: [],
      providerImage: "prona/p4-container",
      assignmentLabSheetLocation: "instance",
      isExam: true,
    };

    expect(() => validateGameAssignment("lab.ts", lab)).not.toThrow();
  });
});

describe("MongoDB assignment documents", () => {
  const lab = { ...game, type: "normal" as const, terminals: [[shell]] };
  const documents = [
    { _id: "1", name: "Lab", ...lab },
    { _id: "2", name: "Game", ...game },
    { _id: "3", name: "Broken Game", ...game, steps: [] },
  ];

  it("skips an invalid game document with an error and keeps the others", () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});

    try {
      const environments = environmentsFromDocuments(documents);

      expect([...environments.keys()]).toEqual(["Lab", "Game"]);
      expect(environments.get("Game")).toBe(documents[1]);
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('"Broken Game"'),
      );
    } finally {
      errors.mockRestore();
    }
  });
});
