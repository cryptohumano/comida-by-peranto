import { execSync, spawn } from "node:child_process";

const apiPort = Number(process.env.PORT ?? 8787);

/** Libera el puerto de la API para que `tsx watch` no falle con EADDRINUSE y Vite no proxyee un proceso viejo. */
function freeApiPort(port: number) {
  try {
    execSync(`fuser -k ${port}/tcp`, { stdio: "ignore" });
  } catch {
    // nadie escuchando
  }
}

freeApiPort(apiPort);

const children = [
  spawn("npx", ["tsx", "watch", "src/server/index.ts"], { stdio: "inherit" }),
  spawn("npx", ["vite", "--config", "web/vite.config.ts", "--host", "0.0.0.0"], { stdio: "inherit" }),
];

function shutdown() {
  for (const child of children) child.kill("SIGTERM");
}

process.on("SIGINT", () => {
  shutdown();
  process.exit(0);
});
process.on("SIGTERM", shutdown);

await Promise.race(
  children.map(
    (child) =>
      new Promise((resolve) => {
        child.on("exit", resolve);
      }),
  ),
);
shutdown();
