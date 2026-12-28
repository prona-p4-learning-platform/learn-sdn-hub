// The bar under the crosshair for something that takes time: gathering
// (Stage 3 Task 3) and using a healing item (Task 8).

import { LinearProgress } from "@mui/material";

interface StepBarProps {
  fraction: number; // 0-1
  label?: string;
}

export default function StepBar({
  fraction,
  label,
}: StepBarProps): JSX.Element {
  return (
    <LinearProgress
      variant="determinate"
      aria-label={label}
      value={Math.round(fraction * 100)}
      // no easing: MUI's 0.4 s transition kept the bar a fifth of a 2 s
      // step behind, so it never filled before the next item reset it
      sx={{
        height: 8,
        borderRadius: 1,
        "& .MuiLinearProgress-bar": { transition: "none" },
      }}
    />
  );
}
