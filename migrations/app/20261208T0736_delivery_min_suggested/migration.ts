#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5de48a86518af1a7e97b268ce396d02f7249ae138827fe34d7ec9182eb51dbc0/contract';
import startContract from '../../snapshots/5de48a86518af1a7e97b268ce396d02f7249ae138827fe34d7ec9182eb51dbc0/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9f24866658b20490e826a1ae60469c99a97dd65b5dc48865b285f47ef1dc795d/contract';
import endContract from '../../snapshots/9f24866658b20490e826a1ae60469c99a97dd65b5dc48865b285f47ef1dc795d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'ServiceType',
        column: col('deliveryMinSuggested', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
