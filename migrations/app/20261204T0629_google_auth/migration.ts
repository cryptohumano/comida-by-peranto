#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/358739bdce374b25750583d88a768ad0d249cb601c5acf915294c658791a140e/contract';
import startContract from '../../snapshots/358739bdce374b25750583d88a768ad0d249cb601c5acf915294c658791a140e/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/989757db3f977011d24ddbecf6e57a48af8fd40c766a3b1aac32f209ec5f7add/contract';
import endContract from '../../snapshots/989757db3f977011d24ddbecf6e57a48af8fd40c766a3b1aac32f209ec5f7add/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Session',
        constraint: 'Session_authMethod_check_69a16ae1',
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('googleSub', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_googleSub_key',
        columns: ['googleSub'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Session',
        constraint: 'Session_authMethod_check_a2dd6fc0',
        expression: sql`"authMethod" IN ('PASSWORD', 'DID', 'GOOGLE')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
