import type { AuthenticationProvider } from "../authentication/AuthenticationProvider";
import environments from "../Configuration";
import type { EnvironmentDescription } from "../Environment";

// The assignments a user sees: the loaded assignments, filtered by each auth
// provider in turn, each one getting the previous one's result. This is the
// list of GET /api/user/assignments; the game proxy checks against the same
// list (spec section 6, review A4).
export async function getVisibleAssignments(
  username: string,
  authProviders: AuthenticationProvider[],
): Promise<Map<string, EnvironmentDescription>> {
  let assignments = new Map(environments);

  for (const authProvider of authProviders) {
    assignments = await authProvider.filterAssignmentList(
      username,
      assignments,
    );
  }
  return assignments;
}

// May this user open this game assignment: it exists, is a game and is in
// the user's assignment list.
export async function canOpenGame(
  username: string,
  assignment: string,
  authProviders: AuthenticationProvider[],
): Promise<boolean> {
  if (environments.get(assignment)?.type !== "game") return false;

  const visible = await getVisibleAssignments(username, authProviders);
  return visible.has(assignment);
}
