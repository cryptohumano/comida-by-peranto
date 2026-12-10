#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5884adfdb2917aceb70fcf2ad09d579b6b98eace0b55204783fbb8b90a262a4a/contract';
import endContract from '../../snapshots/5884adfdb2917aceb70fcf2ad09d579b6b98eace0b55204783fbb8b90a262a4a/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/df8c6e993213706f95e747c48732b730b61973dab6918e606001b87e3d7b0503/contract';
import startContract from '../../snapshots/df8c6e993213706f95e747c48732b730b61973dab6918e606001b87e3d7b0503/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Session',
        column: col('lastSeenAt', 'timestamptz(3)', {
          notNull: true,
          default: fn(sql`now()`),
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
