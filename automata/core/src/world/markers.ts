// Map markers (Stage 2 Task 7a): each player keeps up to 100 markers per
// world, visible only to them. A marker is a position on the map and a
// label of 0 to 32 code points; a label that is not empty follows the
// character rules of names (#190).

import {
  I32_MAX,
  I32_MIN,
  isInteger,
  isRecord,
  U32_MAX,
} from "../protocol/fields";
import { isValidName } from "./names";

export const MAX_MARKERS = 100;
export const MAX_MARKER_LABEL_LENGTH = 32;

export interface MapMarker {
  id: number; // u32, given by the server, unique per player and world
  x: number; // 1/256 m, like poses
  z: number;
  label: string;
}

export function isMarkerLabel(value: unknown): value is string {
  return value === "" || isValidName(value);
}

// one of the player's own death crates on their map (#146), as an entity
export interface MapCrate {
  entityId: number;
  x: number; // its middle, 1/256 m
  z: number;
}

export const MAX_SHOWN_CRATES = 32; // the newest

export function isMapMarker(value: unknown): value is MapMarker {
  return (
    isRecord(value) &&
    isInteger(value.id, 0, U32_MAX) &&
    isInteger(value.x, I32_MIN, I32_MAX) &&
    isInteger(value.z, I32_MIN, I32_MAX) &&
    isMarkerLabel(value.label)
  );
}
