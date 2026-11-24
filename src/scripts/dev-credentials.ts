import { env } from "../config/env.ts";
import { db } from "../prisma/db.ts";
import { hashPassword } from "../domain/password.ts";

if (env.isProduction) {
  throw new Error("Este script solo corre en desarrollo");
}

const password = process.env.DEV_PASSWORD ?? process.env.SEED_PASSWORD;
if (!password || password.length < 12) {
  throw new Error("DEV_PASSWORD o SEED_PASSWORD debe tener al menos 12 caracteres");
}

const passwordHash = await hashPassword(password);
const actors = await db.orm.public.Actor.all();
const staff = actors.filter((actor) => actor.role !== "CLIENTE");

for (const actor of staff) {
  await db.orm.public.Actor.where({ id: actor.id }).update({
    passwordHash,
    passwordChangedAt: new Date(),
    mustChangePassword: false,
    status: "ACTIVE",
  });
}

console.log("Credenciales de desarrollo actualizadas para:");
for (const actor of staff) console.log(`  ${actor.email ?? actor.displayName} (${actor.role})`);
console.log("Uso: la contraseña definida en DEV_PASSWORD o SEED_PASSWORD de .env");

await db.close();
