#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1a68b8d60200d78431880c31df430b4f341be4aaa73a59917d03dcbb91df0755/contract';
import endContract from '../../snapshots/1a68b8d60200d78431880c31df430b4f341be4aaa73a59917d03dcbb91df0755/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/88381d9776420912523598e85a368fe19b7d4bcb44be949ec253de0a53a74e0c/contract';
import startContract from '../../snapshots/88381d9776420912523598e85a368fe19b7d4bcb44be949ec253de0a53a74e0c/contract.json' with { type: 'json' };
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
        table: 'Promotion',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('discountBps', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('endsAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('priceCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('startsAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('Promotion_kind_check_b109851b', sql`"kind" IN ('PERCENT', 'PRICE')`),
          checkExpression('promotion_window_20c1ac54', sql`"endsAt" > "startsAt"`),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'ShopBrand',
        column: col('acceptCard', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ShopBrand',
        column: col('transferBeneficiary', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ShopBrand',
        column: col('transferClabe', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Promotion',
        index: 'Promotion_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Promotion',
        index: 'Promotion_itemId_startsAt_endsAt_idx_04f924c1',
        columns: ['itemId', 'startsAt', 'endsAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Promotion',
        index: 'Promotion_startsAt_endsAt_idx_11b019e2',
        columns: ['startsAt', 'endsAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Promotion',
        foreignKey: {
          name: 'Promotion_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
