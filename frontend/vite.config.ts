import { defineConfig, type Alias } from "vite";
import react from "@vitejs/plugin-react";

// Shared with vitest.config.ts so tests resolve modules the same way.
export const monacoAliases: Alias[] = [
  {
    // y-monaco 0.1.6 imports "monaco-editor/esm/vs/editor/editor.api.js".
    // Since monaco-editor 0.56 the package "exports" map ("./*" -> "./esm/vs/*.js")
    // resolves that specifier to the non-existent esm/vs/esm/vs/editor/editor.api.js.
    // The same file is now exported as "monaco-editor/editor/editor.api.js".
    //
    // !!! TODO: Remove once y-monaco is fixed upstream.
    find: /^monaco-editor\/esm\/vs\/editor\/editor\.api\.js$/,
    replacement: "monaco-editor/editor/editor.api.js",
  },
];

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ["monaco-editor", "vscode"],
    alias: monacoAliases,
  },
  optimizeDeps: {
    needsInterop: [
      "monaco-editor/esm/vs/editor/standalone/browser/accessibilityHelp/accessibilityHelp.js",
      "monaco-editor/esm/vs/editor/standalone/browser/inspectTokens/inspectTokens.js",
    ],
  },
  build: {
    outDir: "build",
    rollupOptions: {
      output: {
        manualChunks: {
          monaco: ["monaco-editor"],
        },
      },
    },
  },
  server: {
    port: 3000,
    open: true,
    proxy: {
      "^/api/.*": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      "^/ws/.*": {
        target: "ws://localhost:3001",
        ws: true,
      },
    },
  },
});
