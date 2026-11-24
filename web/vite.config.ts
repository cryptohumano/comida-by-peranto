import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
// Vite debe resolver el entry TypeScript (ESM). dist/browser.js es CJS y rompe exports como SCHEMA_KEYS.
const sdkCandidates = [
  path.resolve(repo, "node_modules/@peranto/sdk/src/browser.ts"),
  path.resolve(repo, "vendor/peranto-sdk/src/browser.ts"),
  path.resolve(repo, "../dids-vc-ecotesting/packages/sdk/src/browser.ts"),
];
const sdkBrowser = sdkCandidates.find((entry) => existsSync(entry)) ?? sdkCandidates[0];
const sdkRoot = sdkBrowser.replace(/[/\\]src[/\\]browser\.ts$/, "");

export default defineConfig({
  root,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@peranto/sdk": sdkBrowser,
    },
  },
  optimizeDeps: {
    include: ["react", "react-dom/client", "react-router-dom", "react/jsx-dev-runtime"],
  },
  server: {
    port: 5173,
    fs: { allow: [root, repo, sdkRoot] },
    watch: {
      ignored: [path.resolve(repo, "vendor/**")],
    },
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/.well-known": "http://127.0.0.1:8787",
      "/spei": "http://127.0.0.1:8787",
    },
  },
});
