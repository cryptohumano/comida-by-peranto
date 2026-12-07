#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/8cbd3d996856e7d786b87a6c48e1bc1f5a1463ef6c0b350142774aac1a52741d/contract';
import endContract from '../../snapshots/8cbd3d996856e7d786b87a6c48e1bc1f5a1463ef6c0b350142774aac1a52741d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/f496b6665552b962c0992cb752214fc5995c5809bc9352e641ae9def57d2cc13/contract';
import startContract from '../../snapshots/f496b6665552b962c0992cb752214fc5995c5809bc9352e641ae9def57d2cc13/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'Asset',
        constraint: 'Asset_journalEntryId_key',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
