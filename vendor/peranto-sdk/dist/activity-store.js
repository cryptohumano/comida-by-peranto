"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IndexedDbActivityStore = void 0;
exports.syncKey = syncKey;
exports.activityToStored = activityToStored;
exports.storedToActivity = storedToActivity;
const IDB_NAME = "peranto-activity-v1";
const STORE_TXS = "txs";
const STORE_SYNC = "sync";
const DB_VERSION = 1;
function openDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB no disponible"));
            return;
        }
        const req = indexedDB.open(IDB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_TXS)) {
                const store = db.createObjectStore(STORE_TXS, { keyPath: "id" });
                store.createIndex("byAccount", "account", { unique: false });
                store.createIndex("byAccountNetwork", ["account", "network"], {
                    unique: false,
                });
            }
            if (!db.objectStoreNames.contains(STORE_SYNC)) {
                db.createObjectStore(STORE_SYNC, { keyPath: "id" });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IDB open failed"));
    });
}
function idbReq(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IDB request failed"));
    });
}
function waitTx(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IDB tx failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IDB tx aborted"));
    });
}
function syncKey(account, network) {
    return `${account.toLowerCase()}::${network}`;
}
function activityToStored(tx, account, network) {
    return {
        id: `${account.toLowerCase()}::${network}::${tx.id}`,
        account: account.toLowerCase(),
        network,
        type: tx.type,
        label: tx.label,
        txHash: tx.txHash,
        blockNumber: tx.blockNumber.toString(),
        logIndex: tx.logIndex,
        counterpart: tx.counterpart,
        valueWei: tx.valueWei !== undefined ? tx.valueWei.toString() : undefined,
        detail: tx.detail,
        node: tx.node,
        role: tx.role,
        syncedAt: new Date().toISOString(),
    };
}
function storedToActivity(row) {
    return {
        id: row.id,
        type: row.type,
        label: row.label,
        txHash: row.txHash,
        blockNumber: BigInt(row.blockNumber),
        logIndex: row.logIndex,
        counterpart: row.counterpart,
        valueWei: row.valueWei !== undefined ? BigInt(row.valueWei) : undefined,
        detail: row.detail,
        node: row.node,
        role: row.role,
    };
}
/** Browser IndexedDB cache of on-chain activity per account. */
class IndexedDbActivityStore {
    async list(account, network) {
        const db = await openDb();
        const tx = db.transaction(STORE_TXS, "readonly");
        const store = tx.objectStore(STORE_TXS);
        const acc = account.toLowerCase();
        let rows;
        if (network) {
            const idx = store.index("byAccountNetwork");
            rows = (await idbReq(idx.getAll(IDBKeyRange.only([acc, network]))));
        }
        else {
            const idx = store.index("byAccount");
            rows = (await idbReq(idx.getAll(acc)));
        }
        await waitTx(tx);
        db.close();
        rows.sort((a, b) => {
            const ba = BigInt(a.blockNumber);
            const bb = BigInt(b.blockNumber);
            if (ba === bb)
                return b.logIndex - a.logIndex;
            return ba > bb ? -1 : 1;
        });
        return rows;
    }
    async putMany(rows) {
        if (rows.length === 0)
            return;
        const db = await openDb();
        const tx = db.transaction(STORE_TXS, "readwrite");
        const store = tx.objectStore(STORE_TXS);
        for (const row of rows) {
            store.put(row);
        }
        await waitTx(tx);
        db.close();
    }
    async getSync(account, network) {
        const db = await openDb();
        const tx = db.transaction(STORE_SYNC, "readonly");
        const row = (await idbReq(tx.objectStore(STORE_SYNC).get(syncKey(account, network))));
        await waitTx(tx);
        db.close();
        return row ?? null;
    }
    async setSync(cursor) {
        const id = cursor.id ?? syncKey(cursor.account, cursor.network);
        const db = await openDb();
        const tx = db.transaction(STORE_SYNC, "readwrite");
        tx.objectStore(STORE_SYNC).put({ ...cursor, id, account: cursor.account });
        await waitTx(tx);
        db.close();
    }
    async clearAccount(account, network) {
        const rows = await this.list(account, network);
        const db = await openDb();
        const tx = db.transaction([STORE_TXS, STORE_SYNC], "readwrite");
        const store = tx.objectStore(STORE_TXS);
        for (const row of rows) {
            store.delete(row.id);
        }
        if (network) {
            tx.objectStore(STORE_SYNC).delete(syncKey(account, network));
        }
        await waitTx(tx);
        db.close();
    }
}
exports.IndexedDbActivityStore = IndexedDbActivityStore;
