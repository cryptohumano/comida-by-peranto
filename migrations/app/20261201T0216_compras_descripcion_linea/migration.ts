#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/8cbd3d996856e7d786b87a6c48e1bc1f5a1463ef6c0b350142774aac1a52741d/contract';
import startContract from '../../snapshots/8cbd3d996856e7d786b87a6c48e1bc1f5a1463ef6c0b350142774aac1a52741d/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/cc77cad461b286d89474b0272690d7802d6134829baf8ccd54c3df7ce145daf7/contract';
import endContract from '../../snapshots/cc77cad461b286d89474b0272690d7802d6134829baf8ccd54c3df7ce145daf7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'PurchaseLine',
        column: col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
