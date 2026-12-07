#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/d36c3d5a1506cf28f36715a08221f61a06c3e11e0c2c6596bc837ced70738610/contract';
import startContract from '../../snapshots/d36c3d5a1506cf28f36715a08221f61a06c3e11e0c2c6596bc837ced70738610/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f9823bc2f6efed5fedab61f90777cda1688ed5f2ed4f993075eab5be2cec07d9/contract';
import endContract from '../../snapshots/f9823bc2f6efed5fedab61f90777cda1688ed5f2ed4f993075eab5be2cec07d9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('deviceAccuracyMeters', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('deviceLatitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('deviceLongitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('gpsMismatchMeters', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
