// Display names above the other players: plain DOM elements over the
// canvas, moved every frame to the projected head position. Names go in as
// textContent, never as HTML.

import type { RemotePlayer } from "../world/presence";
import type { Camera } from "./camera";

const LABEL_HEIGHT = 2.1; // metres above the feet

export class NameLabels {
  private readonly labels = new Map<number, HTMLDivElement>();

  constructor(private readonly container: HTMLElement) {}

  update(players: readonly RemotePlayer[], camera: Camera): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const viewProjection = camera.viewProjection(width / Math.max(height, 1));
    const seen = new Set<number>();

    for (const player of players) {
      seen.add(player.playerId);
      let label = this.labels.get(player.playerId);
      if (!label) {
        label = document.createElement("div");
        Object.assign(label.style, {
          position: "absolute",
          left: "0",
          top: "0",
          padding: "2px 6px",
          borderRadius: "4px",
          background: "rgba(0, 0, 0, 0.55)",
          color: "#fff",
          font: "13px Roboto, sans-serif",
          whiteSpace: "nowrap",
          pointerEvents: "none",
        });
        this.container.appendChild(label);
        this.labels.set(player.playerId, label);
      }
      if (label.textContent !== player.displayName) {
        label.textContent = player.displayName;
      }

      const at = camera.project(
        viewProjection,
        { x: player.x, y: player.y + LABEL_HEIGHT, z: player.z },
        width,
        height,
      );
      if (at) {
        label.style.display = "block";
        label.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
      } else {
        label.style.display = "none";
      }
    }

    for (const [playerId, label] of this.labels) {
      if (!seen.has(playerId)) {
        label.remove();
        this.labels.delete(playerId);
      }
    }
  }

  destroy(): void {
    for (const label of this.labels.values()) label.remove();
    this.labels.clear();
  }
}
