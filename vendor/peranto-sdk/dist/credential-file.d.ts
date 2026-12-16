/**
 * Portable Peranto credential file (JSON) for backup / import outside Aura.
 * The authoritative credential remains the JWT; this wraps metadata for humans & tools.
 */
import { type Hex } from "viem";
export declare const PERANTO_CREDENTIAL_FORMAT: "peranto-credential";
export declare const PERANTO_CREDENTIAL_VERSION: 1;
export type PerantoCredentialFile = {
    format: typeof PERANTO_CREDENTIAL_FORMAT;
    version: typeof PERANTO_CREDENTIAL_VERSION;
    schemaKey: string;
    credHash: Hex;
    issuerDid: string;
    subjectDid: string;
    label: string;
    exportedAt: string;
    /** Compact JWT-VC (ES256K). This is what verification uses. */
    jwt: string;
};
export declare function buildCredentialFile(input: {
    jwt: string;
    label?: string;
    schemaKey?: string;
    credHash?: Hex;
    issuerDid?: string;
    subjectDid?: string;
}): PerantoCredentialFile;
/** Prefer async hash from verify when possible. */
export declare function buildCredentialFileVerified(input: {
    jwt: string;
    label?: string;
    schemaKey?: string;
}): Promise<PerantoCredentialFile>;
export declare function credentialFileToJson(file: PerantoCredentialFile): string;
/**
 * Accepts:
 * - PerantoCredentialFile JSON
 * - raw JWT string
 * - JSON with a top-level `jwt` field
 */
export declare function parseCredentialImport(raw: string): {
    jwt: string;
    label?: string;
    schemaKey?: string;
};
export declare function downloadCredentialJson(file: PerantoCredentialFile, filename?: string): void;
