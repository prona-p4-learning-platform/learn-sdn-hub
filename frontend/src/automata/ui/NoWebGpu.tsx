import { Alert, AlertTitle, Box } from "@mui/material";

import { type StringKey, t } from "../i18n/t";

interface NoWebGpuProps {
  reason: StringKey; // gpu.*
  detail?: string; // the browser's own message, if it gave one
  menuOnly?: boolean; // the main menu still works (#193)
}

export default function NoWebGpu({
  reason,
  detail,
  menuOnly = false,
}: NoWebGpuProps): JSX.Element {
  return (
    <Alert severity="error" sx={{ maxWidth: 640 }}>
      <AlertTitle>{t("gpu.title")}</AlertTitle>
      <Box component="span" sx={{ display: "block" }}>
        {t(reason)}
        {detail && ` (${detail})`}
      </Box>
      <Box component="span" sx={{ display: "block" }}>
        {t("gpu.browsers")}
      </Box>
      {menuOnly && (
        <Box component="span" sx={{ display: "block", mt: 1 }}>
          {t("gpu.menuOnly")}
        </Box>
      )}
    </Alert>
  );
}
