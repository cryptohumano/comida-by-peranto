#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5884adfdb2917aceb70fcf2ad09d579b6b98eace0b55204783fbb8b90a262a4a/contract';
import startContract from '../../snapshots/5884adfdb2917aceb70fcf2ad09d579b6b98eace0b55204783fbb8b90a262a4a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/64f91cf2eb22f932caf8f6126395e7749bfd50d7c166bc05b350362d54f621e7/contract';
import endContract from '../../snapshots/64f91cf2eb22f932caf8f6126395e7749bfd50d7c166bc05b350362d54f621e7/contract.json' with { type: 'json' };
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
        table: 'AccountMerge',
        columns: [
          col('confirmedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('mode', 'text', {
            notNull: true,
            default: lit('SELF'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('proofMethod', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('requestedById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('sourceActorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PREVIEW'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('summary', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('targetActorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('mergedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Actor',
        column: col('mergedIntoId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'AccountMerge',
        index: 'AccountMerge_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AccountMerge',
        index: 'AccountMerge_sourceActorId_idx_a186fa38',
        columns: ['sourceActorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AccountMerge',
        index: 'AccountMerge_targetActorId_status_idx_36a245a8',
        columns: ['targetActorId', 'status'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
