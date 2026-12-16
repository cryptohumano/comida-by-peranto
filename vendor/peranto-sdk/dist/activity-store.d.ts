import type { Address, Hex } from "viem";
import type { ActivityTx, ActivityTxType } from "./activity";
/** Serializable row for IndexedDB (no bigint). */
export type StoredActivityTx = {
    id: string;
    /** Lowercase owner address this tx was indexed for. */
    account: string;
    network: string;
    type: ActivityTxType;
    label: string;
    txHash: Hex;
    blockNumber: string;
    logIndex: number;
    counterpart?: Address;
    valueWei?: string;
    detail?: string;
    node?: Address;
    role?: ActivityTx["role"];
    syncedAt: string;
};
export type ActivitySyncCursor = {
    id: string;
    account: string;
    network: string;
    lastBlock: string;
    syncedAt: string;
    rowCount: number;
};
export declare function syncKey(account: Address, network: string): string;
export declare function activityToStored(tx: ActivityTx, account: Address, network: string): StoredActivityTx;
export declare function storedToActivity(row: StoredActivityTx): ActivityTx;
/** Browser IndexedDB cache of on-chain activity per account. */
export declare class IndexedDbActivityStore {
    list(account: Address, network?: string): Promise<StoredActivityTx[]>;
    putMany(rows: StoredActivityTx[]): Promise<void>;
    getSync(account: Address, network: string): Promise<ActivitySyncCursor | null>;
    setSync(cursor: Omit<ActivitySyncCursor, "id"> & {
        id?: string;
    }): Promise<void>;
    clearAccount(account: Address, network?: string): Promise<void>;
}
