/**
 * Compliance ZK gate — prove notExpired ∧ score≥T ∧ country∈allowlist
 * without revealing claims to the curator.
 *
 * Modes:
 * - algebraic: holder-side / tests (opens commitment locally; not for curator UI)
 * - honk: Noir + Barretenberg UltraHonk (`@peranto/zk-compliance`)
 */
import type { Address, Hex } from "viem";
import { codeToCountry, countryToCode, scoreToBps, type ClaimsCommitmentInput } from "./commitment";
export type CompliancePolicy = {
    minScoreBps: number;
    /** ISO alpha-2 allowlist */
    allowlist: string[];
    /** Unix seconds — typically Date.now()/1000 */
    now: number;
};
export type ComplianceWitness = {
    live: {
        scoreBps: number;
        expiresAtUnix: number;
        subject: Address;
        salt: Hex;
        commitment: Hex;
        credHash: Hex;
    };
    residence: {
        country: string;
        expiresAtUnix: number;
        subject: Address;
        salt: Hex;
        commitment: Hex;
        credHash: Hex;
    };
};
export type ComplianceGatePublicSignals = {
    liveCommitment: Hex;
    resCommitment: Hex;
    minScoreBps: number;
    allowlistRoot: Hex;
    now: number;
    liveCredHash: Hex;
    resCredHash: Hex;
};
export type ComplianceGateProof = {
    mode: "algebraic" | "honk";
    publicSignals: ComplianceGatePublicSignals;
    /** UltraHonk proof bytes / JSON when mode=honk */
    proof?: unknown;
    /** Only present in algebraic mode (never send to curator) */
    _debugWitness?: ComplianceWitness;
};
/** Sorted unique country codes padded to ALLOWLIST_MAX (0-fill). */
export declare function allowlistCodes(allowlist: string[]): number[];
/** Poseidon-8 of padded allowlist codes — public policy root for the Noir gate. */
export declare function computeAllowlistRoot(allowlist: string[]): Hex;
export declare function verifyCommitmentOpening(input: ClaimsCommitmentInput, expected: Hex): boolean;
/**
 * Build an algebraic compliance proof (for tests / holder self-check).
 * Curators should prefer honk mode so witnesses never leave the wallet.
 */
export declare function proveComplianceGateAlgebraic(witness: ComplianceWitness, policy: CompliancePolicy): ComplianceGateProof;
export type VerifyComplianceGateResult = {
    ok: boolean;
    error?: string;
};
/**
 * Verify algebraic proof against policy + expected on-chain commitments.
 * Does not accept _debugWitness from untrusted parties — openings must be
 * re-derived only in honk mode. Algebraic verify requires matching
 * publicSignals to registry commitments and policy root/now/score.
 */
export declare function verifyComplianceGatePublic(proof: ComplianceGateProof, expected: {
    liveCommitment: Hex;
    resCommitment: Hex;
    policy: CompliancePolicy;
}): VerifyComplianceGateResult;
export { countryToCode, codeToCountry, scoreToBps };
