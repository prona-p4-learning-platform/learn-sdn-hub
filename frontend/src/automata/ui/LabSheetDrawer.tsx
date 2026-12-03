// The game assignment's lab sheet (GET /api/environment/:environment/
// assignment) in a drawer, so it can be read without leaving the game. It
// renders Markdown and Mermaid with the same libraries and calls as the
// environment view (#192), which exports no component to share.

import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Drawer,
  IconButton,
  Toolbar,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import mermaid from "mermaid";
import ReactMarkdown from "react-markdown";
import { z } from "zod";

import { APIRequest } from "../../api/Request";
import { useOptionsStore } from "../../stores/optionsStore";
import { t } from "../i18n/t";

const labSheetValidator = z.object({ content: z.string() });

interface LabSheetDrawerProps {
  open: boolean;
  assignment: string;
  onClose: () => void;
}

export default function LabSheetDrawer({
  open,
  assignment,
  onClose,
}: LabSheetDrawerProps): JSX.Element {
  const { darkMode } = useOptionsStore();
  const [content, setContent] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  // loaded once per assignment, at the first opening
  useEffect(() => {
    if (!open || content !== null) return;
    let active = true;
    APIRequest(
      `/environment/${encodeURIComponent(assignment)}/assignment`,
      labSheetValidator,
    )
      .then((payload) => {
        if (!active) return;
        if (payload.success) setContent(payload.data.content);
        else setFailed(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [open, assignment, content]);

  // the Markdown is mounted again per colour mode (key below), so the
  // graphs are drawn fresh in the matching theme
  useEffect(() => {
    if (!open || content === null || !sheetRef.current) return;
    mermaid.initialize({ theme: darkMode ? "dark" : "default" });
    mermaid
      .run({
        nodes: sheetRef.current.querySelectorAll<HTMLElement>(
          "code.language-mermaid",
        ),
      })
      .catch((reason: unknown) => {
        console.log("DEBUG: Failed to render mermaid graphs\n", reason);
      });
  }, [open, content, darkMode]);

  return (
    <Drawer anchor="right" open={open} onClose={onClose}>
      <Box sx={{ width: { xs: "100vw", sm: 560 }, maxWidth: "100vw" }}>
        <Toolbar sx={{ justifyContent: "space-between" }}>
          <Typography variant="h6">{t("labSheet.title")}</Typography>
          <IconButton aria-label={t("common.close")} onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </Toolbar>
        {/* not the environment view's .myMarkdownContainer: that class
            sizes the sheet for the view's split layout */}
        <Box
          ref={sheetRef}
          sx={{
            px: 2,
            pb: 2,
            overflowWrap: "anywhere",
            "& pre": { overflowX: "auto" },
            "& img, & svg": { maxWidth: "100%" },
          }}
        >
          {failed && <Alert severity="error">{t("labSheet.loadFailed")}</Alert>}
          {content !== null && (
            <ReactMarkdown key={darkMode ? "dark" : "light"}>
              {content}
            </ReactMarkdown>
          )}
        </Box>
      </Box>
    </Drawer>
  );
}
