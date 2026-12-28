// What the build mode shows under the crosshair (Stage 3 Task 4): the
// building chosen, its cost, and whether it may stand where the ghost is:
// the keys if so, the reason if not, and how many stones and branches in
// the way would be lost for want of room (#99). A belt (Task 5) asks for its
// start, then shows its length and whole cost, supports included (#61). The
// server decides again.

import { useSyncExternalStore } from "react";
import { Typography } from "@mui/material";

import type { BuildMode } from "../build/BuildMode";
import { buildingName, codeText, itemName, t } from "../i18n/t";

interface BuildHintProps {
  build: BuildMode;
  rotateKey: string; // the bound key's name
}

export default function BuildHint({
  build,
  rotateKey,
}: BuildHintProps): JSX.Element | null {
  useSyncExternalStore(
    (listener) => build.subscribe(listener),
    () => build.version,
  );
  const kind = build.kind;
  if (kind === null) return null;
  const ghost = build.ghost;
  const shadow = { color: "common.white", textShadow: "0 0 3px black" };
  const status =
    ghost === null
      ? t("world.build.aimHint")
      : ghost.code === "ok"
        ? t(
            ghost.stage === "start"
              ? "world.build.startHint"
              : ghost.stage === "end"
                ? "world.build.endHint"
                : build.heights === null
                  ? "world.build.placeHint"
                  : "world.build.placeTallHint",
            { rotate: rotateKey, height: build.height, metres: ghost.metres },
          )
        : codeText(ghost.code);
  return (
    <>
      <Typography variant="body2" sx={{ ...shadow, fontWeight: 600 }}>
        {buildingName(kind)}
        {ghost !== null &&
          ghost.cost.length > 0 &&
          ` — ${ghost.cost
            .map(({ item, count }) => `${count} ${itemName(item)}`)
            .join(", ")}`}
      </Typography>
      <Typography
        variant="body2"
        data-testid="build-status"
        sx={{
          ...shadow,
          color: ghost !== null && ghost.code !== "ok" ? "#ff8a80" : "white",
        }}
      >
        {status}
      </Typography>
      {ghost !== null && ghost.lost > 0 && (
        <Typography variant="body2" sx={shadow}>
          {t("world.build.lost", { count: ghost.lost })}
        </Typography>
      )}
    </>
  );
}
