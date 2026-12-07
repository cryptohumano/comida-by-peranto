#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/bd3ffbdde87f968b7b6e99ee5f5508f872053bc3e6741e66e0551908260ce4fa/contract';
import startContract from '../../snapshots/bd3ffbdde87f968b7b6e99ee5f5508f872053bc3e6741e66e0551908260ce4fa/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d8565a04c4e7d21623772365f50e63f342e58cf19b156a6be65fa4e9f115f7cd/contract';
import endContract from '../../snapshots/d8565a04c4e7d21623772365f50e63f342e58cf19b156a6be65fa4e9f115f7cd/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('paymentDueAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'OrderPayment',
        column: col('providerData', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ServiceType',
        column: col('kitchenPayment', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ServiceType',
        column: col('paymentHoldMinutes', 'int4', {
          notNull: true,
          default: lit(5),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
