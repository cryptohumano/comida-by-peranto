#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/88381d9776420912523598e85a368fe19b7d4bcb44be949ec253de0a53a74e0c/contract';
import endContract from '../../snapshots/88381d9776420912523598e85a368fe19b7d4bcb44be949ec253de0a53a74e0c/contract.json' with { type: 'json' };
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

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'Account',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('systemKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Account_kind_check_e2ed83e3',
            sql`"kind" IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Actor',
        columns: [
          col('address', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('did', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('displayName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('email', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('passwordHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Actor_role_check_a14a5ab9',
            sql`"role" IN ('ADMIN', 'CONTADOR', 'OPERADOR', 'CAJERO', 'CLIENTE')`,
          ),
          checkExpression('Actor_status_check_1527ac15', sql`"status" IN ('ACTIVE', 'SUSPENDED')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'AuditLog',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('detail', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('entity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('entityId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'CashShift',
        columns: [
          col('cashierId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('closedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('countedCents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('expectedCents', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('openedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('openingFloatCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('CashShift_status_check_32214e16', sql`"status" IN ('OPEN', 'CLOSED')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Counter',
        columns: [
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('value', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['key'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'DidChallenge',
        columns: [
          col('consumedAt', 'timestamptz(3)', {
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
          col('nonce', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('origin', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('purpose', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'IssuedCredential',
        columns: [
          col('actorId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('attesterDid', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('credHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('fullName', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('jwt', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('nodeAddress', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('revokeReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('revokedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('schemaKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subjectDid', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tx', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'IssuedCredential_status_check_35f03e2c',
            sql`"status" IN ('ACTIVE', 'REVOKED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Item',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('allergens', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('carbsDg', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('costCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('fatDg', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('imageData', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('imageRev', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('kcal', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('minStockMilli', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('portion', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('priceCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('proteinDg', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('sku', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sodiumMg', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('stockMilli', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('unit', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('Item_kind_check_6f16a884', sql`"kind" IN ('INSUMO', 'PRODUCTO')`),
          checkExpression('Item_unit_check_a1e2dc55', sql`"unit" IN ('KG', 'G', 'L', 'ML', 'PZA')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'JournalEntry',
        columns: [
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('postedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reversesId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('sourceId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sourceType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'JournalEntry_sourceType_check_c8c4608a',
            sql`"sourceType" IN ('OPENING', 'PURCHASE', 'PRODUCTION', 'SALE', 'WASTE', 'MANUAL', 'SHIFT', 'PAYMENT', 'FINANCE')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'JournalLine',
        columns: [
          col('accountId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('credit', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('debit', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('entryId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('memo', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'journal_line_one_side_2c95afe2',
            sql`"debit" >= 0 AND "credit" >= 0 AND ("debit" = 0 OR "credit" = 0) AND ("debit" > 0 OR "credit" > 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'LoginAttempt',
        columns: [
          col('failedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'LoyaltyProgram',
        columns: [
          col('discountBps', 'int4', {
            notNull: true,
            default: lit(1000),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('giftName', 'text', {
            notNull: true,
            default: lit('Una papa de cortesía'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('monthGoal', 'int4', {
            notNull: true,
            default: lit(8),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('rewardKind', 'text', {
            notNull: true,
            default: lit('DISCOUNT'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('starsPerPiece', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'LoyaltyProgram_rewardKind_check_3a742e28',
            sql`"rewardKind" IN ('DISCOUNT', 'GIFT')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'LoyaltyRedemption',
        columns: [
          col('actorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('monthKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('saleId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'LoyaltyRedemption_kind_check_49883a31',
            sql`"kind" IN ('DISCOUNT', 'GIFT')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'LoyaltyStamp',
        columns: [
          col('actorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('monthKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('saleId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('stars', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ProductionBatch',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('productId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ProductionLine',
        columns: [
          col('batchId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('unitCostCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Purchase',
        columns: [
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('orderedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('payWith', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('receivedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('supplierId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Purchase_payWith_check_1abbb550',
            sql`"payWith" IN ('CAJA', 'BANCO', 'CREDITO')`,
          ),
          checkExpression(
            'Purchase_status_check_3cdb8ab4',
            sql`"status" IN ('DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'PurchaseLine',
        columns: [
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('purchaseId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('unitCostCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('valueCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RecipeLine',
        columns: [
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ingredientId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('productId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Sale',
        columns: [
          col('accuracyMeters', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('cashierId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customerId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('discountCents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('latitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('locationNote', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('longitude', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('payMethod', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('shiftId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('totalCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('voidReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('voidedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('voidedById', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Sale_payMethod_check_3ee2a317',
            sql`"payMethod" IN ('CASH', 'CARD', 'TRANSFER')`,
          ),
          checkExpression('Sale_status_check_83a21873', sql`"status" IN ('PAID', 'VOID')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'SaleLine',
        columns: [
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('saleId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('unitCostCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('unitPriceCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Session',
        columns: [
          col('actorId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('authMethod', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
          col('ip', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tokenHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userAgent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'Session_authMethod_check_69a16ae1',
            sql`"authMethod" IN ('PASSWORD', 'DID')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ShopBrand',
        columns: [
          col('accent', 'text', {
            notNull: true,
            default: lit('#C4622D'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ink', 'text', {
            notNull: true,
            default: lit('#143126'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('logo', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mark', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', {
            notNull: true,
            default: lit('El Irlandés'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ShopNode',
        columns: [
          col('address', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tx', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Supplier',
        columns: [
          col('active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('rfc', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'WasteRecord',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdById', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('itemId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('number', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('qtyMilli', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unitCostCents', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'WasteRecord_reason_check_71374edd',
            sql`"reason" IN ('SPOILAGE', 'OVERCOOK', 'PREP_LOSS', 'THEFT', 'OTHER')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Account',
        constraint: 'Account_code_key',
        columns: ['code'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Account',
        constraint: 'Account_systemKey_key',
        columns: ['systemKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_email_key',
        columns: ['email'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_did_key',
        columns: ['did'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'DidChallenge',
        constraint: 'DidChallenge_nonce_key',
        columns: ['nonce'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'IssuedCredential',
        constraint: 'IssuedCredential_credHash_key',
        columns: ['credHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Item',
        constraint: 'Item_sku_key',
        columns: ['sku'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'JournalEntry',
        constraint: 'JournalEntry_number_key',
        columns: ['number'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'LoyaltyRedemption',
        constraint: 'LoyaltyRedemption_saleId_key',
        columns: ['saleId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'LoyaltyRedemption',
        constraint: 'LoyaltyRedemption_actorId_monthKey_key',
        columns: ['actorId', 'monthKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'LoyaltyStamp',
        constraint: 'LoyaltyStamp_saleId_key',
        columns: ['saleId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ProductionBatch',
        constraint: 'ProductionBatch_number_key',
        columns: ['number'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Purchase',
        constraint: 'Purchase_number_key',
        columns: ['number'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RecipeLine',
        constraint: 'RecipeLine_productId_ingredientId_key',
        columns: ['productId', 'ingredientId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_number_key',
        columns: ['number'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Session',
        constraint: 'Session_tokenHash_key',
        columns: ['tokenHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ShopNode',
        constraint: 'ShopNode_address_key',
        columns: ['address'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'WasteRecord',
        constraint: 'WasteRecord_number_key',
        columns: ['number'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Actor',
        index: 'Actor_role_idx_2c1ddf83',
        columns: ['role'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AuditLog',
        index: 'AuditLog_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'AuditLog',
        index: 'AuditLog_entity_entityId_idx_efadd7fc',
        columns: ['entity', 'entityId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CashShift',
        index: 'CashShift_cashierId_idx_f55c4cfd',
        columns: ['cashierId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CashShift',
        index: 'CashShift_cashierId_status_idx_fa23b99f',
        columns: ['cashierId', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'IssuedCredential',
        index: 'IssuedCredential_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'IssuedCredential',
        index: 'IssuedCredential_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'IssuedCredential',
        index: 'IssuedCredential_subjectDid_idx_2167b4fa',
        columns: ['subjectDid'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalEntry',
        index: 'JournalEntry_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalEntry',
        index: 'JournalEntry_postedAt_idx_5420e095',
        columns: ['postedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalEntry',
        index: 'JournalEntry_sourceType_sourceId_idx_9b8c3bc3',
        columns: ['sourceType', 'sourceId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalLine',
        index: 'JournalLine_accountId_idx_cbfb3085',
        columns: ['accountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'JournalLine',
        index: 'JournalLine_entryId_idx_8b42d1db',
        columns: ['entryId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LoginAttempt',
        index: 'LoginAttempt_key_failedAt_idx_f5e30727',
        columns: ['key', 'failedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LoyaltyRedemption',
        index: 'LoyaltyRedemption_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LoyaltyRedemption',
        index: 'LoyaltyRedemption_monthKey_idx_52f47cb7',
        columns: ['monthKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LoyaltyStamp',
        index: 'LoyaltyStamp_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'LoyaltyStamp',
        index: 'LoyaltyStamp_actorId_monthKey_idx_8e5d13ec',
        columns: ['actorId', 'monthKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductionBatch',
        index: 'ProductionBatch_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductionBatch',
        index: 'ProductionBatch_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductionBatch',
        index: 'ProductionBatch_productId_idx_5858600a',
        columns: ['productId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductionLine',
        index: 'ProductionLine_batchId_idx_84d4b0b9',
        columns: ['batchId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ProductionLine',
        index: 'ProductionLine_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Purchase',
        index: 'Purchase_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Purchase',
        index: 'Purchase_status_idx_e98638ab',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Purchase',
        index: 'Purchase_supplierId_idx_c4d9a8b9',
        columns: ['supplierId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PurchaseLine',
        index: 'PurchaseLine_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PurchaseLine',
        index: 'PurchaseLine_purchaseId_idx_10cddd2f',
        columns: ['purchaseId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RecipeLine',
        index: 'RecipeLine_ingredientId_idx_0bb57833',
        columns: ['ingredientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RecipeLine',
        index: 'RecipeLine_productId_idx_5858600a',
        columns: ['productId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_cashierId_idx_f55c4cfd',
        columns: ['cashierId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_customerId_idx_b2a8a46c',
        columns: ['customerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_shiftId_idx_fee8a58d',
        columns: ['shiftId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleLine',
        index: 'SaleLine_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleLine',
        index: 'SaleLine_saleId_idx_b4c0fb73',
        columns: ['saleId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_actorId_idx_a58f6b4b',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_expiresAt_idx_6b6b8c10',
        columns: ['expiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WasteRecord',
        index: 'WasteRecord_createdAt_idx_9575dbd7',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WasteRecord',
        index: 'WasteRecord_createdById_idx_8bf640ed',
        columns: ['createdById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WasteRecord',
        index: 'WasteRecord_itemId_idx_41357140',
        columns: ['itemId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CashShift',
        foreignKey: {
          name: 'CashShift_cashierId_fkey',
          columns: ['cashierId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'IssuedCredential',
        foreignKey: {
          name: 'IssuedCredential_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'JournalEntry',
        foreignKey: {
          name: 'JournalEntry_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'JournalLine',
        foreignKey: {
          name: 'JournalLine_entryId_fkey',
          columns: ['entryId'],
          references: { schema: 'public', table: 'JournalEntry', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'JournalLine',
        foreignKey: {
          name: 'JournalLine_accountId_fkey',
          columns: ['accountId'],
          references: { schema: 'public', table: 'Account', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'LoyaltyRedemption',
        foreignKey: {
          name: 'LoyaltyRedemption_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'LoyaltyRedemption',
        foreignKey: {
          name: 'LoyaltyRedemption_saleId_fkey',
          columns: ['saleId'],
          references: { schema: 'public', table: 'Sale', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'LoyaltyStamp',
        foreignKey: {
          name: 'LoyaltyStamp_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'LoyaltyStamp',
        foreignKey: {
          name: 'LoyaltyStamp_saleId_fkey',
          columns: ['saleId'],
          references: { schema: 'public', table: 'Sale', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ProductionBatch',
        foreignKey: {
          name: 'ProductionBatch_productId_fkey',
          columns: ['productId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ProductionBatch',
        foreignKey: {
          name: 'ProductionBatch_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ProductionLine',
        foreignKey: {
          name: 'ProductionLine_batchId_fkey',
          columns: ['batchId'],
          references: { schema: 'public', table: 'ProductionBatch', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ProductionLine',
        foreignKey: {
          name: 'ProductionLine_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Purchase',
        foreignKey: {
          name: 'Purchase_supplierId_fkey',
          columns: ['supplierId'],
          references: { schema: 'public', table: 'Supplier', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Purchase',
        foreignKey: {
          name: 'Purchase_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PurchaseLine',
        foreignKey: {
          name: 'PurchaseLine_purchaseId_fkey',
          columns: ['purchaseId'],
          references: { schema: 'public', table: 'Purchase', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PurchaseLine',
        foreignKey: {
          name: 'PurchaseLine_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RecipeLine',
        foreignKey: {
          name: 'RecipeLine_productId_fkey',
          columns: ['productId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RecipeLine',
        foreignKey: {
          name: 'RecipeLine_ingredientId_fkey',
          columns: ['ingredientId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Sale',
        foreignKey: {
          name: 'Sale_shiftId_fkey',
          columns: ['shiftId'],
          references: { schema: 'public', table: 'CashShift', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Sale',
        foreignKey: {
          name: 'Sale_cashierId_fkey',
          columns: ['cashierId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Sale',
        foreignKey: {
          name: 'Sale_customerId_fkey',
          columns: ['customerId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleLine',
        foreignKey: {
          name: 'SaleLine_saleId_fkey',
          columns: ['saleId'],
          references: { schema: 'public', table: 'Sale', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleLine',
        foreignKey: {
          name: 'SaleLine_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Session',
        foreignKey: {
          name: 'Session_actorId_fkey',
          columns: ['actorId'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'WasteRecord',
        foreignKey: {
          name: 'WasteRecord_itemId_fkey',
          columns: ['itemId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'WasteRecord',
        foreignKey: {
          name: 'WasteRecord_createdById_fkey',
          columns: ['createdById'],
          references: { schema: 'public', table: 'Actor', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
