// The avatar other players are drawn as (#225, Stage 3 Task 10): a figure
// in a work suit and a helmet, 1.8 m tall and 0.6 m wide, crouched 1.2 m
// (#208), the origin at its feet, facing +z. The suit is tinted with the
// player's colour. With something in hand its right arm is stretched
// forward; heldAt says where the hand is. The team's avatar.glb replaces
// it, with avatar_crouched, avatar_holding and avatar_crouched_holding for
// the other poses.

import { DARK, DARK_WOOD, METAL } from "./buildingPlaceholders";
import { Builder, SURFACE, type Vec3 } from "./placeholders";

const SUIT: Vec3 = [1, 1, 1]; // times the player's colour
const SHADED: Vec3 = [0.72, 0.72, 0.72];
const TROUSERS: Vec3 = [0.27, 0.29, 0.36];
const GLOVE: Vec3 = [0.3, 0.24, 0.2];
const VISOR: Vec3 = [0.12, 0.2, 0.28];

export interface Pose {
  crouched: boolean;
  holding: boolean;
}

export type AvatarName =
  "avatar" | "avatar_crouched" | "avatar_holding" | "avatar_crouched_holding";

export const AVATAR_NAMES: readonly AvatarName[] = [
  "avatar",
  "avatar_crouched",
  "avatar_holding",
  "avatar_crouched_holding",
];

export function avatarName({ crouched, holding }: Pose): AvatarName {
  if (crouched) return holding ? "avatar_crouched_holding" : "avatar_crouched";
  return holding ? "avatar_holding" : "avatar";
}

export function poseOf(name: AvatarName): Pose {
  return {
    crouched: name.includes("crouched"),
    holding: name.includes("holding"),
  };
}

// metres: the height of the hips, and from there to the shoulders
const STANDING = { hips: 0.82, torso: 0.6 };
const CROUCHED = { hips: 0.36, torso: 0.46 };

// the hand of the stretched arm: facing +z, right is -x
export function heldAt(crouched: boolean): Vec3 {
  const { hips } = crouched ? CROUCHED : STANDING;
  return [-0.25, hips + 0.32, 0.42];
}

export function avatarPlaceholder(name: AvatarName): Builder {
  const { crouched, holding } = poseOf(name);
  const b = new Builder();
  const tint = SURFACE.tinted;
  const { hips, torso } = crouched ? CROUCHED : STANDING;
  for (const side of [-1, 1]) {
    const x = side * 0.11;
    if (crouched) {
      // knees ahead, feet below
      b.box([x - 0.085, 0.2, -0.12], [x + 0.085, 0.38, 0.26], TROUSERS)
        .box([x - 0.075, 0.08, 0.1], [x + 0.075, 0.26, 0.25], TROUSERS)
        .box([x - 0.085, 0, 0.02], [x + 0.085, 0.1, 0.29], DARK_WOOD);
    } else {
      b.box([x - 0.085, 0.1, -0.1], [x + 0.085, hips, 0.1], TROUSERS).box(
        [x - 0.09, 0, -0.11],
        [x + 0.09, 0.12, 0.17],
        DARK_WOOD,
      );
    }
  }
  const top = hips + torso;
  b.box([-0.2, hips, -0.12], [0.2, hips + 0.08, 0.12], DARK_WOOD) // a belt
    .box([-0.04, hips + 0.01, 0.12], [0.04, hips + 0.07, 0.135], METAL)
    .taper([-0.21, hips + 0.08, -0.13], [0.21, top, 0.13], 0.02, SUIT, tint)
    // a pack on the back
    .box([-0.15, hips + 0.14, -0.27], [0.15, top - 0.06, -0.11], DARK)
    .box([-0.12, hips + 0.2, -0.29], [0.12, hips + 0.32, -0.27], SHADED, tint);
  const arm = (side: number): void => {
    const [x0, x1] = side < 0 ? [-0.3, -0.2] : [0.2, 0.3];
    if (side < 0 && holding) {
      const [, y, z] = heldAt(crouched);
      b.box([x0, y - 0.02, -0.07], [x1, top - 0.03, 0.08], SHADED, tint)
        .box([x0, y - 0.05, 0], [x1, y + 0.05, z - 0.05], SHADED, tint)
        .box([x0, y - 0.06, z - 0.05], [x1, y + 0.06, z + 0.05], GLOVE);
      return;
    }
    b.box([x0, hips + 0.1, -0.07], [x1, top - 0.03, 0.07], SHADED, tint).box(
      [x0, hips - 0.02, -0.06],
      [x1, hips + 0.1, 0.06],
      GLOVE,
    );
  };
  arm(-1);
  arm(1);
  // the head: a helmet with a visor
  const head = top + 0.03;
  b.box([-0.08, top, -0.08], [0.08, head, 0.08], DARK)
    .taper([-0.15, head, -0.15], [0.15, head + 0.35, 0.15], 0.04, SUIT, tint)
    .box([-0.115, head + 0.09, 0.12], [0.115, head + 0.23, 0.16], VISOR)
    .box([-0.16, head, -0.16], [0.16, head + 0.05, 0.16], DARK);
  return b;
}
