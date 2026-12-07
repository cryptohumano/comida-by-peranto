#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/036f766ae2a7b40b6f5eef79563605f34bb5d341aecc4aca3262b0661a6fd3d8/contract';
import endContract from '../../snapshots/036f766ae2a7b40b6f5eef79563605f34bb5d341aecc4aca3262b0661a6fd3d8/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7c9fa545b96387af6fe54c4c6e15fd2f4fde17c830dadf5bb9b7952acb1e055f/contract';
import startContract from '../../snapshots/7c9fa545b96387af6fe54c4c6e15fd2f4fde17c830dadf5bb9b7952acb1e055f/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('deliveryPriceCents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Item',
        column: col('uberPriceCents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('channel', 'text', {
          notNull: true,
          default: lit('RUTA'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('externalRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('feeCents', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_delivery_price_nonnegative_7ea32150',
        expression: sql`"deliveryPriceCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_uber_price_nonnegative_b0300d6c',
        expression: sql`"uberPriceCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_channel_check_ce2253cf',
        expression: sql`"channel" IN ('RUTA', 'DOMICILIO', 'UBER_EATS')`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_fee_nonnegative_04d8bbc6',
        expression: sql`"feeCents" >= 0`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_channel_idx_6b06af25',
        columns: ['channel'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
