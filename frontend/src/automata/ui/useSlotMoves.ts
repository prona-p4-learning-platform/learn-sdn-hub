// Moving stacks between slots, shared by the inventory window (Stage 3 Task
// 1) and the container window (Task 6): drag a stack onto a slot, or click
// it and then the slot; with Shift held, half of it moves. Dragging it out
// of the window, or clicking it and then outside, drops it on the ground
// (#140); a click outside with nothing picked closes the window. A
// double-click asks for the quick move, if the window has one.

import { type DragEvent, type MouseEvent, useRef, useState } from "react";
import type { Stack } from "@learn-sdn-hub/automata-core";

export interface SlotRef {
  side: "inventory" | "container";
  slot: number;
}

export type MoveRequest =
  | { op: "move"; from: number; to: number }
  | { op: "split"; from: number; to: number; count: number }
  | { op: "drop"; slot: number; count?: number };

// the inventory's request for a move within it, or for null onto the ground
export function inventoryRequest(
  from: number,
  to: number | null,
  count?: number,
): MoveRequest {
  if (to === null) {
    return {
      op: "drop",
      slot: from,
      ...(count === undefined ? {} : { count }),
    };
  }
  return count === undefined
    ? { op: "move", from, to }
    : { op: "split", from, to, count };
}

interface SlotMovesOptions {
  stackAt: (ref: SlotRef) => Stack | null;
  // to: null for the ground; count: half the stack, left out for all of it
  onMove: (from: SlotRef, to: SlotRef | null, count?: number) => void;
  onQuick?: (from: SlotRef) => void;
  onClose: () => void;
}

export interface SlotHandlers {
  picked: boolean;
  draggable: boolean;
  onClick: (event: MouseEvent) => void;
  onDoubleClick: () => void;
  onDragStart: (event: DragEvent) => void;
  onDragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
  onDragEnd: () => void;
}

export interface SlotMoves {
  slotProps: (ref: SlotRef) => SlotHandlers;
  // for the area behind the window
  outsideProps: Pick<SlotHandlers, "onClick" | "onDragOver" | "onDrop">;
}

function same(a: SlotRef | null, b: SlotRef | null): boolean {
  return a?.side === b?.side && a?.slot === b?.slot;
}

export function useSlotMoves({
  stackAt,
  onMove,
  onQuick,
  onClose,
}: SlotMovesOptions): SlotMoves {
  const [picked, setPicked] = useState<SlotRef | null>(null);
  const dragFrom = useRef<SlotRef | null>(null);
  // the slot a click just put down again: the second one of a double-click
  const putDown = useRef<SlotRef | null>(null);

  const move = (from: SlotRef, to: SlotRef | null, half: boolean) => {
    const stack = stackAt(from);
    if (stack === null || (to !== null && same(from, to))) return;
    if (half && stack.count > 1) onMove(from, to, Math.ceil(stack.count / 2));
    else onMove(from, to);
  };

  const dropOn = (event: DragEvent, to: SlotRef | null) => {
    event.preventDefault();
    const from = dragFrom.current;
    dragFrom.current = null;
    if (from !== null) move(from, to, event.shiftKey);
  };
  const onDragOver = (event: DragEvent) => event.preventDefault();

  return {
    slotProps: (ref) => ({
      picked: picked !== null && same(picked, ref),
      draggable: stackAt(ref) !== null,
      onClick: (event) => {
        putDown.current = null;
        if (picked === null) {
          if (stackAt(ref) !== null) setPicked(ref);
          return;
        }
        if (same(picked, ref)) putDown.current = ref;
        else move(picked, ref, event.shiftKey);
        setPicked(null);
      },
      onDoubleClick: () => {
        if (!same(putDown.current, ref)) return;
        putDown.current = null;
        if (stackAt(ref) !== null) onQuick?.(ref);
      },
      onDragStart: (event) => {
        dragFrom.current = ref;
        setPicked(null);
        // Firefox starts a drag only with some data set
        event.dataTransfer?.setData("text/plain", String(ref.slot));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      },
      onDragOver,
      onDrop: (event) => dropOn(event, ref),
      onDragEnd: () => (dragFrom.current = null),
    }),
    outsideProps: {
      onClick: (event) => {
        if (picked === null) {
          onClose();
          return;
        }
        move(picked, null, event.shiftKey);
        setPicked(null);
      },
      onDragOver,
      onDrop: (event) => dropOn(event, null),
    },
  };
}
