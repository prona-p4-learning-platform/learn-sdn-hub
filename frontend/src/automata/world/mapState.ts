// What the map and the minimap show (Stage 2 Task 7a): the player's explored
// area, their markers and death crates (Stage 3 Task 8, #146), and where
// they stand. The server sends the explored
// area (ExploredTiles) and the markers (MapMarkers) after Welcome; between
// those, the client reveals around its predicted pose with core's rule, so
// the map grows without waiting. The world view's frame loop writes the
// pose; the map components read it when they draw.

import {
  CELL_METRES,
  ExploredArea,
  type ExploredTiles,
  type MapCrate,
  type MapMarker,
  type MapMarkers,
} from "@learn-sdn-hub/automata-core";

const UNITS = 256; // per metre
// the client reveals again once the player moved this far
const REVEAL_STEP_METRES = CELL_METRES / 4;

export interface MapPose {
  x: number; // metres
  z: number;
  yaw: number; // radians, 0 = north, clockwise
}

export class MapState {
  readonly explored = new ExploredArea();
  markers: readonly MapMarker[] = [];
  crates: readonly MapCrate[] = []; // the player's own, not empty yet
  readonly pose: MapPose;
  // grows with every change of the explored area, for cached fog
  exploredVersion = 0;

  private readonly listeners = new Set<() => void>();
  private revealedAt: { x: number; z: number } | null = null;

  constructor(pose: MapPose) {
    this.pose = { ...pose };
    this.revealAround(pose.x, pose.z);
  }

  // ExploredTiles and MapMarkers from the world server
  receive(message: ExploredTiles | MapMarkers): void {
    if (message.type === "MapMarkers") {
      this.markers = message.markers;
      this.crates = message.crates ?? [];
      this.emit();
      return;
    }
    for (const tile of message.tiles) this.explored.addTile(tile);
    this.exploredVersion++;
  }

  // the predicted pose, each frame
  moveTo(x: number, z: number, yaw: number): void {
    this.pose.x = x;
    this.pose.z = z;
    this.pose.yaw = yaw;
    const at = this.revealedAt;
    if (
      at === null ||
      Math.abs(x - at.x) >= REVEAL_STEP_METRES ||
      Math.abs(z - at.z) >= REVEAL_STEP_METRES
    ) {
      this.revealAround(x, z);
    }
  }

  // for React: called when the markers or crates change
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private revealAround(x: number, z: number): void {
    this.revealedAt = { x, z };
    if (this.explored.reveal(Math.floor(x * UNITS), Math.floor(z * UNITS))) {
      this.exploredVersion++;
    }
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
