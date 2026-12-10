#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/64f91cf2eb22f932caf8f6126395e7749bfd50d7c166bc05b350362d54f621e7/contract';
import startContract from '../../snapshots/64f91cf2eb22f932caf8f6126395e7749bfd50d7c166bc05b350362d54f621e7/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/bd3808760b364875d047eb7e1698f67a5f835dc6294de9089d48c5e371c447c9/contract';
import endContract from '../../snapshots/bd3808760b364875d047eb7e1698f67a5f835dc6294de9089d48c5e371c447c9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('didName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('googleName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
