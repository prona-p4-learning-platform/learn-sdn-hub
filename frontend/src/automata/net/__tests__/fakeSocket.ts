import {
  type Message,
  decodeMessage,
  encodeMessage,
} from "@learn-sdn-hub/automata-core";

import type { SocketLike } from "../GameConnection";

// A WebSocket stand-in for GameConnection tests: the test plays the server
// (backend proxy plus world server) and drives open, frames and close.
export class FakeSocket implements SocketLike {
  static instances: FakeSocket[] = [];

  static latest(): FakeSocket {
    const socket = FakeSocket.instances.at(-1);
    if (!socket) throw new Error("no socket was created");
    return socket;
  }

  readyState = 0; // CONNECTING
  binaryType: BinaryType = "blob";
  readonly sent: (string | Uint8Array)[] = [];
  closedWith: number | undefined;

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }

  send(data: string | ArrayBufferLike | ArrayBufferView): void {
    if (this.readyState !== 1) throw new Error("send on a socket not open");
    if (typeof data === "string") {
      this.sent.push(data);
    } else if (ArrayBuffer.isView(data)) {
      this.sent.push(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice(),
      );
    } else {
      this.sent.push(new Uint8Array(data).slice());
    }
  }

  // the client closes; the close event follows as in a browser
  close(code?: number): void {
    if (this.readyState >= 2) return;
    this.closedWith = code ?? 1005;
    this.serverClose(code ?? 1005);
  }

  // --- the test's side -------------------------------------------------------

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }

  receive(message: Message): void {
    this.receiveBytes(encodeMessage(message));
  }

  receiveBytes(bytes: Uint8Array): void {
    const data = bytes.slice().buffer;
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  receiveText(text: string): void {
    this.onmessage?.(new MessageEvent("message", { data: text }));
  }

  serverClose(code: number): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close", { code }));
  }

  // the messages the client sent after the auth text frame
  messages(): Message[] {
    return this.sent
      .filter((frame): frame is Uint8Array => typeof frame !== "string")
      .map((frame) => decodeMessage(frame));
  }

  lastMessage(): Message {
    const message = this.messages().at(-1);
    if (!message) throw new Error("the client sent no message");
    return message;
  }
}
