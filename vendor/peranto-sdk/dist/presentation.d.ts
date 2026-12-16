/**
 * Peranto presentations — full credential share or selective claims (no JWT).
 *
 * Claims mode: holder discloses a subset of credentialSubject fields and signs
 * challenge+credHash+claims. Verifier checks holder control of DID; issuer
 * binding of those claims requires the full JWT (credential mode) or future SD-JWT/ZKP.
 */
import type { Address, Hex } from "viem";
export type PresentationMode = "credential" | "claims";
export type PerantoCredentialPresentation = {
    type: "PerantoCredentialPresentation";
    mode: "credential";
    holderDid: string;
    holderAddress: Address;
    challenge: string;
    origin?: string;
    credential: {
        jwt: string;
        credHash: Hex;
        schemaKey: string;
        issuerDid: string;
        subjectDid: string;
        label?: string;
    };
    proof: PresentationProof;
};
export type PerantoClaimsPresentation = {
    type: "PerantoClaimsPresentation";
    mode: "claims";
    holderDid: string;
    holderAddress: Address;
    challenge: string;
    origin?: string;
    /** Commitment to the full JWT kept in the vault (not revealed). */
    credHash: Hex;
    schemaKey: string;
    issuerDid: string;
    subjectDid: string;
    label?: string;
    /** Subset of credentialSubject (no `id`). */
    disclosedClaims: Record<string, unknown>;
    proof: PresentationProof;
};
export type PerantoPresentation = PerantoCredentialPresentation | PerantoClaimsPresentation;
export type PresentationProof = {
    type: "EcdsaSecp256k1Signature2019";
    created: string;
    verificationMethod: string;
    challenge: string;
    proofValue: Hex;
    message: string;
};
export type VerifyPresentationResult = {
    ok: boolean;
    mode?: PresentationMode;
    holderDid?: string;
    holderAddress?: Address;
    challenge?: string;
    schemaKey?: string;
    credHash?: Hex;
    /** Claims the verifier may use (from disclose or full JWT subject). */
    claims?: Record<string, unknown>;
    jwtValid?: boolean;
    error?: string;
};
/** Stable JSON for signing (sorted keys, no spaces). */
export declare function canonicalizeClaims(claims: Record<string, unknown>): string;
export declare function buildCredentialShareMessage(challenge: string, credHash: string): string;
export declare function buildClaimsShareMessage(challenge: string, credHash: string, disclosedClaims: Record<string, unknown>): string;
export declare function claimsFromJwt(jwt: string): Record<string, unknown>;
export declare function pickDisclosedClaims(all: Record<string, unknown>, keys: string[]): Record<string, unknown>;
export declare function createCredentialPresentation(params: {
    holderPrivateKey: Hex;
    holderDid: string;
    challenge: string;
    origin?: string;
    credential: {
        jwt: string;
        credHash: Hex;
        schemaKey: string;
        issuerDid: string;
        subjectDid: string;
        label?: string;
    };
}): Promise<PerantoCredentialPresentation>;
export declare function createClaimsPresentation(params: {
    holderPrivateKey: Hex;
    holderDid: string;
    challenge: string;
    origin?: string;
    jwt: string;
    credHash: Hex;
    schemaKey: string;
    issuerDid: string;
    subjectDid: string;
    label?: string;
    disclose: string[];
}): Promise<PerantoClaimsPresentation>;
export declare function verifyPresentation(presentation: unknown, opts?: {
    expectedChallenge?: string;
    expectedOrigin?: string;
    /** If set, holder DID must match. */
    expectedHolderDid?: string;
}): Promise<VerifyPresentationResult>;
