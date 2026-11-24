import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { env } from "../config/env.ts";
import { db } from "../prisma/db.ts";
import { notify, notifyMessage } from "../domain/notifications.ts";

function currentTime(timeZone: string): { minutes: number; date: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    date: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

function closeMinutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

async function newestBackupAgeMinutes(): Promise<number | null> {
  try {
    const files = await readdir(env.backupDir);
    const dumps = files.filter((name) => name.startsWith("el-irlandes-prod-") && name.endsWith(".dump"));
    if (!dumps.length) return null;
    let newest = 0;
    for (const name of dumps) {
      const info = await stat(path.join(env.backupDir, name));
      newest = Math.max(newest, info.mtimeMs);
    }
    return Math.round((Date.now() - newest) / 60_000);
  } catch {
    return null;
  }
}

const settings = await db.orm.public.ShopSettings.where({ id: "shop" }).first();
if (!settings) {
  console.error("No hay ShopSettings; ejecuta la API una vez para crearla.");
  await db.close();
  process.exit(1);
}

const now = currentTime(settings.timeZone);
const closeAt = closeMinutes(settings.closeTime);
const afterClose = now.minutes >= closeAt;
const oneHour = 60 * 60 * 1000;
const messages: string[] = [];

if (settings.notifyOpenShift && afterClose) {
  const shifts = await db.orm.public.CashShift.where({ status: "OPEN" }).all();
  const stale = settings.lastOpenShiftNotice ? Date.now() - settings.lastOpenShiftNotice.getTime() > oneHour : true;
  if (stale) for (const shift of shifts) {
    const cashier = await db.orm.public.Actor.where({ id: shift.cashierId }).first();
    const sales = await db.orm.public.Sale.where({ shiftId: shift.id }).all();
    const paid = sales.filter((sale) => sale.status === "PAID");
    const total = paid.reduce((sum, sale) => sum + sale.totalCents, 0);
    const opened = new Intl.DateTimeFormat("es-MX", {
      timeZone: settings.timeZone,
      dateStyle: "short",
      timeStyle: "short",
    }).format(shift.openedAt);
    const hours = Math.round((Date.now() - shift.openedAt.getTime()) / oneHour);
    messages.push(
      notifyMessage(
        "Turno abierto después del cierre",
        `Cajero: ${cashier?.displayName ?? "—"}\nApertura: ${opened}\nVentas: ${paid.length}\nTotal: $${(total / 100).toFixed(2)}\nAbierto desde hace ${hours} h\nHora de cierre configurada: ${settings.closeTime}`,
      ),
    );
  }
  if (shifts.length && stale) {
    await db.orm.public.ShopSettings.where({ id: "shop" }).update({ lastOpenShiftNotice: new Date() });
  }
}

const age = await newestBackupAgeMinutes();
const backupStale = age !== null && age > 30 && now.minutes >= 8 * 60 && now.minutes <= 22 * 60;
if (backupStale && (!settings.lastBackupNotice || Date.now() - settings.lastBackupNotice.getTime() > oneHour)) {
  messages.push(notifyMessage("Respaldo atrasado", `El último dump tiene ${age} minutos.`));
  await db.orm.public.ShopSettings.where({ id: "shop" }).update({ lastBackupNotice: new Date() });
}

for (const message of messages) {
  const result = await notify(message, settings.notifyChannel);
  console.log("aviso enviado", result);
}

await db.close();
