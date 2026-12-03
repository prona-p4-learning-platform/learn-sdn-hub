import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts after each test by itself only when the test
// runner exposes afterEach as a global; Vitest runs without globals here
afterEach(() => {
  cleanup();
});
