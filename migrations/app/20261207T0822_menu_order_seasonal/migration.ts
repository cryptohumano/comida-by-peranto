#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/72e45b002184702d7671b34efc20d347381d62dda75852aa45b7e1055190ecb5/contract';
import endContract from '../../snapshots/72e45b002184702d7671b34efc20d347381d62dda75852aa45b7e1055190ecb5/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/beb79ebf12ddf415cb16c5cbe4e234daea45624b4107eeb1e5a7ef743a85ee94/contract';
import startContract from '../../snapshots/beb79ebf12ddf415cb16c5cbe4e234daea45624b4107eeb1e5a7ef743a85ee94/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('seasonal', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('sortOrder', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Item',
        index: 'Item_kind_active_sortOrder_idx_a33ce809',
        columns: ['kind', 'active', 'sortOrder'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
