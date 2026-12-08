#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9dd08f388468783ea7a9f0f57ea2f14330f621dbbd8962a6e7f216b66af0f2e7/contract';
import endContract from '../../snapshots/9dd08f388468783ea7a9f0f57ea2f14330f621dbbd8962a6e7f216b66af0f2e7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f9823bc2f6efed5fedab61f90777cda1688ed5f2ed4f993075eab5be2cec07d9/contract';
import startContract from '../../snapshots/f9823bc2f6efed5fedab61f90777cda1688ed5f2ed4f993075eab5be2cec07d9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('nickname', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_nickname_key',
        columns: ['nickname'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
