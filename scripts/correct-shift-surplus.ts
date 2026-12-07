// Corrección puntual del turno del 26-nov-2026: se declaró un fondo de $220.00
// cuando el efectivo real en caja era $967.00. Al cerrar se contabilizó un
// sobrante falso de $747.00 que entró como ingreso en el reporte de ganancias.
//
// Uso:
//   npx tsx scripts/correct-shift-surplus.ts            # solo verifica (dry-run)
//   npx tsx scripts/correct-shift-surplus.ts --apply    # aplica la corrección
//
// La reversión se fecha con la misma fecha del asiento original para que el
// periodo del 26-nov-2026 quede corregido, no el día de la corrección.
import { db } from "../src/prisma/db.ts";
import { audit } from "../src/domain/ops.ts";
import { postJournal, trialBalance } from "../src/domain/ledger.ts";

const SHIFT_ID = "01a2194b-acb7-7148-b38b-a688206d8222";
const ORIGINAL_ID = "01a21a33-92f7-761c-bab0-97b7598fc26e";
const ADMIN_ID = "01a1be8d-59a7-71df-a936-dad3c0856af9";
const AMOUNT_CENTS = 74_700;
const DECLARED_FLOAT_CENTS = 22_000;
const ACTUAL_FLOAT_CENTS = 96_700;
const EXPECTED_CENTS = 46_000;
const COUNTED_CENTS = 120_700;
const NOTE =
  "Corrección 28-nov-2026: fondo declarado $220.00, efectivo real $967.00. Se deshace el sobrante de $747.00.";

const apply = process.argv.includes("--apply");

async function main() {
  const checked = await db.transaction(async (tx) => {
    const shift = await tx.orm.public.CashShift.where({ id: SHIFT_ID }).first();
    if (!shift) throw new Error("No existe el turno indicado");
    if (shift.status !== "CLOSED") throw new Error("El turno no está cerrado");
    if (shift.openingFloatCents !== DECLARED_FLOAT_CENTS) throw new Error("El fondo declarado no coincide");
    if (shift.expectedCents !== EXPECTED_CENTS) throw new Error("El esperado no coincide");
    if (shift.countedCents !== COUNTED_CENTS) throw new Error("El conteo no coincide");

    const entry = await tx.orm.public.JournalEntry.where({ id: ORIGINAL_ID })
      .include("lines", (line) => line.include("account", (account) => account.select("systemKey")))
      .first();
    if (!entry) throw new Error("No existe el asiento de sobrante");
    if (entry.description !== "Sobrante de caja al cierre") throw new Error("El asiento no es el esperado");
    if (entry.sourceType !== "SHIFT" || entry.shiftId !== SHIFT_ID) throw new Error("El asiento no es de este turno");
    if (entry.reversesId) throw new Error("El asiento ya fue deshecho");
    const lines = entry.lines;
    if (
      lines.length !== 2 ||
      !lines.some((line) => line.account?.systemKey === "CAJA" && line.debit === AMOUNT_CENTS && line.credit === 0) ||
      !lines.some((line) => line.account?.systemKey === "SOBRANTE" && line.credit === AMOUNT_CENTS && line.debit === 0)
    ) {
      throw new Error("Las líneas del asiento no son las esperadas");
    }
    const previous = await tx.orm.public.JournalEntry.where({ reversesId: ORIGINAL_ID }).first();
    if (previous) throw new Error(`Ya existe una reversión: ${previous.id}`);

    const entries = await tx.orm.public.JournalEntry.where({ shiftId: SHIFT_ID })
      .include("lines", (line) => line.include("account", (account) => account.select("systemKey")))
      .all();
    const salesCents = entries
      .filter((row) => row.sourceType === "SALE")
      .flatMap((row) => row.lines)
      .reduce(
        (sum, line) => sum + (line.account?.systemKey === "CAJA" ? line.debit : 0),
        0,
      );
    if (salesCents !== COUNTED_CENTS - ACTUAL_FLOAT_CENTS) {
      throw new Error(`Las ventas del turno (${salesCents}) no cuadran con el fondo real`);
    }

    return { shift, entry, salesCents };
  });

  console.log("Turno:", checked.shift.id);
  console.log("Asiento a deshacer:", checked.entry.number, checked.entry.description);
  console.log("Fondo declarado / real (centavos):", DECLARED_FLOAT_CENTS, "/", ACTUAL_FLOAT_CENTS);
  console.log("Ventas del turno (centavos):", checked.salesCents);
  console.log("Sobrante a revertir (centavos):", AMOUNT_CENTS);

  if (!apply) {
    console.log("\nDRY RUN: no se escribió nada. Pasa --apply para aplicar.");
    return;
  }

  await db.transaction(async (tx) => {
    const reversal = await postJournal(tx, {
      description: "Se deshizo: Sobrante de caja al cierre (fondo declarado incorrecto)",
      sourceType: "SHIFT",
      sourceId: SHIFT_ID,
      shiftId: SHIFT_ID,
      createdById: ADMIN_ID,
      reversesId: ORIGINAL_ID,
      lines: [
        { systemKey: "CAJA", credit: AMOUNT_CENTS },
        { systemKey: "SOBRANTE", debit: AMOUNT_CENTS },
      ],
    });
    await tx.orm.public.JournalEntry.where({ id: reversal.id }).update({ postedAt: checked.entry.postedAt });
    await tx.orm.public.CashShift.where({ id: SHIFT_ID }).update({
      openingFloatCents: ACTUAL_FLOAT_CENTS,
      expectedCents: COUNTED_CENTS,
      note: NOTE,
    });
    await audit(tx, {
      actorId: ADMIN_ID,
      action: "shift.correction",
      entity: "CashShift",
      entityId: SHIFT_ID,
      detail: {
        reverses: ORIGINAL_ID,
        reversal: reversal.id,
        declaredFloatCents: DECLARED_FLOAT_CENTS,
        actualFloatCents: ACTUAL_FLOAT_CENTS,
        reversedCents: AMOUNT_CENTS,
      },
    });
  });

  const books = await trialBalance();
  const balance = (key: string) => books.rows.find((row) => row.systemKey === key)?.balance ?? 0;
  console.log("\nCorrección aplicada.");
  console.log(
    "CAJA:",
    balance("CAJA"),
    "SOBRANTE:",
    balance("SOBRANTE"),
    "balanza:",
    books.debit,
    "vs",
    books.credit,
    books.balanced ? "(cuadra)" : "(NO cuadra)",
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("ERROR:", error instanceof Error ? error.message : error);
    process.exit(1);
  });
