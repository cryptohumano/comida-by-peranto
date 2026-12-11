#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/bd3808760b364875d047eb7e1698f67a5f835dc6294de9089d48c5e371c447c9/contract';
import startContract from '../../snapshots/bd3808760b364875d047eb7e1698f67a5f835dc6294de9089d48c5e371c447c9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c288fe6cb60a90db9d88f24cdd31fe4a1c9ea90f43c425a20adb72564411d71d/contract';
import endContract from '../../snapshots/c288fe6cb60a90db9d88f24cdd31fe4a1c9ea90f43c425a20adb72564411d71d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'RecipeAlternative',
        columns: [
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ingredientId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('recipeLineId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('sortOrder', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'RecipeAlternative',
        constraint: 'RecipeAlternative_recipeLineId_ingredientId_key',
        columns: ['recipeLineId', 'ingredientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RecipeAlternative',
        index: 'RecipeAlternative_ingredientId_idx_0bb57833',
        columns: ['ingredientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RecipeAlternative',
        index: 'RecipeAlternative_recipeLineId_idx_5a98b9f9',
        columns: ['recipeLineId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RecipeAlternative',
        foreignKey: {
          name: 'RecipeAlternative_recipeLineId_fkey',
          columns: ['recipeLineId'],
          references: { schema: 'public', table: 'RecipeLine', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RecipeAlternative',
        foreignKey: {
          name: 'RecipeAlternative_ingredientId_fkey',
          columns: ['ingredientId'],
          references: { schema: 'public', table: 'Item', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
