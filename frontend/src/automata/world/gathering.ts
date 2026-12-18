// The progress of holding the button on a target (Stage 3 Task 3): what
// the server last said (GatherProgress), run on locally from when it
// arrived, and the last refusal, shown for a moment (a Result of Gather,
// or GatherProgress stopping for a reason other than ok).

import type { GatherProgress } from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";

export const REFUSAL_SHOWN_MS = 2500;

export class GatherState {
  private current: GatherProgress | null = null;
  private receivedAt = 0;
  private refusal: { code: AnswerCode; at: number } | null = null;
  // grows with every change, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  // the target being gathered, if any
  get progress(): GatherProgress | null {
    return this.current;
  }

  // now: performance.now() when it arrived
  receive(message: GatherProgress, now: number): void {
    if (message.working) {
      this.current = message;
      this.receivedAt = now;
    } else {
      this.current = null;
      if (message.code !== "ok") this.refusal = { code: message.code, at: now };
    }
    this.emit();
  }

  refuse(code: AnswerCode, now: number): void {
    this.refusal = { code, at: now };
    this.emit();
  }

  // the current step's share done, 0-1, or null while not gathering
  fraction(now: number): number | null {
    const progress = this.current;
    if (progress === null) return null;
    const elapsed = progress.elapsedMs + Math.max(0, now - this.receivedAt);
    return Math.min(1, elapsed / progress.stepMs);
  }

  // the refusal to show at this time, if any
  refusalAt(now: number): AnswerCode | null {
    const refusal = this.refusal;
    return refusal !== null && now - refusal.at < REFUSAL_SHOWN_MS
      ? refusal.code
      : null;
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
