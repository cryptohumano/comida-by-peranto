import { execFileSync, execSync, spawn } from "node:child_process";
import { connect } from "node:net";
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

function containerRunning(): boolean | null {
  try {
    const state = execFileSync(
      "docker",
      ["inspect", "-f", "{{.State.Running}}", "el-irlandes-postgres"],
      { stdio: ["ignore", "pipe", "ignore"] },
    )
      .toString()
      .trim();
    return state === "true";
  } catch {
    return null;
  }
}

function ensurePostgresContainer() {
  const running = containerRunning();
  if (running === true) return;
  if (running === false) {
    execFileSync("docker", ["start", "el-irlandes-postgres"], { stdio: "inherit" });
    return;
  }
  execFileSync("docker", ["compose", "up", "-d", "postgres"], { stdio: "inherit" });
}

async function waitForPort(host: string, port: number): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const open = await new Promise<boolean>((resolve) => {
      const socket = connect({ host, port });
      socket.setTimeout(1000);
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
      socket.once("timeout", () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (open) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Postgres no respondió en ${host}:${port}`);
}

const dbUrl = new URL(env.databaseUrl);
ensurePostgresContainer();
await waitForPort(dbUrl.hostname, Number(dbUrl.port || 5432));

// Mantiene el esquema de desarrollo alineado con el contrato antes de arrancar API y Vite.
execFileSync(
  "npx",
  ["prisma", "db", "migrate", "--db", env.databaseUrl],
  { stdio: "inherit" },
);

// La API primero: Vite proxea /api y debe encontrarla ya escuchando.
const api = spawn("npx", ["tsx", "watch", "src/server/index.ts"], { stdio: "inherit" });
await waitForPort("127.0.0.1", apiPort);

const web = spawn("npx", ["vite", "--config", "web/vite.config.ts", "--host", "0.0.0.0"], { stdio: "inherit" });
const children = [api, web];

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
