import type { EnvironmentDescription } from "../Environment";

// A game assignment (type "game") is the entry point to the Automata game plus
// a lab sheet (#25, #163). It never deploys an instance, so it carries nothing
// that describes one: no steps, terminals, editable files, stop commands,
// provider, submission or exam fields, and no lab sheet on an instance. Both
// assignment paths call this, the file loader (Configuration.ts) and the
// MongoDB documents (MongoDBPersister.ts); other types pass untouched.

const allowedFields: ReadonlySet<string> = new Set([
  "type",
  "description",
  "assignmentLabSheet",
  "assignmentLabSheetLocation",
  "sheetId", // lab sheet stored in MongoDB
  // required by EnvironmentDescription; must stay empty
  "terminals",
  "editableFiles",
  "stopCommands",
  // the admin UI's assignment update writes it for every assignment; without
  // steps it has no effect
  "maxBonusPoints",
]);

const emptyLists = ["terminals", "editableFiles", "stopCommands"] as const;

// throws an Error naming the source (file name or MongoDB document) and the
// offending field
export function validateGameAssignment(
  source: string,
  env: EnvironmentDescription,
): void {
  if (env.type !== "game") return;

  const reject = (problem: string): never => {
    throw new Error(
      `${source}: a game assignment carries only its type, description and lab sheet (#163); ${problem}`,
    );
  };

  for (const [field, value] of Object.entries(env)) {
    if (value !== undefined && !allowedFields.has(field)) {
      reject(`'${field}' is not allowed`);
    }
  }
  for (const field of emptyLists) {
    const list: unknown = env[field];
    if (list !== undefined && (!Array.isArray(list) || list.length > 0)) {
      reject(`'${field}' must be empty`);
    }
  }
  if (typeof env.description !== "string" || env.description.length === 0) {
    reject("'description' is missing");
  }
  if (
    typeof env.assignmentLabSheet !== "string" ||
    env.assignmentLabSheet.length === 0
  ) {
    reject("'assignmentLabSheet' is missing");
  }
  if (env.assignmentLabSheetLocation === "instance") {
    reject(
      "'assignmentLabSheetLocation' cannot be \"instance\", there is no instance",
    );
  }
}
