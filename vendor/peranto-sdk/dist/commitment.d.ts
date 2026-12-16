/**
 * Claims commitment for compliance VCs (liveness / residence).
 * Stored on-chain via CredentialStatusRegistry.anchorV2; opened in ZK gate.
 *
 * Poseidon-128 / Circom (Noir `hash_7`), domain-separated:
 *   H = poseidon7(version=2, schemaKind, countryCode, scoreBps, expiresAtUnix, subject, salt)
 *
 * schemaKind: 1 = Liveness, 2 = Residence
 * countryCode: ISO alpha-2 packed (MX → 1324); 0 if unused
 * scoreBps: score * 10000 (e.g. 0.95 → 9500); 0 if unused
 * salt/subject reduced into BN254 Fr
 */
import { type Address, type Hex } from "viem";
export declare const CLAIMS_SCHEMA_KIND: {
    readonly Liveness: 1n;
    readonly Residence: 2n;
};
export type ClaimsCommitmentInput = {
    schemaKind: bigint;
    countryCode: number;
    scoreBps: number;
    expiresAtUnix: number;
    subject: Address;
    salt: Hex;
};
/** Encode ISO 3166-1 alpha-2 → uint (MX → 1324). */
export declare function countryToCode(country: string): number;
export declare function codeToCountry(code: number): string;
export declare function scoreToBps(score: number | string): number;
export declare function expiresAtToUnix(expiresAt: string | number | Date): number;
export declare function computeClaimsCommitment(input: ClaimsCommitmentInput): Hex;
export declare function randomSalt(): Hex;
export declare const DEFAULT_TTL_SECONDS: {
    readonly liveness: number;
    readonly residence: number;
};
export declare function buildLivenessCommitment(params: {
    score: number | string;
    expiresAt: string | number | Date;
    subject: Address;
    salt?: Hex;
}): {
    commitment: Hex;
    salt: Hex;
    expiresAtUnix: number;
    scoreBps: number;
};
export declare function buildResidenceCommitment(params: {
    country: string;
    expiresAt: string | number | Date;
    subject: Address;
    salt?: Hex;
}): {
    commitment: Hex;
    salt: Hex;
    expiresAtUnix: number;
    countryCode: number;
};
