import { MemoryStore } from "../../../src/store/MemoryStore";
import { describeEntityReload } from "../../entityReload";

describeEntityReload(() => Promise.resolve(new MemoryStore()), "w1");
