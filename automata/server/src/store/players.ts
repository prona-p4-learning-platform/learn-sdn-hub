import type { MapMarker } from "@learn-sdn-hub/automata-core";

// A player's state in a world (#169, #204): where they stood when they
// left, so they come back there on their next visit, what they explored
// and their map markers (Stage 2 Task 7a), and from Stage 3 on their team,
// inventory, hotbar selection, suit and health (spec section 8.4). The
// world's worker writes it (#175). Fields added later are missing in older
// records; items are stored by catalogue id and checked when read.
export interface PlayerRecord {
  worldId: string;
  userId: string; // platform user id (#179); never leaves the server
  x: number; // the feet, 1/256 m
  y: number;
  z: number;
  yaw: number; // u16: a full turn is 65 536
  // encodeExplored's bytes; missing in records from before Task 7a
  explored?: Uint8Array;
  markers?: MapMarker[]; // missing in records from before Task 7a
  teamId?: number; // the team when last written; the teams decide (#29)
  inventory?: StoredSlot[]; // the slots 0-39 that hold something
  suit?: StoredStack | null; // the suit slot (#145)
  hotbar?: number; // the selected hotbar slot, 0-7
  health?: number; // 0-100 (#147); 0: left while dead
  updatedAt: Date;
}

export interface StoredStack {
  item: string; // a catalogue id (ITEM_IDS)
  count: number;
}

export interface StoredSlot extends StoredStack {
  slot: number;
}
