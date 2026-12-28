import {
  type CheckState,
  type Move,
  type PhysicsWorld,
  type PositionCorrection,
  checkMove,
  corrected,
  startCheck,
} from "@learn-sdn-hub/automata-core";

// One player's movement on the server (spec section 11, #104): every Move
// goes through core's checkMove against the world's density and colliders
// (the same code the client predicts with). A refused move is answered
// with a PositionCorrection to the last accepted position; moves sent
// before the client saw it are dropped (#104). ReturnToSpawn (#210) waits
// until the player has stood still for 10 s.

export const RETURN_STILL_MS = 10_000;
const STILL_TOLERANCE = 64; // 0.25 m in 1/256 m: settling is not moving

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export type MoveOutcome =
  | {
      kind: "accepted";
      fall: number | null; // a landing's height, 1/256 m (#143)
      cancelled: number | null; // a ReturnToSpawn this move cancelled
    }
  | { kind: "dropped" } // sent before the client saw the last correction
  | {
      kind: "corrected";
      reason: string;
      correction: PositionCorrection;
      cancelled: number | null;
    };

interface Returning {
  requestId: number;
  x: number;
  y: number;
  z: number;
  since: number;
}

export class MovementCheck {
  private state: CheckState;
  private seq = 0;
  private returning: Returning | null = null;
  yaw: number;
  flags = 0;
  corrections = 0; // refused moves, for the numbers

  constructor(
    private readonly world: PhysicsWorld,
    private readonly radius: number, // the world's, 1/256 m
    pose: Pose,
    nowMs: number,
  ) {
    this.state = startCheck(pose.x, pose.y, pose.z, nowMs);
    this.yaw = pose.yaw;
  }

  get x(): number {
    return this.state.x;
  }

  get y(): number {
    return this.state.y;
  }

  get z(): number {
    return this.state.z;
  }

  move(move: Move, nowMs: number, platformAdmin: boolean): MoveOutcome {
    const checked = checkMove(
      this.world,
      this.state,
      {
        x: move.x,
        y: move.y,
        z: move.z,
        flags: move.flags,
        correction: move.correction,
      },
      nowMs,
      this.radius,
      platformAdmin,
    );
    if (!checked.accepted && checked.reason === "stale") {
      return { kind: "dropped" };
    }
    this.seq = move.seq;

    if (!checked.accepted) {
      this.corrections++;
      this.state = corrected(this.state, nowMs);
      return {
        kind: "corrected",
        reason: checked.reason,
        correction: this.correction(),
        cancelled: this.cancelIfMoved(),
      };
    }
    this.state = checked.state;
    this.yaw = move.yaw;
    this.flags = move.flags;
    return {
      kind: "accepted",
      fall: checked.fall,
      cancelled: this.cancelIfMoved(),
    };
  }

  // starts waiting for 10 s of standing still; answers a request already
  // waiting with its id, which the caller cancels
  requestReturn(requestId: number, nowMs: number): number | null {
    const earlier = this.returning?.requestId ?? null;
    this.returning = {
      requestId,
      x: this.state.x,
      y: this.state.y,
      z: this.state.z,
      since: nowMs,
    };
    return earlier;
  }

  get returnPending(): boolean {
    return this.returning !== null;
  }

  // after 10 s still: to the spawn, with the request's id and the
  // correction that moves the client there
  returnIfDue(
    nowMs: number,
    spawn: Pose,
  ): { requestId: number; correction: PositionCorrection } | null {
    const returning = this.returning;
    if (returning === null || nowMs - returning.since < RETURN_STILL_MS) {
      return null;
    }
    const { requestId } = returning;
    return { requestId, correction: this.moveTo(nowMs, spawn) };
  }

  // puts the player elsewhere, at rest: back at the spawn
  moveTo(nowMs: number, pose: Pose): PositionCorrection {
    this.returning = null;
    this.state = corrected(this.state, nowMs, pose);
    this.yaw = pose.yaw;
    this.flags = 0;
    return this.correction();
  }

  // ends the wait for the return; the request's id if there was one
  cancelReturn(): number | null {
    const requestId = this.returning?.requestId ?? null;
    this.returning = null;
    return requestId;
  }

  private correction(): PositionCorrection {
    return {
      type: "PositionCorrection",
      seq: this.seq,
      correction: this.state.correction,
      x: this.state.x,
      y: this.state.y,
      z: this.state.z,
    };
  }

  private cancelIfMoved(): number | null {
    const returning = this.returning;
    if (returning === null) return null;
    const moved =
      Math.abs(this.state.x - returning.x) > STILL_TOLERANCE ||
      Math.abs(this.state.y - returning.y) > STILL_TOLERANCE ||
      Math.abs(this.state.z - returning.z) > STILL_TOLERANCE;
    if (!moved) return null;
    this.returning = null;
    return returning.requestId;
  }
}
