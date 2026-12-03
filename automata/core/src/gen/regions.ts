// Generation regions (spec section 9): deposits and world objects are
// generated per 64 m square, each from its own seed, so any region can be
// generated alone and in any order. Spacing across region borders uses
// hash-priority thinning (a Matern hard-core process): a candidate is kept
// unless a candidate of higher priority lies too close, among its own
// region's and the eight neighbours' candidates. Every region computes the
// same answer for a pair, so the result does not depend on the order.

import { floorDiv } from "../math/fixed";

export function regionKey(rx: number, rz: number): number {
  return (rx + 32_768) * 65_536 + (rz + 32_768);
}

export function regionOfMetres(metres: number, size: number): number {
  return floorDiv(metres, size);
}

export interface Candidate {
  x: number;
  z: number;
  priority: number; // u32 from the candidate's hash
  planned: boolean; // planned candidates beat every random one
  reach: number; // keeps others this far away
}

// does a outrank b? planned first, then priority, then position
export function outranks(a: Candidate, b: Candidate): boolean {
  if (a.planned !== b.planned) return a.planned;
  if (a.priority !== b.priority) return a.priority > b.priority;
  return a.x !== b.x ? a.x < b.x : a.z < b.z;
}

// kept unless an outranking candidate lies closer than either's reach
export function survives(
  candidate: Candidate,
  others: readonly Candidate[],
): boolean {
  for (const other of others) {
    if (other === candidate || !outranks(other, candidate)) continue;
    const reach = Math.max(other.reach, candidate.reach);
    const dx = other.x - candidate.x;
    const dz = other.z - candidate.z;
    if (dx * dx + dz * dz < reach * reach) return false;
  }
  return true;
}
