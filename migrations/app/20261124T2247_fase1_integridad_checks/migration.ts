#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/7c9fa545b96387af6fe54c4c6e15fd2f4fde17c830dadf5bb9b7952acb1e055f/contract';
import endContract from '../../snapshots/7c9fa545b96387af6fe54c4c6e15fd2f4fde17c830dadf5bb9b7952acb1e055f/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d2e9ac5821cb8d4fc49e52408e039205f6312f8712a3f4beda524d78d12c3e0e/contract';
import startContract from '../../snapshots/d2e9ac5821cb8d4fc49e52408e039205f6312f8712a3f4beda524d78d12c3e0e/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addCheckConstraint({
        schema: 'public',
        table: 'CashShift',
        constraint: 'CashShift_counted_nonnegative_1ee263fe',
        expression: sql`"countedCents" IS NULL OR "countedCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'CashShift',
        constraint: 'CashShift_float_nonnegative_06456fce',
        expression: sql`"openingFloatCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_cost_nonnegative_ee1ecf37',
        expression: sql`"costCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_min_stock_nonnegative_df567018',
        expression: sql`"minStockMilli" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_price_nonnegative_e06f6a4c',
        expression: sql`"priceCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_stock_nonnegative_872a4902',
        expression: sql`"stockMilli" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PurchaseLine',
        constraint: 'PurchaseLine_cost_nonnegative_ab5581eb',
        expression: sql`"unitCostCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PurchaseLine',
        constraint: 'PurchaseLine_qty_positive_50410831',
        expression: sql`"qtyMilli" > 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PurchaseLine',
        constraint: 'PurchaseLine_value_nonnegative_da65568a',
        expression: sql`"valueCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_discount_nonnegative_c4cb812b',
        expression: sql`"discountCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_total_nonnegative_192983b0',
        expression: sql`"totalCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'SaleLine',
        constraint: 'SaleLine_cost_nonnegative_ab5581eb',
        expression: sql`"unitCostCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'SaleLine',
        constraint: 'SaleLine_price_nonnegative_b5bd76c0',
        expression: sql`"unitPriceCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'SaleLine',
        constraint: 'SaleLine_qty_positive_50410831',
        expression: sql`"qtyMilli" > 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'WasteRecord',
        constraint: 'WasteRecord_cost_nonnegative_ab5581eb',
        expression: sql`"unitCostCents" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'WasteRecord',
        constraint: 'WasteRecord_qty_positive_50410831',
        expression: sql`"qtyMilli" > 0`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'CashShift',
        index: 'CashShift_one_open_per_cashier',
        columns: ['cashierId'],
        extras: { unique: true, where: `"status" = 'OPEN'` },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
