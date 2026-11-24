#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1a68b8d60200d78431880c31df430b4f341be4aaa73a59917d03dcbb91df0755/contract';
import startContract from '../../snapshots/1a68b8d60200d78431880c31df430b4f341be4aaa73a59917d03dcbb91df0755/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d2e9ac5821cb8d4fc49e52408e039205f6312f8712a3f4beda524d78d12c3e0e/contract';
import endContract from '../../snapshots/d2e9ac5821cb8d4fc49e52408e039205f6312f8712a3f4beda524d78d12c3e0e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'WasteRecord',
        constraint: 'WasteRecord_reason_check_71374edd',
      }),
      this.createTable({
        schema: 'public',
        table: 'ShopSettings',
        columns: [
          col('closeTime', 'text', {
            notNull: true,
            default: lit('21:00'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', {
            notNull: true,
            default: lit('shop'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('lastBackupNotice', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('lastOpenShiftNotice', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('maintenanceMode', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('notifyChannel', 'text', {
            notNull: true,
            default: lit('both'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('notifyOpenShift', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('notifyTarget', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('timeZone', 'text', {
            notNull: true,
            default: lit('America/Mexico_City'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('mustChangePassword', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('passwordChangedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'JournalEntry',
        column: col('shiftId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'WasteRecord',
        constraint: 'WasteRecord_reason_check_c5a3036b',
        expression: sql`"reason" IN ('SPOILAGE', 'OVERCOOK', 'PREP_LOSS', 'THEFT', 'SALE_NOT_MADE', 'OTHER')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalEntry',
        index: 'JournalEntry_shiftId_idx_fee8a58d',
        columns: ['shiftId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'JournalEntry',
        foreignKey: {
          name: 'JournalEntry_shiftId_fkey',
          columns: ['shiftId'],
          references: { schema: 'public', table: 'CashShift', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
