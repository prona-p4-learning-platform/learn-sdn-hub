import type { ChatChannel, ChatMessage } from "@learn-sdn-hub/automata-core";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { codeText, t } from "../../i18n/t";
import type { AnswerCode } from "../../net/GameConnection";
import { ChatState } from "../../world/chat";
import ChatPanel from "../ChatPanel";
import { teamState } from "./fakeTeam";

// the chat window (Stage 3 Task 9, #107, #113, #253)

const message = (rest: Partial<ChatMessage> = {}): ChatMessage => ({
  type: "ChatMessage",
  channel: "world",
  from: "Zoë",
  text: "Hallo",
  agoMs: 0,
  ...rest,
});

function renderPanel(
  options: { solo?: boolean; enabled?: boolean; answer?: AnswerCode } = {},
) {
  const { solo = false, enabled = true, answer = "ok" } = options;
  const chat = new ChatState();
  const team = teamState({ solo });
  const onSay = vi.fn((_channel: ChatChannel, _text: string) =>
    Promise.resolve(answer),
  );
  const onClose = vi.fn();
  function Panel() {
    const [open, setOpen] = useState(false);
    return (
      <ChatPanel
        chat={chat}
        team={team}
        open={open}
        chatKey="KeyT"
        enabled={enabled}
        onOpen={() => setOpen(true)}
        onSay={onSay}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
      />
    );
  }
  render(<Panel />);
  const receive = (rest: Partial<ChatMessage>) =>
    act(() => chat.receive(message(rest), performance.now()));
  return { chat, onSay, onClose, receive };
}

const pressT = () => fireEvent.keyDown(window, { code: "KeyT", key: "t" });
const input = (): HTMLInputElement => screen.getByRole("textbox");
const type = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const press = (code: string) => fireEvent.keyDown(input(), { code, key: code });

afterEach(() => vi.useRealTimers());

describe("ChatPanel", () => {
  it("opens with T, sends with Enter and closes", async () => {
    const { onSay, onClose } = renderPanel();
    expect(screen.queryByRole("textbox")).toBeNull();
    // the T that opens it is not typed
    expect(pressT()).toBe(false);
    expect(document.activeElement).toBe(input());
    type("  Kupfer   ist alle ");
    press("Enter");
    expect(onSay).toHaveBeenCalledWith("team", "Kupfer ist alle");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("textbox")).toBeNull();
    // and starts empty the next time
    pressT();
    expect(input().value).toBe("");
  });

  it("stays shut while a dialog takes the keys, or while typing elsewhere", () => {
    renderPanel({ enabled: false });
    pressT();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("switches the channel with Tab and keeps the choice", async () => {
    const { onSay } = renderPanel();
    pressT();
    expect(screen.getByLabelText(t("chat.to.team"))).toBe(input());
    expect(press("Tab")).toBe(false); // the focus stays
    expect(screen.getByLabelText(t("chat.to.world"))).toBe(input());
    type("Hallo");
    press("Enter");
    expect(onSay).toHaveBeenCalledWith("world", "Hallo");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    pressT();
    expect(screen.getByLabelText(t("chat.to.world"))).toBe(input());
  });

  it("starts with the world for a player on their own", () => {
    renderPanel({ solo: true });
    pressT();
    expect(screen.getByLabelText(t("chat.to.world"))).toBeTruthy();
  });

  it("closes with Esc, or with Enter on an empty line, without sending", () => {
    const { onSay, onClose } = renderPanel();
    pressT();
    type("doch nicht");
    press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    pressT();
    type("   ");
    press("Enter");
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSay).not.toHaveBeenCalled();
  });

  it.each<AnswerCode>(["chat.muted", "chat.off", "rate.limited"])(
    "says %s and keeps the text",
    async (answer) => {
      const { onClose } = renderPanel({ answer });
      pressT();
      type("Hallo");
      press("Enter");
      expect(await screen.findByText(codeText(answer))).toBeTruthy();
      expect(input().value).toBe("Hallo");
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it("does not send a line that is too long, and says so", () => {
    const { onSay } = renderPanel();
    pressT();
    type("x".repeat(201));
    expect(
      screen.getByText(t("chat.tooLong", { count: 201, max: 200 })),
    ).toBeTruthy();
    press("Enter");
    expect(onSay).not.toHaveBeenCalled();
  });

  it("names the channel and the sender of every line", () => {
    const { receive } = renderPanel();
    receive({});
    receive({ channel: "team", from: "Bob", text: "Moin <b>du</b>" });
    pressT();
    expect(
      [...screen.getByRole("log").children].map((line) => line.textContent),
    ).toEqual([
      `[${t("chat.channel.world")}] Zoë: Hallo`,
      `[${t("chat.channel.team")}] Bob: Moin <b>du</b>`,
    ]);
  });

  it("shows new lines for 10 s while playing, and all of them when open", () => {
    vi.useFakeTimers();
    const { receive } = renderPanel();
    receive({ text: "von vorhin", agoMs: 60_000 });
    expect(screen.queryByText("von vorhin")).toBeNull();
    receive({ text: "eben" });
    expect(screen.getByText("eben")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    expect(screen.queryByText("eben")).toBeNull();
    pressT();
    expect(screen.getByText("von vorhin")).toBeTruthy();
    expect(screen.getByText("eben")).toBeTruthy();
  });
});
