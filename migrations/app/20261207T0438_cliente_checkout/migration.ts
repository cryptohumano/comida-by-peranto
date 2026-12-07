#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/10f038c75a863a7cf89cc7e0b63aff302eefcaeadb780bb967af528448fb0220/contract';
import startContract from '../../snapshots/10f038c75a863a7cf89cc7e0b63aff302eefcaeadb780bb967af528448fb0220/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e1357afd8274d4ea31c64147b7e691fd6df9c7e99daf09b2a504d441afbf8edd/contract';
import endContract from '../../snapshots/e1357afd8274d4ea31c64147b7e691fd6df9c7e99daf09b2a504d441afbf8edd/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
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
        table: 'CustomerAddress',
        columns: [
          col('actorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('address', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('isDefault', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('label', 'text', {
            notNull: true,
            default: lit('Casa'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('latitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('longitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'CustomerAddress',
        index: 'CustomerAddress_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CustomerAddress',
        index: 'CustomerAddress_actorId_isDefault_idx_cf21eba0',
        columns: ['actorId', 'isDefault'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CustomerAddress',
        foreignKey: {
          name: 'CustomerAddress_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
