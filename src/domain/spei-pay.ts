import { formatClabe } from "./clabe.ts";

export function speiPayPath(totalCents?: number) {
  if (totalCents != null && totalCents > 0) return `/spei?m=${totalCents}`;
  return "/spei";
}

export function pesosLabel(cents: number) {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Página móvil al escanear el QR: copiar CLABE (la cámara no puede pegar sola). */
export function speiPayHtml(input: {
  place: string;
  beneficiary: string;
  clabe: string;
  totalCents: number | null;
}) {
  const clabeFormatted = formatClabe(input.clabe);
  const amountBlock =
    input.totalCents != null && input.totalCents > 0
      ? `<p class="amount">${esc(pesosLabel(input.totalCents))}</p><p class="hint">Transfiere este monto (o el acordado con el local).</p>`
      : "";
  const beneficiary = input.beneficiary
    ? `<p class="row"><span class="lbl">Titular</span> ${esc(input.beneficiary)}</p>`
    : "";
  const clabeJson = JSON.stringify(input.clabe);
  return `<!DOCTYPE html>
<html lang="es-MX">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Transferencia · ${esc(input.place)}</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 1.25rem; background: #f6f1e6; color: #143126; }
    h1 { font-size: 1.35rem; margin: 0 0 0.25rem; }
    .amount { font-size: 2rem; font-weight: 700; color: #C4622D; margin: 0.75rem 0 0; }
    .hint { font-size: 0.85rem; opacity: 0.75; margin: 0.25rem 0 1rem; }
    .row { font-size: 0.95rem; margin: 0.35rem 0; }
    .lbl { opacity: 0.55; }
    input { width: 100%; box-sizing: border-box; font-family: ui-monospace, monospace; font-size: 1.05rem;
      letter-spacing: 0.04em; padding: 0.75rem; border-radius: 0.75rem; border: 1px solid #ccc; margin-top: 0.5rem; }
    button { width: 100%; margin-top: 0.75rem; padding: 0.9rem; font-size: 1.05rem; border: 0; border-radius: 0.75rem;
      background: #143126; color: #f6f1e6; }
    button.ok { background: #2d6a4f; }
    ol { font-size: 0.9rem; line-height: 1.45; padding-left: 1.2rem; opacity: 0.85; }
    #note { text-align: center; font-size: 0.85rem; margin-top: 0.5rem; min-height: 1.2rem; }
  </style>
</head>
<body>
  <h1>${esc(input.place)}</h1>
  <p class="hint">SPEI · CLABE interbancaria</p>
  ${amountBlock}
  ${beneficiary}
  <label class="row lbl" for="clabe">CLABE</label>
  <input id="clabe" readonly value="${esc(clabeFormatted)}" onclick="this.select()" />
  <button type="button" id="copy">Copiar CLABE</button>
  <p id="note"></p>
  <ol>
    <li>Pulsa <strong>Copiar CLABE</strong>.</li>
    <li>Abre la app de tu banco → Transferir / SPEI.</li>
    <li>Pega la CLABE y confirma el pago.</li>
  </ol>
  <script>
    const raw = ${clabeJson};
  const input = document.getElementById("clabe");
  const note = document.getElementById("note");
  document.getElementById("copy").addEventListener("click", async function () {
    input.select();
    try {
      await navigator.clipboard.writeText(raw);
      note.textContent = "CLABE copiada. Pégala en tu banco.";
      this.classList.add("ok");
      this.textContent = "Copiado";
    } catch {
      note.textContent = "Mantén pulsado el número de arriba y elige Copiar.";
    }
  });
  </script>
</body>
</html>`;
}
