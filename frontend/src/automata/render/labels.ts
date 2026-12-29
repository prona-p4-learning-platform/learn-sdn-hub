// Labels over the canvas: the display names above the other players, and the
// team's pings with who set them and how far away they are (Stage 3 Task 9,
// #252). Plain DOM elements, moved every frame to the projected position.
// Names go in as textContent, never as HTML.

import { t } from "../i18n/t";
import type { ShownPing } from "../world/pings";
import type { RemotePlayer } from "../world/presence";
import type { Camera } from "./camera";

const LABEL_HEIGHT = 2.1; // metres above the feet
const PING_COLOUR = "#4fc3f7"; // as on the map

function addLabel(container: HTMLElement): HTMLDivElement {
  const label = document.createElement("div");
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
  container.appendChild(label);
  return label;
}

// above a projected point, or hidden while it is out of view
function placeLabel(
  label: HTMLDivElement,
  at: { x: number; y: number } | null,
): void {
  label.style.display = at ? "block" : "none";
  if (at) {
    label.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
  }
}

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
        label = addLabel(this.container);
        this.labels.set(player.playerId, label);
      }
      if (label.textContent !== player.displayName) {
        label.textContent = player.displayName;
      }

      placeLabel(
        label,
        camera.project(
          viewProjection,
          { x: player.x, y: player.y + LABEL_HEIGHT, z: player.z },
          width,
          height,
        ),
      );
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

// a ping's label: who set it and how far away it is
export function pingText(ping: ShownPing, camera: Camera): string {
  const metres = Math.hypot(
    ping.x - camera.x,
    ping.y - camera.y,
    ping.z - camera.z,
  );
  return t("ping.label", {
    name: ping.name ?? t("ping.you"),
    metres: Math.round(metres),
  });
}

export class PingLabels {
  private readonly labels: HTMLDivElement[] = [];

  constructor(private readonly container: HTMLElement) {}

  // seen through walls and hills, so the team finds the spot
  update(pings: readonly ShownPing[], camera: Camera): void {
    while (this.labels.length < pings.length) {
      const label = addLabel(this.container);
      // the arrow under the text points at the spot
      Object.assign(label.style, {
        borderBottom: `3px solid ${PING_COLOUR}`,
        textAlign: "center",
        whiteSpace: "pre",
      });
      this.labels.push(label);
    }
    for (const label of this.labels.splice(pings.length)) label.remove();
    if (pings.length === 0) return;

    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const viewProjection = camera.viewProjection(width / Math.max(height, 1));
    pings.forEach((ping, i) => {
      const label = this.labels[i];
      const text = `${pingText(ping, camera)}\n▼`;
      if (label.textContent !== text) label.textContent = text;
      placeLabel(label, camera.project(viewProjection, ping, width, height));
    });
  }

  destroy(): void {
    for (const label of this.labels.splice(0)) label.remove();
  }
}
