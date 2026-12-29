// The build mode (Stage 3 Tasks 4 and 5, #113): the building chosen in the
// build menu, its rotation and height and the ghost, the see-through copy
// that shows where it would stand. Every other frame the ray from the eyes
// finds the ground or a building within reach (24 m, build/aim.ts): the
// footprint is centred on the point it meets, on top of the building or at
// the grid level of the ground under its lowest corner, and core's
// placementVerdict, the one the server runs, says whether it may stand
// there and why not. The team's tier and the inventory are checked too;
// limits only the server knows. The left button sends Build{place} for a
// valid ghost, R turns it, the wheel sets the height of supports and
// vertical belts (#237), and the server answers; its refusal goes to
// onRefused. A belt takes two clicks, its start and its end (#236,
// build/belts.ts): R flips its corner, the wheel raises its free ends, and
// the right button gives up the start first, then the belt.

import {
  type BuildOp,
  type BuildingId,
  type DragCode,
  type DragRequest,
  type EntitySet,
  type GridCell,
  type Inventory,
  type ItemAmount,
  type PlacementBody,
  type PlacementCode,
  type PlacementWorld,
  type PlannedPiece,
  type Rotation,
  type RunId,
  UNIT,
  type WorldObject,
  BUILDING_SHAPES,
  addAll,
  buildingTier,
  canPay,
  cloneInventory,
  footprint,
  groundLevelUnder,
  isRunKind,
  pickUpYield,
  placeCost,
  placementVerdict,
  riseConfig,
  takeItems,
} from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";
import type { Vec3 } from "../input/interaction";
import { aimPoint } from "./aim";
import { beltGhost } from "./belts";

// how high the wheel raises a belt's free end, metres (_starting value_);
// supports stack above 8 m
export const MAX_END_HEIGHT = 16;

export type GhostCode =
  PlacementCode | DragCode | "build.locked" | "build.cost";

export type GhostPiece = PlannedPiece;

export interface Ghost {
  kind: BuildingId;
  rotation: Rotation;
  height: number;
  cell: GridCell; // where it would stand; for a belt the end aimed at
  code: GhostCode | "ok";
  cost: ItemAmount[];
  lost: number; // stones and branches that would not fit (#99)
  // what is drawn: the building, or a belt's runs and supports
  pieces: GhostPiece[];
  // a building is placed with one click, a belt with its start and end
  stage: "place" | "start" | "end";
  metres: number; // of belt
  drag: DragRequest | null; // what a belt's second click sends
}

// what update() needs, all of it the client's own copy
export interface BuildInput {
  eye: Vec3; // metres
  dir: Vec3; // a unit vector
  world: PlacementWorld;
  entities: EntitySet;
  bodies: readonly PlacementBody[]; // 1/256 m, the player's own too
  inventory: Inventory;
  tier: number; // the team's
  teamId: number; // belts connect to its buildings only (#98)
}

export type BuildSend = (
  op: Extract<BuildOp, { op: "place" | "drag" }>,
) => Promise<AnswerCode>;

// the stones and branches in the way that would not fit after paying
export function lostItems(
  inventory: Inventory,
  cost: readonly ItemAmount[],
  collected: readonly WorldObject[],
): number {
  const after = cloneInventory(inventory);
  for (const { item, count } of cost) takeItems(after, item, count);
  const items = collected.flatMap((o) => {
    const amount = pickUpYield(o);
    return amount === null ? [] : [amount];
  });
  return addAll(after, items).reduce((sum, { count }) => sum + count, 0);
}

// core's view of the input: positions in 1/256 m
function contextOf(input: BuildInput) {
  return {
    world: input.world,
    entities: input.entities,
    eye: {
      x: Math.round(input.eye[0] * UNIT),
      y: Math.round(input.eye[1] * UNIT),
      z: Math.round(input.eye[2] * UNIT),
    },
    bodies: input.bodies,
  };
}

// the rules' answer, then the team's tier and the inventory
function codeFor<T extends GhostCode>(
  code: T | "ok",
  kind: BuildingId,
  cost: readonly ItemAmount[],
  input: BuildInput,
): T | "ok" | "build.locked" | "build.cost" {
  if (code !== "ok") return code;
  const tier = buildingTier(kind);
  if (tier === null || tier > input.tier) return "build.locked";
  return canPay(input.inventory, cost) ? "ok" : "build.cost";
}

// the ghost for a building of a rotation and height, aimed with the input
export function ghostFor(
  kind: BuildingId,
  rotation: Rotation,
  input: BuildInput,
  height = BUILDING_SHAPES[kind].size[2],
): Ghost | null {
  const point = aimPoint(input.eye, input.dir, input.world, input.entities);
  if (point === null) return null;
  const size = footprint(BUILDING_SHAPES[kind], rotation);
  const x = Math.round(point.x - size.width / 2);
  const z = Math.round(point.z - size.depth / 2);
  const y =
    point.level ?? groundLevelUnder(input.world, kind, x, z, rotation, height);
  const cost = placeCost(kind, height);
  const verdict = placementVerdict(
    { kind, cell: { x, y, z }, rotation, height },
    contextOf(input),
  );
  const code = codeFor(verdict.ok ? "ok" : verdict.code, kind, cost, input);
  const { cell, rise } = verdict;
  return {
    kind,
    rotation,
    height,
    cell,
    code,
    cost,
    lost:
      verdict.ok && code === "ok"
        ? lostItems(input.inventory, cost, verdict.collected)
        : 0,
    pieces: [{ kind, cell, rotation, height, config: riseConfig(rise) }],
    stage: "place",
    metres: 0,
    drag: null,
  };
}

// the ghost for a belt: its start, or the whole belt once that is clicked
function ghostForBelt(
  kind: RunId,
  start: GridCell | null,
  first: "x" | "z",
  height: number,
  input: BuildInput,
): Ghost | null {
  const belt = beltGhost(
    kind,
    start,
    first,
    height - 1,
    input,
    contextOf(input),
  );
  if (belt === null) return null;
  const code = codeFor(belt.code, kind, belt.cost, input);
  return {
    kind,
    rotation: 0,
    height,
    cell: belt.cell,
    code,
    cost: belt.cost,
    lost:
      code === "ok" ? lostItems(input.inventory, belt.cost, belt.collected) : 0,
    pieces: belt.pieces,
    stage: belt.stage,
    metres: belt.metres,
    drag: belt.drag,
  };
}

function sameGhost(a: Ghost | null, b: Ghost | null): boolean {
  if (a === null || b === null) return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}

export class BuildMode {
  private chosen: BuildingId | null = null;
  private turned: Rotation = 0;
  private raised = 1; // the height of an adjustable piece or a belt's end
  private start: GridCell | null = null; // a belt's first click
  private first: "x" | "z" = "x"; // the axis a belt follows to its corner
  private current: Ghost | null = null;
  // grows when the choice or the ghost changes, for React and the layer
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: BuildSend,
    private readonly onRefused: (code: AnswerCode) => void,
  ) {}

  get kind(): BuildingId | null {
    return this.chosen;
  }

  get rotation(): Rotation {
    return this.turned;
  }

  // metres, for pieces of adjustable height and a belt's free ends
  get height(): number {
    return this.raised;
  }

  get ghost(): Ghost | null {
    return this.current;
  }

  // the heights the wheel offers for what is chosen, or null
  get heights(): readonly [min: number, max: number] | null {
    if (this.chosen === null) return null;
    if (isRunKind(this.chosen)) return [1, MAX_END_HEIGHT];
    return BUILDING_SHAPES[this.chosen].heights;
  }

  // a building from the menu, or null to stop building
  select(kind: BuildingId | null): void {
    if (kind === this.chosen) return;
    this.chosen = kind;
    this.raised = 1;
    this.start = null;
    this.current = null;
    this.emit();
  }

  // the right button: gives up a belt's start, otherwise stops building
  cancel(): void {
    if (this.start === null) {
      this.select(null);
      return;
    }
    this.start = null;
    this.current = null;
    this.emit();
  }

  // R: a quarter turn clockwise seen from above, or a belt's other corner
  rotate(): void {
    if (this.chosen === null) return;
    if (isRunKind(this.chosen)) this.first = this.first === "x" ? "z" : "x";
    else this.turned = ((this.turned + 1) % 4) as Rotation;
    this.emit();
  }

  // the wheel (#237): false if what is chosen has no height to set, so the
  // wheel stays the hotbar's
  raise(by: 1 | -1): boolean {
    const { heights } = this;
    if (heights === null) return false;
    const [min, max] = heights;
    const next = Math.min(max, Math.max(min, this.raised + by));
    if (next !== this.raised) {
      this.raised = next;
      this.emit();
    }
    return true;
  }

  // the ghost of this frame
  update(input: BuildInput | null): void {
    const next = input === null ? null : this.ghostOf(input);
    if (sameGhost(next, this.current)) return;
    this.current = next;
    this.emit();
  }

  private ghostOf(input: BuildInput): Ghost | null {
    const { chosen } = this;
    if (chosen === null) return null;
    if (isRunKind(chosen)) {
      return ghostForBelt(chosen, this.start, this.first, this.raised, input);
    }
    return this.heights === null
      ? ghostFor(chosen, this.turned, input)
      : ghostFor(chosen, this.turned, input, this.raised);
  }

  // the left button: places a valid ghost, or takes a belt's start; for an
  // invalid one the hint already shows the reason
  place(): void {
    const ghost = this.current;
    if (ghost === null || ghost.code !== "ok") return;
    if (ghost.stage === "start") {
      this.start = ghost.cell;
      this.current = null;
      this.emit();
      return;
    }
    if (ghost.drag !== null) {
      this.start = null;
      this.current = null;
      this.emit();
      this.request({ op: "drag", ...ghost.drag });
      return;
    }
    const { kind, cell, rotation, height } = ghost;
    this.request({
      op: "place",
      kind,
      ...cell,
      rotation,
      ...(this.heights === null ? {} : { height }),
    });
  }

  private request(op: Parameters<BuildSend>[0]): void {
    void this.send(op).then((code) => {
      if (code !== "ok") this.onRefused(code);
    });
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
