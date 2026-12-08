#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/273a791fc12b033bab777ce319c9fba8f19d2075852f958de9a14fec8ccec032/contract';
import startContract from '../../snapshots/273a791fc12b033bab777ce319c9fba8f19d2075852f958de9a14fec8ccec032/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ab341912718eba93ed017cfc939ca61958de166d9f07e3928073f4b2b5bb6f54/contract';
import endContract from '../../snapshots/ab341912718eba93ed017cfc939ca61958de166d9f07e3928073f4b2b5bb6f54/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('component', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
