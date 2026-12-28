import type { ItemId } from "../../src/catalog/items";
import { EntitySet, type Entity, isPassable } from "../../src/grid/entities";
import {
  HOTBAR_SLOTS,
  type Inventory,
  emptyInventory,
} from "../../src/items/inventory";
import { HEIGHT, STEP, bodyBlocked } from "../../src/physics/movement";
import { standingSpot } from "../../src/physics/spots";
import { UNIT } from "../../src/physics/world";
import {
  type ContainerActor,
  containerRights,
  containerType,
} from "../../src/rules/containers";
import { DEATH_CRATE_KIND } from "../../src/rules/crates";
import { planDeathCrate, takeCarried } from "../../src/rules/death";
import { field } from "../physics/field";

// what death leaves behind (Stage 3 Task 8, #146, #248)

function fixture() {
  const physics = field({});
  const entities = new EntitySet();
  entities.attach(physics);
  return { physics, entities };
}

function entity(
  entityId: number,
  kind: Entity["kind"],
  cell: Entity["cell"],
  height = 1,
): Entity {
  return { entityId, kind, cell, rotation: 0, height, teamId: 1, config: {} };
}

const FEET = { x: UNIT / 2, y: 0, z: UNIT / 2 };

describe("the 32 slots beyond the hotbar", () => {
  it("go into the crate; the hotbar and the suit stay", () => {
    const inventory: Inventory = emptyInventory();
    const put = (slot: number, item: ItemId, count: number) =>
      (inventory.slots[slot] = { item, count });
    put(0, "stoneAxe", 1);
    put(HOTBAR_SLOTS - 1, "wood", 5);
    put(HOTBAR_SLOTS, "wood", 100);
    put(20, "wiredFrame", 3);
    put(39, "stone", 7);
    inventory.suit = { item: "heatSuit", count: 1 };

    expect(takeCarried(inventory)).toEqual([
      { item: "wood", count: 100 },
      { item: "wiredFrame", count: 3 },
      { item: "stone", count: 7 },
    ]);
    expect(inventory.slots.filter((stack) => stack !== null)).toEqual([
      { item: "stoneAxe", count: 1 },
      { item: "wood", count: 5 },
    ]);
    expect(inventory.suit).toEqual({ item: "heatSuit", count: 1 });
    expect(takeCarried(inventory)).toEqual([]);
  });
});

describe("where the crate stands", () => {
  it("at the player's feet", () => {
    const { physics, entities } = fixture();
    expect(planDeathCrate({ physics, entities, feet: FEET })).toEqual({
      cell: { x: 0, y: 0, z: 0 },
      rise: 0,
    });
  });

  it("on the ground below a player who died in the air", () => {
    const { physics, entities } = fixture();
    const feet = { ...FEET, y: 40 * UNIT };
    expect(planDeathCrate({ physics, entities, feet })?.cell).toEqual({
      x: 0,
      y: 0,
      z: 0,
    });
  });

  it("in the next free cell if another crate is there", () => {
    const { physics, entities } = fixture();
    entities.add(entity(1, DEATH_CRATE_KIND, { x: 0, y: 0, z: 0 }));
    const spot = planDeathCrate({ physics, entities, feet: FEET });
    expect(spot).not.toBeNull();
    expect(Math.abs(spot?.cell.x ?? 9) + Math.abs(spot?.cell.z ?? 9)).toBe(1);
  });

  it("nowhere without ground in reach", () => {
    const { physics, entities } = fixture();
    const feet = { ...FEET, y: 100 * UNIT };
    expect(planDeathCrate({ physics, entities, feet })).toBeNull();
  });
});

describe("the crate", () => {
  const crate = entity(1, DEATH_CRATE_KIND, { x: 0, y: 0, z: 0 });
  const actor: ContainerActor = {
    teamId: 2,
    worldOwner: false,
    platformAdmin: false,
    owner: false,
  };
  const only = { put: false, configure: false };

  it("is a crate that bodies pass through, so it traps nobody", () => {
    expect(containerType(DEATH_CRATE_KIND)).toBe("crate");
    expect(isPassable(crate)).toBe(true);
    expect(isPassable(entity(2, "dismantleCrate", crate.cell))).toBe(false);
  });

  it("gives to its team, the world owner and the player who died (#248)", () => {
    const yes = { open: true, take: true, ...only };
    const no = { open: false, take: false, ...only };
    expect(containerRights({ ...actor, teamId: 1 }, crate)).toEqual(yes);
    expect(containerRights({ ...actor, worldOwner: true }, crate)).toEqual(yes);
    expect(containerRights({ ...actor, owner: true }, crate)).toEqual(yes);
    expect(containerRights(actor, crate)).toEqual(no);
    // platform admins only look (#31)
    expect(containerRights({ ...actor, platformAdmin: true }, crate)).toEqual({
      ...no,
      open: true,
    });
  });

  it("a dismantle crate stays its team's alone", () => {
    const dismantle = entity(3, "dismantleCrate", crate.cell);
    expect(containerRights({ ...actor, owner: true }, dismantle).take).toBe(
      false,
    );
  });
});

describe("where a player comes back", () => {
  it("is the spawn itself while nothing is in the way", () => {
    const { physics } = fixture();
    expect(standingSpot(physics, FEET)).toEqual(FEET);
  });

  it("is beside or on top of what was built there", () => {
    const { physics, entities } = fixture();
    entities.add(entity(1, "foundation", { x: -2, y: 0, z: -2 }));
    entities.add(entity(2, "wall", { x: -2, y: 1, z: 0 }, 4));
    expect(bodyBlocked(physics, FEET.x, FEET.y, FEET.z, HEIGHT)).toBe(true);
    const spot = standingSpot(physics, FEET);
    expect(spot).not.toBeNull();
    const { x, y, z } = spot ?? FEET;
    expect(bodyBlocked(physics, x, y, z, HEIGHT)).toBe(false);
    expect(physics.groundBelow(x, y, z, STEP, STEP)).toBe(y);
    expect(Math.hypot(x - FEET.x, z - FEET.z)).toBeLessThan(6 * UNIT);
  });
});
