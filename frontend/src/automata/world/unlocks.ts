// The client's view of the team's unlocks (Stage 3 Task 3): the tier and
// the items the team obtained, as the server last sent them (Unlocks). The
// crafting list decides with core's rules (rules/unlocks.ts) what is
// unlocked and what still locks a recipe.

import {
  OPEN_TIER,
  type TeamUnlocks,
  type Unlocks,
} from "@learn-sdn-hub/automata-core";

export class UnlockState {
  private value: TeamUnlocks = { tier: OPEN_TIER, obtained: new Set() };
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  get unlocks(): TeamUnlocks {
    return this.value;
  }

  receive(message: Unlocks): void {
    this.value = { tier: message.tier, obtained: new Set(message.obtained) };
    this.version++;
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
