import { env } from "../config/env.ts";
import { notify, notifyMessage } from "../domain/notifications.ts";
import { db } from "../prisma/db.ts";

const titles: Record<string, string> = {
  "t-24h": "Corte a producción local en 24 horas",
  "t-1h": "Corte a producción local en 1 hora",
  start: "Corte a producción local iniciado",
  ready: "Corte local listo; falta cambiar el DNS",
  success: "Corte a producción local completado",
  fail: "Corte a producción local con errores",
};

const stage = (process.argv[2] ?? "").trim();
const detail = process.argv.slice(3).join(" ").trim();
const title = titles[stage];

if (!title) {
  console.error(`Etapa desconocida: ${stage || "(vacía)"}. Usa: ${Object.keys(titles).join(", ")}`);
  process.exit(2);
}

try {
  const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
  const channel = settings?.notifyChannel ?? env.notifyChannel;
  const message = notifyMessage(title, detail || `Instancia: ${env.instance}`);
  const result = await notify(message, channel);
  console.log(JSON.stringify({ stage, channel, result }));
} finally {
  await db.close();
}
