#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/16aa7eb3d12827a5312064f75b273d3d7cba3f397cfafe4cb525f568b83df556/contract';
import endContract from '../../snapshots/16aa7eb3d12827a5312064f75b273d3d7cba3f397cfafe4cb525f568b83df556/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/cc77cad461b286d89474b0272690d7802d6134829baf8ccd54c3df7ce145daf7/contract';
import startContract from '../../snapshots/cc77cad461b286d89474b0272690d7802d6134829baf8ccd54c3df7ce145daf7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Purchase',
        constraint: 'Purchase_payWith_check_1abbb550',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Purchase',
        constraint: 'Purchase_payWith_check_88188e1a',
        expression: sql`"payWith" IN ('CAJA', 'BANCO', 'CREDITO', 'RESERVA')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
