#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/ab341912718eba93ed017cfc939ca61958de166d9f07e3928073f4b2b5bb6f54/contract';
import startContract from '../../snapshots/ab341912718eba93ed017cfc939ca61958de166d9f07e3928073f4b2b5bb6f54/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/df8c6e993213706f95e747c48732b730b61973dab6918e606001b87e3d7b0503/contract';
import endContract from '../../snapshots/df8c6e993213706f95e747c48732b730b61973dab6918e606001b87e3d7b0503/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_role_check_5f466bfc',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_role_check_e5884415',
        expression: sql`"role" IN ('ADMIN', 'CONTADOR', 'OPERADOR', 'CAJERO', 'PEDIDOS', 'REPARTIDOR', 'AUDITOR', 'CLIENTE')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
