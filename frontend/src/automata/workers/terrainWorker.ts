// A terrain worker (spec section 10, review B7): generates and meshes the
// chunks and regions the main thread asks for. In development builds it
// runs the generation self-test at startup and reports any mismatch
// (Stage 2 review focus: server/client agreement).

import { TerrainHandler } from "./handler";
import type { FromTerrainWorker, ToTerrainWorker } from "./messages";

interface WorkerScope {
  postMessage(message: FromTerrainWorker, transfer?: Transferable[]): void;
  addEventListener(
    type: "message",
    listener: (event: MessageEvent<ToTerrainWorker>) => void,
  ): void;
}

const scope = self as unknown as WorkerScope;
const handler = new TerrainHandler();

scope.addEventListener("message", (event) => {
  const message = event.data;
  if (message.op === "init") {
    const selfTest = handler.init(message);
    for (const mismatch of selfTest) {
      console.error(`[automata] terrain self-test: ${mismatch}`);
    }
    scope.postMessage({ op: "ready", selfTest });
    return;
  }
  try {
    const { reply, transfer } = handler.handle(message);
    scope.postMessage({ id: message.id, ...reply }, transfer);
  } catch (error) {
    scope.postMessage({ op: "error", id: message.id, message: String(error) });
  }
});
