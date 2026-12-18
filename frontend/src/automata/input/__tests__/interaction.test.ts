import { describe, expect, it, vi } from "vitest";
import {
  type Deposit,
  type Entity,
  EntitySet,
  type GatherOp,
  ObjectKind,
  ONE,
} from "@learn-sdn-hub/automata-core";

import { forward } from "../../render/math";
import type { PlacedObject, RegionData } from "../../workers/messages";
import { type AimTarget, Interaction, aimAt } from "../interaction";

// aiming and interacting (Stage 3 Task 3, #113): the crosshair picks the
// nearest object, deposit or entity within reach (core's shapes), E picks
// up stones and branches, and the held button starts and stops gathering

function object(kind: number, id: string, x: number, z: number): PlacedObject {
  return {
    id,
    kind,
    x,
    z,
    groundQ: 0,
    yaw: 0,
    scale: ONE,
    biome: 0,
    ore: null,
    slopeX: 0,
    slopeZ: 0,
  };
}

const stone = object(ObjectKind.stone, "stone:0:-1:0", 0, -3);
const farStone = object(ObjectKind.stone, "stone:0:-1:1", 0, -7);
const tree = object(ObjectKind.tree, "tree:0:-1:0", 3, 0);

function region(objects: PlacedObject[], deposits: Deposit[] = []): RegionData {
  return { rx: 0, rz: -1, objects, ruins: [], deposits };
}

const eye: [number, number, number] = [0, 1.6, 0];
// looking north at the ground 3 m ahead
const atStone = forward(0, -Math.atan2(1.6, 3));

describe("aimAt", () => {
  it("picks the object the crosshair is on, within reach", () => {
    const aim = aimAt(
      eye,
      atStone,
      [region([stone, farStone])],
      new EntitySet(),
    );
    expect(aim).toEqual(
      expect.objectContaining({ kind: "object", object: stone }),
    );
    expect(aim?.distance).toBeGreaterThan(3);
    expect(aim?.distance).toBeLessThan(3.5);
    // the far stone is out of reach
    const level = forward(0, -Math.atan2(1.6, 7));
    expect(aimAt(eye, level, [region([farStone])], new EntitySet())).toBeNull();
  });

  it("leaves harvested objects out", () => {
    const entities = new EntitySet();
    entities.harvest(stone.id);
    expect(aimAt(eye, atStone, [region([stone])], entities)).toBeNull();
  });

  it("takes the nearest: a building in front of a stone", () => {
    const entities = new EntitySet();
    const lantern: Entity = {
      entityId: 4,
      kind: "lantern",
      cell: { x: -1, y: 0, z: -2 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: {},
    };
    entities.add(lantern);
    expect(aimAt(eye, atStone, [region([stone])], entities)).toEqual(
      expect.objectContaining({ kind: "entity", entity: lantern }),
    );
  });

  it("aims at deposits", () => {
    const deposit: Deposit = {
      id: "dep:0:-1:0",
      kind: 2,
      purity: 1,
      x: 0,
      z: -3,
      groundQ: 0,
      cave: false,
      biome: 0,
    };
    expect(
      aimAt(eye, atStone, [region([], [deposit])], new EntitySet()),
    ).toEqual(expect.objectContaining({ kind: "deposit", deposit }));
  });
});

describe("Interaction", () => {
  const aimed = (o: PlacedObject): AimTarget => ({
    kind: "object",
    object: o,
    distance: 2,
  });

  function tracked() {
    const sent: GatherOp[] = [];
    const refused: string[] = [];
    const onWorkbench = vi.fn();
    const interaction = new Interaction(
      (op) => {
        sent.push(op);
        return Promise.resolve(op.op === "pickUp" ? "inventory.full" : "ok");
      },
      (code) => refused.push(code),
      onWorkbench,
    );
    return { interaction, sent, refused, onWorkbench };
  }

  it("picks up the stone it aims at with E, and shows a refusal", async () => {
    const { interaction, sent, refused } = tracked();
    interaction.update(aimed(stone));
    interaction.interact();
    expect(sent).toEqual([{ op: "pickUp", target: stone.id }]);
    await Promise.resolve();
    expect(refused).toEqual(["inventory.full"]);
    // a tree is not picked up
    interaction.update(aimed(tree));
    interaction.interact();
    expect(sent).toHaveLength(1);
  });

  it("starts gathering while the button is held, and follows the aim", () => {
    const { interaction, sent } = tracked();
    const rock = object(ObjectKind.rock, "rock:0:-1:0", -3, 0);
    interaction.update(aimed(tree));
    interaction.press();
    interaction.update(aimed(tree));
    interaction.update(aimed(rock));
    interaction.update(null);
    interaction.update(aimed(tree));
    interaction.release();
    interaction.update(aimed(rock));
    expect(sent).toEqual([
      { op: "start", target: tree.id },
      { op: "start", target: rock.id },
      { op: "stop" },
      { op: "start", target: tree.id },
      { op: "stop" },
    ]);
  });

  it("does nothing with the button on a stone, and opens the team's workbench with E", () => {
    const { interaction, sent, onWorkbench } = tracked();
    interaction.update(aimed(stone));
    interaction.press();
    interaction.release();
    expect(sent).toEqual([]);
    const bench: Entity = {
      entityId: 1,
      kind: "workbench",
      cell: { x: 0, y: 0, z: 0 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: {},
    };
    interaction.update({ kind: "entity", entity: bench, distance: 2 });
    interaction.interact();
    expect(onWorkbench).toHaveBeenCalledWith(bench);
  });

  it("takes from a crate with E and removes the building under the crosshair (Task 4)", () => {
    const take = vi.fn();
    const remove = vi.fn();
    const interaction = new Interaction(
      () => Promise.resolve("ok"),
      () => {},
      () => {},
      { take, remove },
    );
    const entity = (entityId: number, kind: Entity["kind"]): Entity => ({
      entityId,
      kind,
      cell: { x: 0, y: 0, z: 0 },
      rotation: 0,
      height: 1,
      teamId: 1,
      config: {},
    });
    const crate = entity(2, "dismantleCrate");
    const furnace = entity(3, "furnace");
    interaction.update({ kind: "entity", entity: crate, distance: 2 });
    interaction.interact();
    expect(take).toHaveBeenCalledWith(crate);
    interaction.update({ kind: "entity", entity: furnace, distance: 2 });
    interaction.interact(); // nothing to do with E on a furnace yet
    interaction.remove();
    expect(remove).toHaveBeenCalledWith(furnace);
    expect(take).toHaveBeenCalledTimes(1);
    // X on a tree does nothing
    interaction.update(aimed(tree));
    interaction.remove();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
