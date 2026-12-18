import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { monacoAliases } from "./vite.config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: monacoAliases,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
});
