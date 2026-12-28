// The container the player has open (Stage 3 Task 6): a chest, a ground pile
// or a dismantle crate, as the server last sent it (ContainerView). The
// server sends a view after every change until the player closes the
// container, walks away or may not open it any more. The client names the
// container it asks for first; views of any other, such as one still on its
// way when the window was closed, do not count.

import {
  type ContainerView,
  type EntityConfig,
  type ItemId,
  type Stack,
  isItemId,
} from "@learn-sdn-hub/automata-core";

export class ContainerState {
  private awaited: number | null = null; // the entity asked for or open
  private shown: ContainerView | null = null;
  private stacks: (Stack | null)[] = [];
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly endListeners = new Set<() => void>();

  // the open container, or null
  get view(): ContainerView | null {
    return this.shown;
  }

  stackAt(slot: number): Stack | null {
    return this.stacks[slot] ?? null;
  }

  // before asking the server to open this one
  expect(entityId: number): void {
    this.awaited = entityId;
    if (this.shown !== null && this.shown.entityId !== entityId) {
      this.show(null);
    }
  }

  receive(view: ContainerView): void {
    if (view.entityId !== this.awaited) return;
    if (view.open) {
      this.show(view);
      return;
    }
    const wasShown = this.shown !== null;
    this.awaited = null;
    this.show(null);
    if (wasShown) for (const listener of this.endListeners) listener();
  }

  // the server refused to open this one; another may be open by now
  refused(entityId: number): void {
    if (this.awaited === entityId) this.close();
  }

  // the player closes it; true if there is something to tell the server
  close(): boolean {
    if (this.awaited === null) return false;
    this.awaited = null;
    if (this.shown !== null) this.show(null);
    return true;
  }

  // called after the server closed the open container
  onEnded(listener: () => void): () => void {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private show(view: ContainerView | null): void {
    this.shown = view;
    this.stacks = Array.from({ length: view?.size ?? 0 }, () => null);
    for (const { slot, item, count } of view?.slots ?? []) {
      this.stacks[slot] = { item, count };
    }
    this.version++;
    for (const listener of this.listeners) listener();
  }
}

// the kinds of item everyone sees in a ground pile (core's pileConfig)
export function pileItems({ items }: EntityConfig): ItemId[] {
  return Array.isArray(items) ? items.filter(isItemId) : [];
}
