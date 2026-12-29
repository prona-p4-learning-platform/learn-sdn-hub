import { describe, expect, it } from "vitest";

import { t } from "../../i18n/t";
import type { ShownPing } from "../../world/pings";
import { Camera } from "../camera";
import { PingLabels } from "../labels";

// the team's pings in the world (Stage 3 Task 9, #252)

const ping = (rest: Partial<ShownPing> = {}): ShownPing => ({
  playerId: 2,
  name: "Bob",
  x: 0,
  y: 0,
  z: -30,
  until: 0,
  ...rest,
});

describe("PingLabels", () => {
  it("name who pinged and how far away it is, while they last", () => {
    const container = document.createElement("div");
    const camera = new Camera(); // looking north from the origin
    const labels = new PingLabels(container);
    const texts = () =>
      [...container.children].map((label) => label.textContent);
    const label = (name: string, metres: number) =>
      `${t("ping.label", { name, metres })}\n▼`;

    labels.update([ping(), ping({ name: null, z: 12 })], camera);
    expect(texts()).toEqual([label("Bob", 30), label(t("ping.you"), 12)]);
    const [ahead, behind] = [...container.children] as HTMLElement[];
    expect(ahead.style.display).toBe("block");
    expect(behind.style.display).toBe("none");

    camera.z = -20;
    labels.update([ping()], camera);
    expect(texts()).toEqual([label("Bob", 10)]);
    labels.update([], camera);
    expect(texts()).toEqual([]);
  });
});
