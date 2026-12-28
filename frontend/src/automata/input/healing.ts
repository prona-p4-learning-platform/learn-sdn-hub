// Using the healing item in hand (Stage 3 Task 8, #144, #247): one press of
// the right mouse button starts it, and the server answers once the second
// is over, or when it stopped. The bar under the crosshair runs meanwhile
// (ui/HealHint.tsx).

import { USE_MS } from "@learn-sdn-hub/automata-core";

import type { AnswerCode } from "../net/GameConnection";

export class Healing {
  private startedAt: number | null = null;
  // grows when it starts or ends, for React
  version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: () => Promise<AnswerCode>,
    private readonly onRefused: (code: AnswerCode) => void,
  ) {}

  // now: performance.now(); another press meanwhile does nothing
  use(now: number): void {
    if (this.startedAt !== null) return;
    this.startedAt = now;
    this.emit();
    void this.send().then((code) => {
      this.startedAt = null;
      this.emit();
      if (code !== "ok") this.onRefused(code);
    });
  }

  // the share of the second that is over, 0-1, or null while not healing
  fraction(now: number): number | null {
    if (this.startedAt === null) return null;
    return Math.min(1, Math.max(0, now - this.startedAt) / USE_MS);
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
