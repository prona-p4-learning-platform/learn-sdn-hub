// The progress of holding the button on a target (Stage 3 Task 3): a bar
// under the crosshair while the server says the player is gathering, run
// on from the last GatherProgress, and the reason when gathering stopped
// or a request was refused, for a moment.

import { useEffect, useState, useSyncExternalStore } from "react";
import { Box, LinearProgress, Typography } from "@mui/material";

import { codeText } from "../i18n/t";
import { REFUSAL_SHOWN_MS, type GatherState } from "../world/gathering";

const REFRESH_MS = 50;

export default function GatherProgress({
  gathering,
}: {
  gathering: GatherState;
}): JSX.Element | null {
  const version = useSyncExternalStore(
    (listener) => gathering.subscribe(listener),
    () => gathering.version,
  );
  const [, setFrame] = useState(0);
  const working = gathering.progress !== null;

  // runs the bar while working; takes a refusal away after a while
  useEffect(() => {
    const next = () => setFrame((frame) => frame + 1);
    if (working) {
      const timer = setInterval(next, REFRESH_MS);
      return () => clearInterval(timer);
    }
    const timer = setTimeout(next, REFUSAL_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [working, version]);

  const now = performance.now();
  const fraction = gathering.fraction(now);
  const refusal = gathering.refusalAt(now);
  if (fraction === null && refusal === null) return null;
  return (
    <Box sx={{ width: 220, textAlign: "center" }}>
      {fraction !== null && (
        <LinearProgress
          variant="determinate"
          value={Math.round(fraction * 100)}
          // no easing: MUI's 0.4 s transition kept the bar a fifth of a 2 s
          // step behind, so it never filled before the next item reset it
          sx={{
            height: 8,
            borderRadius: 1,
            "& .MuiLinearProgress-bar": { transition: "none" },
          }}
        />
      )}
      {fraction === null && refusal !== null && (
        <Typography
          role="alert"
          variant="body2"
          sx={{ color: "common.white", textShadow: "0 0 3px black" }}
        >
          {codeText(refusal)}
        </Typography>
      )}
    </Box>
  );
}
