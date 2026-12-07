#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2cd2ed0ed0c2815e27471754e30bfc08eb19b4c966bdaf2b463c050609f236bb/contract';
import startContract from '../../snapshots/2cd2ed0ed0c2815e27471754e30bfc08eb19b4c966bdaf2b463c050609f236bb/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/7360911e8296535c9f0c10dc3e189207a7cf71005d75a40aff74961d88a1950d/contract';
import endContract from '../../snapshots/7360911e8296535c9f0c10dc3e189207a7cf71005d75a40aff74961d88a1950d/contract.json' with { type: 'json' };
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
        table: 'ItemCredentialPrice',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('label', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('priceCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('schemaKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('ItemCredentialPrice_nonnegative_e06f6a4c', sql`"priceCents" >= 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ItemCredentialPrice',
        constraint: 'ItemCredentialPrice_itemId_schemaKey_key',
        columns: ['itemId', 'schemaKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ItemCredentialPrice',
        index: 'ItemCredentialPrice_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ItemCredentialPrice',
        foreignKey: {
          name: 'ItemCredentialPrice_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
