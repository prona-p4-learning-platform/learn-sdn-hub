// The chat (Stage 3 Task 9, #107, #253): one list for both channels at the
// bottom left. While playing, new lines show for 10 s. The chat key (T) opens
// it with a line to type into; Tab switches between team and world, Enter
// sends and goes back to the game, Esc closes without sending. A refused line
// stays, with the reason. The world view frees the mouse while it is open and
// takes it again afterwards.

import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Box, Paper, TextField, Typography } from "@mui/material";
import {
  type ChatChannel,
  MAX_CHAT_LENGTH,
  chatText,
  codePointCount,
  sameKey,
} from "@learn-sdn-hub/automata-core";

import { codeText, t } from "../i18n/t";
import type { AnswerCode } from "../net/GameConnection";
import { CHAT_SHOWN_MS, type ChatLine, type ChatState } from "../world/chat";
import type { TeamState } from "../world/team";
import { useNow, useTeam } from "./useTeam";

const FADE_MS = 1_000; // after CHAT_SHOWN_MS

// on the panel, and light ones over the world
const CHANNEL_COLOURS: Record<ChatChannel, [string, string]> = {
  team: ["success.main", "#81c784"],
  world: ["primary.main", "#90caf9"],
};

interface ChatPanelProps {
  chat: ChatState;
  team: TeamState;
  open: boolean;
  chatKey: string; // the bound key, a KeyboardEvent.code
  enabled: boolean; // false while a dialog over the world takes the keys
  bottom?: number; // pixels, above a minimap in this corner
  onOpen: () => void;
  onSay: (channel: ChatChannel, text: string) => Promise<AnswerCode>;
  onClose: () => void;
}

// names and texts are isolated, so right-to-left ones keep the line's order
function Line({
  line,
  overWorld = false,
}: {
  line: ChatLine;
  overWorld?: boolean;
}): JSX.Element {
  const [onPanel, light] = CHANNEL_COLOURS[line.channel];
  return (
    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
      <Box component="span" sx={{ color: overWorld ? light : onPanel }}>
        [{t(`chat.channel.${line.channel}`)}]
      </Box>{" "}
      <Box component="bdi" sx={{ fontWeight: 600 }}>
        {line.from}
      </Box>
      {": "}
      <bdi>{line.text}</bdi>
    </Typography>
  );
}

export default function ChatPanel({
  chat,
  team,
  open,
  chatKey,
  enabled,
  bottom = 12,
  onOpen,
  onSay,
  onClose,
}: ChatPanelProps): JSX.Element | null {
  useSyncExternalStore(
    useCallback((listener) => chat.subscribe(listener), [chat]),
    () => chat.version,
  );
  useTeam(team);
  const fading = chat.recent(performance.now(), CHAT_SHOWN_MS + FADE_MS);
  const now = useNow(!open && fading.length > 0);

  useEffect(() => {
    if (!enabled || open) return;
    const keyDown = (event: KeyboardEvent) => {
      if (event.repeat || !sameKey(event.code, chatKey)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest("input, textarea, [contenteditable], .MuiDialog-root")
      ) {
        return;
      }
      event.preventDefault(); // or the key would be typed into the line
      onOpen();
    };
    window.addEventListener("keydown", keyDown);
    return () => window.removeEventListener("keydown", keyDown);
  }, [enabled, open, chatKey, onOpen]);

  const place = {
    position: "absolute",
    left: 12,
    // above the hotbar where the view is narrow
    bottom: { xs: Math.max(bottom, 140), lg: bottom },
    // beside the hotbar (540 px, in the middle) where there is room for both
    width: { xs: 360, lg: "min(360px, 50% - 294px)" },
    maxWidth: "calc(100% - 24px)",
  } as const;

  if (open) {
    return (
      <Paper sx={{ ...place, p: 1.5 }}>
        <OpenChat chat={chat} team={team} onSay={onSay} onClose={onClose} />
      </Paper>
    );
  }
  const shown = chat.recent(now, CHAT_SHOWN_MS + FADE_MS);
  if (shown.length === 0) return null;
  return (
    <Box
      role="log"
      aria-label={t("chat.title")}
      sx={{ ...place, pointerEvents: "none", color: "common.white" }}
    >
      {shown.map((line) => (
        <Box
          key={line.id}
          sx={{
            px: 1,
            py: 0.25,
            bgcolor: "rgba(0, 0, 0, 0.45)",
            transition: `opacity ${FADE_MS}ms`,
            opacity: now - line.at < CHAT_SHOWN_MS ? 1 : 0,
          }}
        >
          <Line line={line} overWorld />
        </Box>
      ))}
    </Box>
  );
}

function OpenChat({
  chat,
  team,
  onSay,
  onClose,
}: Pick<ChatPanelProps, "chat" | "team" | "onSay" | "onClose">): JSX.Element {
  const [typed, setTyped] = useState("");
  const [channel, setChannel] = useState(() =>
    chat.channel(team.view?.solo ?? true),
  );
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<AnswerCode | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { lines } = chat;

  // the newest line stays in view
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lines]);

  const text = chatText(typed);
  const count = codePointCount(typed.trim());
  const tooLong = text === null && count > MAX_CHAT_LENGTH;

  const send = () => {
    if (busy || tooLong) return;
    if (text === null) {
      onClose();
      return;
    }
    setBusy(true);
    void onSay(channel, text).then((code) => {
      setBusy(false);
      if (code === "ok") onClose();
      else setRefused(code);
    });
  };
  const keyDown = (event: ReactKeyboardEvent) => {
    // Enter ends the word an input method is composing
    if (event.nativeEvent.isComposing) return;
    if (event.code === "Tab") {
      event.preventDefault();
      const next = channel === "team" ? "world" : "team";
      chat.choose(next);
      setChannel(next);
      setRefused(null);
    } else if (event.code === "Enter" || event.code === "NumpadEnter") {
      event.preventDefault();
      send();
    } else if (event.code === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  const help = tooLong
    ? t("chat.tooLong", { count, max: MAX_CHAT_LENGTH })
    : refused !== null
      ? codeText(refused)
      : t("chat.help", {
          channel: t(`chat.channel.${channel === "team" ? "world" : "team"}`),
        });
  return (
    <>
      <Box
        ref={listRef}
        role="log"
        aria-label={t("chat.title")}
        sx={{ maxHeight: 240, overflowY: "auto", mb: 1.5 }}
      >
        {lines.map((line) => (
          <Line key={line.id} line={line} />
        ))}
      </Box>
      <TextField
        autoFocus
        fullWidth
        size="small"
        id="automata-chat-line"
        autoComplete="off"
        label={t(`chat.to.${channel}`)}
        value={typed}
        error={tooLong || refused !== null}
        helperText={help}
        onChange={(event) => {
          setTyped(event.target.value);
          setRefused(null);
        }}
        onKeyDown={keyDown}
      />
    </>
  );
}
