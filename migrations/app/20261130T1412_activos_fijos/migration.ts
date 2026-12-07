#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/036f766ae2a7b40b6f5eef79563605f34bb5d341aecc4aca3262b0661a6fd3d8/contract';
import startContract from '../../snapshots/036f766ae2a7b40b6f5eef79563605f34bb5d341aecc4aca3262b0661a6fd3d8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/f496b6665552b962c0992cb752214fc5995c5809bc9352e641ae9def57d2cc13/contract';
import endContract from '../../snapshots/f496b6665552b962c0992cb752214fc5995c5809bc9352e641ae9def57d2cc13/contract.json' with { type: 'json' };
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
        constraint: 'JournalEntry_sourceType_check_c8c4608a',
      }),
      this.createTable({
        schema: 'public',
        table: 'Asset',
        columns: [
          col('acquiredAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('costCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('disposalNote', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('disposedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('freightCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('fundedBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('journalEntryId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('salvageCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('usefulLifeMonths', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('Asset_cost_positive_e1ac330e', sql`"costCents" > 0`),
          checkExpression('Asset_freight_nonnegative_92fd4c50', sql`"freightCents" >= 0`),
          checkExpression(
            'Asset_fundedBy_check_a6e9d109',
            sql`"fundedBy" IN ('CAPITAL', 'CAJA', 'BANCO')`,
          ),
          checkExpression('Asset_life_positive_9cb6ffb4', sql`"usefulLifeMonths" > 0`),
          checkExpression('Asset_salvage_nonnegative_d461908f', sql`"salvageCents" >= 0`),
          checkExpression('Asset_status_check_64c52c5d', sql`"status" IN ('ACTIVE', 'DISPOSED')`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Asset',
        constraint: 'Asset_journalEntryId_key',
        columns: ['journalEntryId'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'JournalEntry',
        constraint: 'JournalEntry_sourceType_check_5f442d3b',
        expression: sql`"sourceType" IN ('OPENING', 'PURCHASE', 'PRODUCTION', 'SALE', 'WASTE', 'MANUAL', 'SHIFT', 'PAYMENT', 'FINANCE', 'ASSET_PURCHASE', 'DEPRECIATION', 'ASSET_DISPOSAL')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'Asset',
        index: 'Asset_acquiredAt_idx_25ccc397',
        columns: ['acquiredAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Asset',
        index: 'Asset_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Asset',
        index: 'Asset_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Asset',
        foreignKey: {
          name: 'Asset_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
