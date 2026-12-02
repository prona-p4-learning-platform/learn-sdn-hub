import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";

import type { AuthenticationProvider } from "../../src/authentication/AuthenticationProvider";
import environments from "../../src/Configuration";
import type { EnvironmentDescription } from "../../src/Environment";
import type { Persister } from "../../src/database/Persister";
import { canOpenGame, getVisibleAssignments } from "../../src/game/gameAccess";
import userRoutes from "../../src/routes/user";

// who may open a game assignment (spec section 6, review A4): the assignment
// list of GET /api/user/assignments, filtered by the auth-provider chain

type AssignmentMap = Map<string, EnvironmentDescription>;
type Filter = (username: string, assignments: AssignmentMap) => AssignmentMap;

// an auth provider that only filters the assignment list
function provider(filter: Filter): AuthenticationProvider {
  return {
    authenticateUser: () => Promise.reject(new Error("not used")),
    changePassword: () => Promise.reject(new Error("not used")),
    filterAssignmentList: (username, assignments) =>
      Promise.resolve(filter(username, assignments)),
  };
}

const without =
  (name: string): Filter =>
    (_username, assignments) =>
      new Map([...assignments].filter(([key]) => key !== name));

// two providers, the second depending on the user and on the first's result
const chain = [
  provider(without("Network-Basics")),
  provider((username, assignments) =>
    username === "bob"
      ? without("Automata")(username, assignments)
      : assignments,
  ),
];

function tokenFor(username: string): string {
  return jwt.sign(
    { username, groupNumber: 1, sessionId: "s1" },
    process.env.JWT_TOKENSECRET ?? "some-secret",
  );
}

describe("getVisibleAssignments", () => {
  it.each(["alice", "bob"])(
    "gives the same list as GET /api/user/assignments for %s",
    async (username) => {
      const app = express();
      app.use("/", userRoutes(chain, {} as Persister));

      const response = await request(app)
        .get("/assignments")
        .set("authorization", tokenFor(username));
      const visible = await getVisibleAssignments(username, chain);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(
        [...visible].map(([name, environment]) => ({
          name,
          type: environment.type,
        })),
      );
    },
  );

  it("hands each provider the previous provider's result", async () => {
    const visible = await getVisibleAssignments("bob", chain);

    expect(visible.has("Network-Basics")).toBe(false);
    expect(visible.has("Automata")).toBe(false);
    expect(visible.size).toBe(environments.size - 2);
  });

  it("leaves the loaded assignments alone when a provider deletes in place", async () => {
    const size = environments.size;
    const deleting = provider((_username, assignments) => {
      assignments.delete("Automata");
      return assignments;
    });

    const visible = await getVisibleAssignments("alice", [deleting]);

    expect(visible.has("Automata")).toBe(false);
    expect(environments.size).toBe(size);
    expect(environments.has("Automata")).toBe(true);
  });
});

describe("canOpenGame", () => {
  it("allows a visible game assignment", async () => {
    await expect(canOpenGame("alice", "Automata", chain)).resolves.toBe(true);
  });

  it("refuses a game assignment the providers filter out", async () => {
    await expect(canOpenGame("bob", "Automata", chain)).resolves.toBe(false);
  });

  it("refuses an assignment that is not a game", async () => {
    const all = [provider((_username, assignments) => assignments)];

    expect(environments.get("Network-Basics")?.type).not.toBe("game");
    await expect(canOpenGame("alice", "Network-Basics", all)).resolves.toBe(
      false,
    );
  });

  it("refuses an unknown assignment without asking the providers", async () => {
    const filterAssignmentList = jest.fn();
    const spy: AuthenticationProvider = {
      ...provider((_username, assignments) => assignments),
      filterAssignmentList,
    };

    await expect(canOpenGame("alice", "No-Such-Game", [spy])).resolves.toBe(
      false,
    );
    expect(filterAssignmentList).not.toHaveBeenCalled();
  });
});
