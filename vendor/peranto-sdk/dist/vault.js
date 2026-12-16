"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IndexedDbVault = void 0;
exports.vaultIdFromHash = vaultIdFromHash;
const IDB_NAME = "peranto-vault-v1";
const STORE = "credentials";
const META = "meta";
function openDb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("IndexedDB no disponible"));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE, { keyPath: "id" });
            }
            if (!db.objectStoreNames.contains(META)) {
                db.createObjectStore(META);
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
/** Browser IndexedDB keystore for JWT VCs (PWA / portal without Aura). */
class IndexedDbVault {
    async list() {
        const db = await openDb();
        const tx = db.transaction(STORE, "readonly");
        const all = await idbReq(tx.objectStore(STORE).getAll());
        db.close();
        return all ?? [];
    }
    async put(cred) {
        const db = await openDb();
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(cred);
        await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error("put failed"));
        });
        db.close();
    }
    async remove(id) {
        const db = await openDb();
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error("delete failed"));
        });
        db.close();
    }
    async clear() {
        const db = await openDb();
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).clear();
        await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error("clear failed"));
        });
        db.close();
    }
}
exports.IndexedDbVault = IndexedDbVault;
function vaultIdFromHash(credHash) {
    return credHash.toLowerCase();
}
