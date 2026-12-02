import { MessageChannel } from "node:worker_threads";

import type { WorkerLike } from "../../../src/WorkerPool";
import type { FromWorker, ToWorker } from "../../../src/worker/messages";
import { WorldWorker } from "../../../src/worker/worldWorker";
import type { Store } from "../../../src/store/Store";

// World workers in the test's own thread. A MessageChannel connects them, so
// messages stay asynchronous and structured-cloned as with real threads, and
// the world runtimes' timers follow jest's fake timers.
export function inProcessWorkers(store: Store): {
  spawn: () => WorkerLike;
  crash: (index: number) => void;
  terminateAll: () => void;
} {
  const spawned: { terminate: () => void; exit: (code: number) => void }[] = [];

  const spawn = (): WorkerLike => {
    const { port1, port2 } = new MessageChannel();
    const worker = new WorldWorker(
      {
        postMessage: (message: FromWorker, transfer?: ArrayBuffer[]) =>
          port2.postMessage(message, transfer),
      },
      store,
    );
    port2.on("message", (message: ToWorker) => worker.handle(message));

    const terminate = (): void => {
      worker.stop();
      port1.close();
      port2.close();
    };
    let exitListener: (code: number) => void = () => {};
    spawned.push({
      terminate,
      exit: (code) => {
        terminate();
        exitListener(code);
      },
    });

    return {
      post: (message, transfer) => port1.postMessage(message, transfer),
      onMessage: (listener) => port1.on("message", listener),
      onExit: (listener) => (exitListener = listener),
      terminate: () => {
        terminate();
        return Promise.resolve();
      },
    };
  };

  return {
    spawn,
    // the index-th spawned worker dies, as a thread would on an uncaught error
    crash: (index) => spawned[index].exit(1),
    terminateAll: () => {
      for (const { terminate } of spawned) terminate();
    },
  };
}
