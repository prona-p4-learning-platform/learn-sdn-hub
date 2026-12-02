import http from "node:http";
import type net from "node:net";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import WebSocket from "ws";
import { type Message, decodeMessage } from "@learn-sdn-hub/automata-core";

export interface Frame {
  data: Buffer;
  isBinary: boolean;
}

export interface Closed {
  code: number;
  reason: string;
}

type MessageOf<T extends Message["type"]> = Extract<Message, { type: T }>;

export function toBuffer(data: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// an HTTP server on a free loopback port whose sockets the test can destroy
export async function listen(
  server: http.Server,
): Promise<{ port: number; sockets: Set<net.Socket> }> {
  const sockets = new Set<net.Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: (server.address() as AddressInfo).port, sockets };
}

// one end of a WebSocket as the test sees it: received frames and the close.
// A waiting next() ends when the socket closes, so afterEach can always
// release a test that waits for a frame that never comes.
export class Peer {
  readonly frames: Frame[] = [];
  readonly closed: Promise<Closed>;
  private cursor = 0;
  private ended = false;
  private waiters: (() => void)[] = [];

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data, isBinary) => {
      this.frames.push({ data: toBuffer(data), isBinary });
      this.wake();
    });
    socket.on("error", () => {}); // every error ends in "close"
    this.closed = new Promise((resolve) => {
      socket.on("close", (code, reason) => {
        this.ended = true;
        this.wake();
        resolve({ code, reason: reason.toString() });
      });
    });
  }

  async next(): Promise<Frame> {
    while (this.frames.length <= this.cursor) {
      if (this.ended) throw new Error("closed while waiting for a frame");
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    return this.frames[this.cursor++];
  }

  async nextMessage(): Promise<Message> {
    const frame = await this.next();
    if (!frame.isBinary) throw new Error("expected a binary frame");
    return decodeMessage(frame.data);
  }

  // the next message of this type, skipping others (e.g. PlayerStates)
  async nextOf<T extends Message["type"]>(type: T): Promise<MessageOf<T>> {
    for (;;) {
      const message = await this.nextMessage();
      if (message.type === type) return message as MessageOf<T>;
    }
  }

  // every message received so far, decoded
  messages(): Message[] {
    return this.frames.map((frame) => decodeMessage(frame.data));
  }

  // bytes go as a binary frame, a string as a text frame
  send(frame: Uint8Array | string): void {
    this.socket.send(frame);
  }

  private wake(): void {
    for (const resolve of this.waiters.splice(0)) resolve();
  }
}
