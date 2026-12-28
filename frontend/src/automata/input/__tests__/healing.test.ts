import { USE_MS } from "@learn-sdn-hub/automata-core";
import { describe, expect, it, vi } from "vitest";

import type { AnswerCode } from "../../net/GameConnection";
import { Healing } from "../healing";

// using the healing item in hand (Stage 3 Task 8, #144, #247)

function healing() {
  const answers: ((code: AnswerCode) => void)[] = [];
  const send = vi.fn(
    () => new Promise<AnswerCode>((resolve) => answers.push(resolve)),
  );
  const refused = vi.fn();
  return { state: new Healing(send, refused), send, refused, answers };
}

describe("Healing", () => {
  it("one press starts it, and the bar runs for a second", async () => {
    const { state, send, refused, answers } = healing();
    expect(state.fraction(0)).toBeNull();
    state.use(1000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(state.fraction(1000)).toBe(0);
    expect(state.fraction(1000 + USE_MS / 2)).toBe(0.5);
    // full until the server answers
    expect(state.fraction(1000 + 2 * USE_MS)).toBe(1);

    answers[0]("ok");
    await vi.waitFor(() => expect(state.fraction(3000)).toBeNull());
    expect(refused).not.toHaveBeenCalled();
  });

  it("another press meanwhile does nothing", () => {
    const { state, send } = healing();
    state.use(0);
    state.use(300);
    expect(send).toHaveBeenCalledTimes(1);
    expect(state.fraction(500)).toBe(0.5);
  });

  it("shows why it was refused or stopped, and starts again", async () => {
    const { state, send, refused, answers } = healing();
    state.use(0);
    answers[0]("use.stopped");
    await vi.waitFor(() => expect(refused).toHaveBeenCalledWith("use.stopped"));
    expect(state.fraction(100)).toBeNull();
    state.use(200);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("tells React when it starts and ends", async () => {
    const { state, answers } = healing();
    const changed = vi.fn();
    const off = state.subscribe(changed);
    state.use(0);
    expect(changed).toHaveBeenCalledTimes(1);
    answers[0]("ok");
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    off();
    state.use(5000);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(state.version).toBe(3);
  });
});
