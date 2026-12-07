#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2cd2ed0ed0c2815e27471754e30bfc08eb19b4c966bdaf2b463c050609f236bb/contract';
import endContract from '../../snapshots/2cd2ed0ed0c2815e27471754e30bfc08eb19b4c966bdaf2b463c050609f236bb/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/72e45b002184702d7671b34efc20d347381d62dda75852aa45b7e1055190ecb5/contract';
import startContract from '../../snapshots/72e45b002184702d7671b34efc20d347381d62dda75852aa45b7e1055190ecb5/contract.json' with { type: 'json' };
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
        table: 'ItemReview',
        columns: [
          col('comment', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('orderId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rating', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PUBLISHED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('ItemReview_rating_range_aa71e2ac', sql`"rating" >= 1 AND "rating" <= 5`),
          checkExpression(
            'ItemReview_status_check_03567b26',
            sql`"status" IN ('PUBLISHED', 'HIDDEN')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ItemReview',
        constraint: 'ItemReview_orderId_itemId_key',
        columns: ['orderId', 'itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ItemReview',
        index: 'ItemReview_customerId_idx_b2a8a46c',
        columns: ['customerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ItemReview',
        index: 'ItemReview_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ItemReview',
        index: 'ItemReview_itemId_status_idx_a31c6f32',
        columns: ['itemId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ItemReview',
        index: 'ItemReview_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ItemReview',
        foreignKey: {
          name: 'ItemReview_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ItemReview',
        foreignKey: {
          name: 'ItemReview_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ItemReview',
        foreignKey: {
          name: 'ItemReview_customerId_fkey',
          columns: ['customerId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
