import { parentPort } from "node:worker_threads";
import { AUTOMATA_PROTOCOL_VERSION } from "@learn-sdn-hub/automata-core";

parentPort?.postMessage({ protocolVersion: AUTOMATA_PROTOCOL_VERSION });
