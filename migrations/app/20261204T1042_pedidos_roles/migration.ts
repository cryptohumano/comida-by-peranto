#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/bd3ffbdde87f968b7b6e99ee5f5508f872053bc3e6741e66e0551908260ce4fa/contract';
import endContract from '../../snapshots/bd3ffbdde87f968b7b6e99ee5f5508f872053bc3e6741e66e0551908260ce4fa/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c92ef9a529394b7edfeb8f4cf18a0d7ebc3503d0b7ab8d64700933ce07a898e9/contract';
import startContract from '../../snapshots/c92ef9a529394b7edfeb8f4cf18a0d7ebc3503d0b7ab8d64700933ce07a898e9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_role_check_a14a5ab9',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'Actor',
        constraint: 'Actor_role_check_5f466bfc',
        expression: sql`"role" IN ('ADMIN', 'CONTADOR', 'OPERADOR', 'CAJERO', 'PEDIDOS', 'REPARTIDOR', 'CLIENTE')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
