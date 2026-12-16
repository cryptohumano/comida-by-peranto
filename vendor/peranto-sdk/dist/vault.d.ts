import type { Address, Hex } from "viem";
/** Shared shape for JWT vault entries (Aura / IndexedDB / CLI). */
export type VaultCredential = {
    id: string;
    jwt: string;
    credHash: Hex;
    schemaKey: string;
    subjectDid: string;
    issuerDid: string;
    storedAt: string;
    label?: string;
};
export type VaultIdentity = {
    address: Address;
    did: string;
    privateKey?: Hex;
    mnemonic?: string;
};
/** Browser IndexedDB keystore for JWT VCs (PWA / portal without Aura). */
export declare class IndexedDbVault {
    list(): Promise<VaultCredential[]>;
    put(cred: VaultCredential): Promise<void>;
    remove(id: string): Promise<void>;
    clear(): Promise<void>;
}
export declare function vaultIdFromHash(credHash: string): string;
