#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/16aa7eb3d12827a5312064f75b273d3d7cba3f397cfafe4cb525f568b83df556/contract';
import startContract from '../../snapshots/16aa7eb3d12827a5312064f75b273d3d7cba3f397cfafe4cb525f568b83df556/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/358739bdce374b25750583d88a768ad0d249cb601c5acf915294c658791a140e/contract';
import endContract from '../../snapshots/358739bdce374b25750583d88a768ad0d249cb601c5acf915294c658791a140e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'JournalEntry',
        column: col('category', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalEntry',
        index: 'JournalEntry_category_idx_f2600f8e',
        columns: ['category'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
