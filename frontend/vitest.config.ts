import { defineConfig, mergeConfig } from "vitest/config";

import viteConfig from "./vite.config";

// component and logic tests (#172); jsdom has no canvas and no WebGPU, so
// the renderer stays out of every test (spec section 20)
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      include: ["src/**/*.test.{ts,tsx}"],
      setupFiles: ["./src/test/setup.ts"],
      restoreMocks: true,
    },
  }),
);
