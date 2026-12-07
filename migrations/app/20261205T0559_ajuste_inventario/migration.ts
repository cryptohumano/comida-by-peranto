#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/10f038c75a863a7cf89cc7e0b63aff302eefcaeadb780bb967af528448fb0220/contract';
import endContract from '../../snapshots/10f038c75a863a7cf89cc7e0b63aff302eefcaeadb780bb967af528448fb0220/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d8565a04c4e7d21623772365f50e63f342e58cf19b156a6be65fa4e9f115f7cd/contract';
import startContract from '../../snapshots/d8565a04c4e7d21623772365f50e63f342e58cf19b156a6be65fa4e9f115f7cd/contract.json' with { type: 'json' };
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
      this.dropCheckConstraint({
        schema: 'public',
        table: 'JournalEntry',
        constraint: 'JournalEntry_sourceType_check_5f442d3b',
      }),
      this.createTable({
        schema: 'public',
        table: 'InventoryAdjustment',
        columns: [
          col('beforeMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('countedMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('deltaMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unitCostCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('valueCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'InventoryAdjustment_before_nonnegative_fac7c02d',
            sql`"beforeMilli" >= 0`,
          ),
          checkExpression(
            'InventoryAdjustment_cost_nonnegative_ab5581eb',
            sql`"unitCostCents" >= 0`,
          ),
          checkExpression(
            'InventoryAdjustment_counted_nonnegative_0cc4dc6c',
            sql`"countedMilli" >= 0`,
          ),
          checkExpression('InventoryAdjustment_value_nonnegative_da65568a', sql`"valueCents" >= 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'InventoryAdjustment',
        constraint: 'InventoryAdjustment_number_key',
        columns: ['number'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'JournalEntry',
        constraint: 'JournalEntry_sourceType_check_2e73ded3',
        expression: sql`"sourceType" IN ('OPENING', 'PURCHASE', 'PRODUCTION', 'SALE', 'WASTE', 'INVENTORY_ADJUSTMENT', 'MANUAL', 'SHIFT', 'PAYMENT', 'FINANCE', 'ASSET_PURCHASE', 'DEPRECIATION', 'ASSET_DISPOSAL')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'InventoryAdjustment',
        index: 'InventoryAdjustment_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'InventoryAdjustment',
        index: 'InventoryAdjustment_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'InventoryAdjustment',
        index: 'InventoryAdjustment_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'InventoryAdjustment',
        foreignKey: {
          name: 'InventoryAdjustment_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'InventoryAdjustment',
        foreignKey: {
          name: 'InventoryAdjustment_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
