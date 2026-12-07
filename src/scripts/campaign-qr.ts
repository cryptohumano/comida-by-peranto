import { mkdir } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";

/** QR para imprimir en la colonia. Uso: npm run campaign:qr -- [url] [archivo] */
const url = process.argv[2]?.trim() || "https://comida.peranto.app/?cmp=qr-colonia";
if (!/^https:\/\//.test(url)) throw new Error("La URL del QR debe usar https:// (la geolocalización lo exige)");

const output = process.argv[3]?.trim() || path.resolve("_local/marketing/qr-menu.png");
await mkdir(path.dirname(output), { recursive: true });
await QRCode.toFile(output, url, {
  errorCorrectionLevel: "M",
  margin: 2,
  width: 1200,
  color: { dark: "#134e3fff", light: "#ffffffff" },
});
console.log(`QR generado para ${url}`);
console.log(`Archivo: ${output}`);
