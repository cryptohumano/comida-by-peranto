#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/7360911e8296535c9f0c10dc3e189207a7cf71005d75a40aff74961d88a1950d/contract';
import startContract from '../../snapshots/7360911e8296535c9f0c10dc3e189207a7cf71005d75a40aff74961d88a1950d/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d36c3d5a1506cf28f36715a08221f61a06c3e11e0c2c6596bc837ced70738610/contract';
import endContract from '../../snapshots/d36c3d5a1506cf28f36715a08221f61a06c3e11e0c2c6596bc837ced70738610/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'DidChallenge',
        column: col('completedActorId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'DidChallenge',
        column: col('completedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('publicVisible', 'bool', {
          notNull: true,
          default: lit(true),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
