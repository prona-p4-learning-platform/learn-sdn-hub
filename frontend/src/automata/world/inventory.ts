// The client's view of the player's inventory (Stage 3 Task 1): the slots
// the server last sent (InventoryView) and the hotbar slot in hand. The
// server owns the inventory; the client asks with Inventory requests and
// shows the next view. The hotbar selection is the client's: it changes at
// once and is sent along (Inventory select), and only the first view of a
// stay sets it, from the stored record, so a view the server sent before it
// saw a selection never turns it back.

import {
  HOTBAR_SLOTS,
  type Inventory,
  type InventoryView,
  SUIT_SLOT,
  type Stack,
} from "@learn-sdn-hub/automata-core";

export class InventoryState {
  // slots 0-39 and the suit slot at SUIT_SLOT
  private slots: (Stack | null)[] = Array.from(
    { length: SUIT_SLOT + 1 },
    () => null,
  );
  private selectedSlot = 0;
  private received = false;
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  get selected(): number {
    return this.selectedSlot;
  }

  stackAt(slot: number): Stack | null {
    return this.slots[slot] ?? null;
  }

  hotbar(): (Stack | null)[] {
    return this.slots.slice(0, HOTBAR_SLOTS);
  }

  // a copy as core's rules count it (the build mode's cost and room)
  toInventory(): Inventory {
    return {
      slots: this.slots
        .slice(0, SUIT_SLOT)
        .map((stack) => (stack ? { ...stack } : null)),
      suit: this.slots[SUIT_SLOT] ? { ...this.slots[SUIT_SLOT] } : null,
    };
  }

  receive(view: InventoryView): void {
    const slots: (Stack | null)[] = Array.from(
      { length: SUIT_SLOT + 1 },
      () => null,
    );
    for (const { slot, item, count } of view.slots)
      slots[slot] = { item, count };
    this.slots = slots;
    if (!this.received) this.selectedSlot = view.selected;
    this.received = true;
    this.emit();
  }

  // true if the selection changed, so the caller tells the server
  select(slot: number): boolean {
    if (slot === this.selectedSlot || slot < 0 || slot >= HOTBAR_SLOTS) {
      return false;
    }
    this.selectedSlot = slot;
    this.emit();
    return true;
  }

  // the wheel: steps through the hotbar and wraps around; the new slot
  step(delta: number): number {
    const slot =
      (((this.selectedSlot + delta) % HOTBAR_SLOTS) + HOTBAR_SLOTS) %
      HOTBAR_SLOTS;
    this.select(slot);
    return slot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }
}
