import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.ts";

type HealthState = {
  status: "ok" | "down" | "public_down";
  since: string;
  failures: number;
  alerted?: boolean;
};

const statePath = path.join(process.cwd(), "_local", "health-watch-state.json");
const localUrl = `http://127.0.0.1:${env.port}/api/ready`;
const publicOrigin = (env.publicOrigin || "https://comida.peranto.app").replace(/\/$/, "");
const publicUrl = `${publicOrigin}/api/ready`;

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000), cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  }
}

async function sendTelegram(text: string): Promise<void> {
  const token = env.telegramBotToken;
  const chatId = env.telegramChatId;
  if (!token || !chatId) {
    console.warn("health-watch: Telegram no está configurado");
    return;
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error("health-watch: Telegram respondió", response.status);
  } catch (error) {
    console.error("health-watch: no se pudo enviar el aviso", error);
  }
}

function when(date = new Date()): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function minutesSince(iso: string): number {
  const start = Date.parse(iso);
  return Number.isFinite(start) ? Math.max(0, Math.round((Date.now() - start) / 60_000)) : 0;
}

async function readState(): Promise<HealthState | null> {
  try {
    return JSON.parse(await readFile(statePath, "utf8")) as HealthState;
  } catch {
    return null;
  }
}

async function main() {
  const [localOk, publicOk] = await Promise.all([reachable(localUrl), reachable(publicUrl)]);
  const status: HealthState["status"] = !localOk ? "down" : !publicOk ? "public_down" : "ok";
  const previous = await readState();
  const now = new Date();

  if (status === "ok") {
    if (previous && previous.status !== "ok" && previous.alerted) {
      const minutes = minutesSince(previous.since);
      await sendTelegram(
        `✅ <b>Producción restablecida</b>\n${when(now)}\nEstuvo con problemas ${minutes} min.`,
      );
    }
    await mkdir(path.dirname(statePath), { recursive: true });
    await writeFile(
      statePath,
      JSON.stringify({ status, since: now.toISOString(), failures: 0, alerted: false } satisfies HealthState),
    );
    console.log("health-watch: ok");
    return;
  }

  const same = previous?.status === status;
  const failures = same ? (previous?.failures ?? 0) + 1 : 1;
  const since = same && previous ? previous.since : now.toISOString();
  const alreadyAlerted = same ? Boolean(previous?.alerted) : false;
  if (failures >= 2 && !alreadyAlerted) {
    if (status === "down") {
      await sendTelegram(
        `🚨 <b>Producción caída</b>\n${when(now)}\nLa app local no responde en ${localUrl}.\nRevisa el contenedor, la base y el servidor.`,
      );
    } else {
      await sendTelegram(
        `⚠️ <b>Sitio público caído</b>\n${when(now)}\nLa app local responde, pero ${publicOrigin} no.\nRevisa el túnel de Cloudflare y la red.`,
      );
    }
  }
  await mkdir(path.dirname(statePath), { recursive: true });
  await writeFile(
    statePath,
    JSON.stringify({ status, since, failures, alerted: alreadyAlerted || failures >= 2 } satisfies HealthState),
  );
  console.log(`health-watch: ${status} (${failures})`);
}

await main();
