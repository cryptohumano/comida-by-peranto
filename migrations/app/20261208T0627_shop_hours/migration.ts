#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5de48a86518af1a7e97b268ce396d02f7249ae138827fe34d7ec9182eb51dbc0/contract';
import endContract from '../../snapshots/5de48a86518af1a7e97b268ce396d02f7249ae138827fe34d7ec9182eb51dbc0/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9dd08f388468783ea7a9f0f57ea2f14330f621dbbd8962a6e7f216b66af0f2e7/contract';
import startContract from '../../snapshots/9dd08f388468783ea7a9f0f57ea2f14330f621dbbd8962a6e7f216b66af0f2e7/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'ShopHour',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('dayOfWeek', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('endMinute', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('startMinute', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'ShopHour_range_a6c16c1c',
            sql`"startMinute" >= 0 AND "startMinute" < "endMinute" AND "endMinute" <= 1440`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'ShopSettings',
        column: col('orderHoursEnabled', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'ShopHour',
        index: 'ShopHour_dayOfWeek_startMinute_idx_bdec92f9',
        columns: ['dayOfWeek', 'startMinute'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
