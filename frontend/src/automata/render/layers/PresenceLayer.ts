// The other players as avatars (#225, avatar.ts), each in a colour of their
// own, crouched ones lower (#208), with the item they have in hand (#256).
// Drawn like the entities (ModelBatch.ts), so day, night and lanterns light
// them; the instances are new every frame.

import { type ItemId, MOVE_FLAGS } from "@learn-sdn-hub/automata-core";

import type { RemotePlayer } from "../../world/presence";
import {
  type AvatarName,
  avatarName,
  avatarPlaceholder,
  heldAt,
} from "../avatar";
import type { Camera } from "../camera";
import { type ModelInstances, heldModel } from "../entityModels";
import type { FrameUniforms } from "../frameUniforms";
import { assetModel } from "../models";
import type { Vec3 } from "../placeholders";
import type { RenderLayer } from "../Renderer";
import type { Underground } from "../underground";
import { ModelBatch } from "./ModelBatch";

// a stable colour per player
export function colourOf(playerId: number): Vec3 {
  const hue = (playerId * 0.618_034) % 1;
  const k = (n: number) => (n + hue * 6) % 6;
  const f = (n: number) =>
    0.75 - 0.5 * Math.max(Math.min(k(n), 4 - k(n), 1), 0);
  return [f(5), f(3), f(1)];
}

function avatarModel(name: AvatarName): Float32Array {
  return assetModel(name) ?? avatarPlaceholder(name).build();
}

// an avatar per player and what is in their hands, as entityInstances
export function playerInstances(
  players: readonly RemotePlayer[],
  anchorX: number,
  anchorZ: number,
  underground: Underground = () => 0,
): Map<string, ModelInstances> {
  const out = new Map<string, ModelInstances>();
  const add = (
    key: string,
    model: () => Float32Array,
    [x, y, z]: Vec3,
    yaw: number,
    colour: Vec3,
    dark: number,
  ) => {
    let group = out.get(key);
    if (group === undefined) {
      group = { model, data: [] };
      out.set(key, group);
    }
    const place = [x - anchorX, y, z - anchorZ, yaw];
    group.data.push(...place, ...colour, 1, dark, 0, 0, 0);
  };
  for (const { playerId, x, y, z, yaw, flags, held } of players) {
    const crouched = (flags & MOVE_FLAGS.crouched) !== 0;
    const name = avatarName({ crouched, holding: held !== null });
    const dark = underground(x, y, z);
    // heading 0 is north, -z, and the model faces +z
    const turn = yaw + Math.PI;
    add(
      name,
      () => avatarModel(name),
      [x, y, z],
      turn,
      colourOf(playerId),
      dark,
    );
    if (held === null) continue;
    const item: ItemId = held;
    const [hx, hy, hz] = heldAt(crouched);
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const hand: Vec3 = [x + hx * c - hz * s, y + hy, z + hx * s + hz * c];
    add(`held:${item}`, () => heldModel(item), hand, turn, [1, 1, 1], dark);
  }
  return out;
}

export class PresenceLayer implements RenderLayer {
  private readonly batch: ModelBatch;

  constructor(
    device: GPUDevice,
    format: GPUTextureFormat,
    camera: Camera,
    frame: FrameUniforms,
    private readonly underground: Underground,
  ) {
    this.batch = new ModelBatch(device, format, camera, frame, "players");
  }

  // the players to draw this frame, in world metres
  update(players: readonly RemotePlayer[]): void {
    this.batch.follow();
    const { anchorX, anchorZ } = this.batch;
    this.batch.upload(
      playerInstances(players, anchorX, anchorZ, this.underground),
    );
  }

  draw(pass: GPURenderPassEncoder): void {
    this.batch.draw(pass);
  }

  destroy(): void {
    this.batch.destroy();
  }
}
