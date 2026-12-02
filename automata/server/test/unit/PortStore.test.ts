import { MessageChannel, type MessagePort } from "node:worker_threads";

import { MemoryStore } from "../../src/store/MemoryStore";
import { PortStore, serveStore } from "../../src/store/PortStore";
import { describeStoreContract } from "../storeContract";

// without MongoDB, workers reach the main thread's MemoryStore over a port;
// every Store method must cross it

let ports: MessagePort[] = [];

afterEach(() => {
  for (const port of ports) port.close();
  ports = [];
});

describe("PortStore", () => {
  describeStoreContract(() => {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    serveStore(port1, new MemoryStore());
    return Promise.resolve(new PortStore(port2));
  });
});
