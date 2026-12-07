#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/beb79ebf12ddf415cb16c5cbe4e234daea45624b4107eeb1e5a7ef743a85ee94/contract';
import endContract from '../../snapshots/beb79ebf12ddf415cb16c5cbe4e234daea45624b4107eeb1e5a7ef743a85ee94/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e1357afd8274d4ea31c64147b7e691fd6df9c7e99daf09b2a504d441afbf8edd/contract';
import startContract from '../../snapshots/e1357afd8274d4ea31c64147b7e691fd6df9c7e99daf09b2a504d441afbf8edd/contract.json' with { type: 'json' };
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
        table: 'BetaInterest',
        columns: [
          col('actorId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('consentEmail', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('consentVersion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('consentWhatsapp', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('displayName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', {
            notNull: true,
            default: lit('checkout'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('INTERESTED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'BetaInterest',
        constraint: 'BetaInterest_actorId_key',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BetaInterest',
        index: 'BetaInterest_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BetaInterest',
        index: 'BetaInterest_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'BetaInterest',
        foreignKey: {
          name: 'BetaInterest_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
