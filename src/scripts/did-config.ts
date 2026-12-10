import "../config/env.ts";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDidConfigurationForOrigin } from "@peranto/sdk";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

const key = (process.env.PERANTO_SERVICE_KEY?.trim() || generatePrivateKey()) as Hex;
const publicOrigin = process.env.PUBLIC_ORIGIN?.trim().replace(/\/$/, "");
const extra = (process.env.LINK_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);
// El origen público va primero: algunos clientes solo revisan la primera credencial.
const origins = [...new Set([
  ...(publicOrigin ? [publicOrigin] : []),
  ...extra,
  "https://comida.peranto.app",
  "https://web-production-cc986.up.railway.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
])];
const made = await Promise.all(
  origins.map((origin) =>
    createDidConfigurationForOrigin({
      issuerPrivateKey: key,
      network: "paseo",
      origin,
    }),
  ),
);

const document = {
  ...made[0].didConfiguration,
  linked_dids: made.flatMap((entry) => entry.didConfiguration.linked_dids),
};
const root = fileURLToPath(new URL("../..", import.meta.url));
const configured = process.env.DID_CONFIG_OUT?.trim();
const file = configured
  ? isAbsolute(configured)
    ? configured
    : join(root, configured)
  : join(root, "well-known", "did-configuration.json");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`);

if (!process.env.PERANTO_SERVICE_KEY?.trim()) {
  const did = made[0].issued.issuerDid;
  appendFileSync(
    join(root, ".env"),
    `\nPERANTO_SERVICE_KEY=${key}\nPERANTO_SERVICE_DID=${did}\n`,
  );
  console.log("Llave de servicio escrita en .env");
  console.log(did);
} else {
  console.log(made[0].issued.issuerDid);
}
console.log(file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file);
console.log(privateKeyToAccount(key).address);
