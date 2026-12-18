// The own player's movement (spec section 11): predicted every frame with
// core's stepBody against the same terrain and colliders the server checks
// with, so accepted moves need no round trip. Move goes out at 20 Hz with
// the last correction seen; a PositionCorrection puts the body back where
// the server says, at rest (#104). Placed buildings block and harvested
// objects do not (Stage 3 Task 2), from the entities the client knows.

import {
  type Body,
  CROUCH_HEIGHT,
  type EntitySet,
  HEIGHT,
  MOVE_FLAGS,
  type MoveInput,
  ONE,
  PhysicsWorld,
  type PositionCorrection,
  type Terrain,
  bodyAt,
  stepBody,
} from "@learn-sdn-hub/automata-core";

import { POSITION_SCALE } from "./presence";

const MAX_FRAME_MS = 100; // a stalled tab does not jump on resume
const EYE_BELOW_TOP = 0.2; // metres from the top of the body to the eyes

export interface WantedMove {
  ahead: number; // -1..1
  right: number;
  yaw: number; // radians, compass heading
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  fly: boolean;
  rise: boolean;
  sink: boolean;
}

// the keys' wish as core's input: a Q16.16 direction on the ground, at
// most a unit long (no faster diagonally)
export function moveInput(wanted: WantedMove): MoveInput {
  const length = Math.hypot(wanted.ahead, wanted.right);
  const scale = length > 1 ? 1 / length : 1;
  const ahead = wanted.ahead * scale;
  const right = wanted.right * scale;
  const sin = Math.sin(wanted.yaw);
  const cos = Math.cos(wanted.yaw);
  // ahead: (sin, -cos); right: (cos, sin)
  return {
    wishX: Math.round((ahead * sin + right * cos) * ONE),
    wishZ: Math.round((-ahead * cos + right * sin) * ONE),
    sprint: wanted.sprint,
    crouch: wanted.crouch,
    jump: wanted.jump,
    fly: wanted.fly,
    rise: wanted.rise,
    sink: wanted.sink,
  };
}

export class PlayerMovement {
  readonly physics: PhysicsWorld;
  private body: Body;
  private carryMs = 0;
  correction = 0; // the last PositionCorrection's counter, echoed in Move
  corrections = 0; // received, for the numbers

  constructor(
    terrain: Terrain,
    start: { x: number; y: number; z: number }, // 1/256 m
    entities?: EntitySet, // the buildings and harvested objects known
    private readonly radius = terrain.plan.radius * POSITION_SCALE,
  ) {
    this.physics = new PhysicsWorld(terrain);
    entities?.attach(this.physics);
    this.body = bodyAt(start.x, start.y, start.z);
  }

  get state(): Readonly<Body> {
    return this.body;
  }

  // the feet, metres
  get x(): number {
    return this.body.x / POSITION_SCALE;
  }

  get y(): number {
    return this.body.y / POSITION_SCALE;
  }

  get z(): number {
    return this.body.z / POSITION_SCALE;
  }

  // the eyes above the feet, metres: lower while crouched
  get eyeHeight(): number {
    const height = this.body.crouched ? CROUCH_HEIGHT : HEIGHT;
    return height / POSITION_SCALE - EYE_BELOW_TOP;
  }

  get flags(): number {
    return (
      (this.body.crouched ? MOVE_FLAGS.crouched : 0) |
      (this.body.flying ? MOVE_FLAGS.flying : 0)
    );
  }

  // one frame; whole milliseconds go to the simulation, the rest carries
  step(input: MoveInput, frameMs: number): void {
    this.carryMs += Math.min(Math.max(frameMs, 0), MAX_FRAME_MS);
    const whole = Math.floor(this.carryMs);
    this.carryMs -= whole;
    if (whole === 0) return;
    this.body = stepBody(this.physics, this.body, input, whole, this.radius);
  }

  correct(correction: PositionCorrection): void {
    this.correction = correction.correction;
    this.corrections++;
    // at rest, still crouched if it was (a low ceiling stays low)
    this.body = {
      ...bodyAt(correction.x, correction.y, correction.z),
      crouched: this.body.crouched,
    };
  }
}
