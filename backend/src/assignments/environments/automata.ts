import type { EnvironmentDescription } from "../../Environment";

// Entry point to Automata, the multiplayer factory game (#21, #25). A game
// assignment deploys no instance and has no steps or submission: it carries
// only its type, description and lab sheet (#163, checked by
// game/validateGameAssignment.ts). "Play" in the assignment list opens
// /game/Automata, which connects through the backend to the world server
// (AUTOMATA_SERVER_URL). Every game assignment leads into the same worlds.
export const name = "Automata";
export const environment: EnvironmentDescription = {
  type: "game",
  description: "Automata: build an automated factory together",
  assignmentLabSheet: "../assignments/automata.md",
  assignmentLabSheetLocation: "backend",
  terminals: [],
  editableFiles: [],
  stopCommands: [],
};
