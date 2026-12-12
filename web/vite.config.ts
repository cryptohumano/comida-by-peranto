import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));

const pkg = JSON.parse(readFileSync(path.resolve(repo, "package.json"), "utf8")) as { version: string };
let commit = (process.env.APP_COMMIT ?? "").trim();
if (!commit) {
  try {
    commit = execSync("git rev-parse --short HEAD", { cwd: repo }).toString().trim();
  } catch {
    commit = "";
  }
}
const appVersion = `v${pkg.version}${commit ? ` · ${commit}` : ""}`;
const builtAt = new Date().toISOString();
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
  plugins: [
    react(),
    tailwindcss(),
    {
      // Vite no resuelve index.html de una carpeta de `public/` para `/landing/`.
      // Sin esto el navegador recibe la SPA y la landing se ve sin estilos.
      name: "landing-dev-route",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url) return next();
          const [pathname, search] = req.url.split("?");
          if (pathname === "/landing" || pathname === "/landing/") {
            req.url = `/landing/index.html${search ? `?${search}` : ""}`;
          }
          next();
        });
      },
    },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
  },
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
