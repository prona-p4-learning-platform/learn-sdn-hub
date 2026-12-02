import { MemoryStore } from "../../src/store/MemoryStore";
import { describeStoreContract } from "../storeContract";

// the store without MONGODB_URL (spec section 8.4): development and tests
describe("MemoryStore", () => {
  describeStoreContract(() => Promise.resolve(new MemoryStore()));
});
