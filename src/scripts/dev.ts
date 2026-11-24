import { execFileSync, execSync, spawn } from "node:child_process";
import { env } from "../config/env.ts";

const apiPort = env.port;

/** Libera el puerto de la API para que `tsx watch` no falle con EADDRINUSE y Vite no proxyee un proceso viejo. */
function freeApiPort(port: number) {
  try {
    execSync(`fuser -k ${port}/tcp`, { stdio: "ignore" });
  } catch {
    // nadie escuchando
  }
}

freeApiPort(apiPort);

// Asegura que Postgres de desarrollo esté levantado antes de conectar.
execFileSync("docker", ["compose", "up", "-d", "postgres"], { stdio: "inherit" });

// Mantiene el esquema de desarrollo alineado con el contrato antes de arrancar API y Vite.
execFileSync(
  "npx",
  ["prisma", "db", "migrate", "--db", env.databaseUrl],
  { stdio: "inherit" },
);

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
