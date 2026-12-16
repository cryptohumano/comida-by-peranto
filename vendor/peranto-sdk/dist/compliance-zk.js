"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scoreToBps = exports.codeToCountry = exports.countryToCode = void 0;
exports.allowlistCodes = allowlistCodes;
exports.computeAllowlistRoot = computeAllowlistRoot;
exports.verifyCommitmentOpening = verifyCommitmentOpening;
exports.proveComplianceGateAlgebraic = proveComplianceGateAlgebraic;
exports.verifyComplianceGatePublic = verifyComplianceGatePublic;
const commitment_1 = require("./commitment");
Object.defineProperty(exports, "codeToCountry", { enumerable: true, get: function () { return commitment_1.codeToCountry; } });
Object.defineProperty(exports, "countryToCode", { enumerable: true, get: function () { return commitment_1.countryToCode; } });
Object.defineProperty(exports, "scoreToBps", { enumerable: true, get: function () { return commitment_1.scoreToBps; } });
const poseidon_1 = require("./poseidon");
/** Sorted unique country codes padded to ALLOWLIST_MAX (0-fill). */
function allowlistCodes(allowlist) {
    const codes = [
        ...new Set(allowlist.map((c) => (0, commitment_1.countryToCode)(c)).filter((n) => n > 0)),
    ].sort((a, b) => a - b);
    if (codes.length > poseidon_1.ALLOWLIST_MAX) {
        throw new Error(`allowlist longer than ${poseidon_1.ALLOWLIST_MAX}`);
    }
    const padded = codes.slice();
    while (padded.length < poseidon_1.ALLOWLIST_MAX)
        padded.push(0);
    return padded;
}
/** Poseidon-8 of padded allowlist codes — public policy root for the Noir gate. */
function computeAllowlistRoot(allowlist) {
    return (0, poseidon_1.fieldToHex)((0, poseidon_1.poseidon8)(allowlistCodes(allowlist).map((c) => (0, poseidon_1.toField)(c))));
}
function countryInAllowlist(country, allowlist) {
    const set = new Set(allowlist.map((c) => c.trim().toUpperCase()));
    return set.has(country.trim().toUpperCase());
}
function verifyCommitmentOpening(input, expected) {
    return (0, commitment_1.computeClaimsCommitment)(input).toLowerCase() === expected.toLowerCase();
}
/**
 * Build an algebraic compliance proof (for tests / holder self-check).
 * Curators should prefer honk mode so witnesses never leave the wallet.
 */
function proveComplianceGateAlgebraic(witness, policy) {
    const liveOk = verifyCommitmentOpening({
        schemaKind: commitment_1.CLAIMS_SCHEMA_KIND.Liveness,
        countryCode: 0,
        scoreBps: witness.live.scoreBps,
        expiresAtUnix: witness.live.expiresAtUnix,
        subject: witness.live.subject,
        salt: witness.live.salt,
    }, witness.live.commitment);
    const resOk = verifyCommitmentOpening({
        schemaKind: commitment_1.CLAIMS_SCHEMA_KIND.Residence,
        countryCode: (0, commitment_1.countryToCode)(witness.residence.country),
        scoreBps: 0,
        expiresAtUnix: witness.residence.expiresAtUnix,
        subject: witness.residence.subject,
        salt: witness.residence.salt,
    }, witness.residence.commitment);
    if (!liveOk || !resOk) {
        throw new Error("commitment opening failed");
    }
    if (witness.live.expiresAtUnix < policy.now) {
        throw new Error("liveness expired");
    }
    if (witness.residence.expiresAtUnix < policy.now) {
        throw new Error("residence expired");
    }
    if (witness.live.scoreBps < policy.minScoreBps) {
        throw new Error("liveness score below policy");
    }
    if (!countryInAllowlist(witness.residence.country, policy.allowlist)) {
        throw new Error("country not in allowlist");
    }
    if (witness.live.subject.toLowerCase() !==
        witness.residence.subject.toLowerCase()) {
        throw new Error("subject mismatch");
    }
    return {
        mode: "algebraic",
        publicSignals: {
            liveCommitment: witness.live.commitment,
            resCommitment: witness.residence.commitment,
            minScoreBps: policy.minScoreBps,
            allowlistRoot: computeAllowlistRoot(policy.allowlist),
            now: policy.now,
            liveCredHash: witness.live.credHash,
            resCredHash: witness.residence.credHash,
        },
        _debugWitness: witness,
    };
}
/**
 * Verify algebraic proof against policy + expected on-chain commitments.
 * Does not accept _debugWitness from untrusted parties — openings must be
 * re-derived only in honk mode. Algebraic verify requires matching
 * publicSignals to registry commitments and policy root/now/score.
 */
function verifyComplianceGatePublic(proof, expected) {
    const p = proof.publicSignals;
    if (p.liveCommitment.toLowerCase() !== expected.liveCommitment.toLowerCase()) {
        return { ok: false, error: "liveCommitment mismatch" };
    }
    if (p.resCommitment.toLowerCase() !== expected.resCommitment.toLowerCase()) {
        return { ok: false, error: "resCommitment mismatch" };
    }
    if (p.minScoreBps !== expected.policy.minScoreBps) {
        return { ok: false, error: "minScoreBps mismatch" };
    }
    const root = computeAllowlistRoot(expected.policy.allowlist);
    if (p.allowlistRoot.toLowerCase() !== root.toLowerCase()) {
        return { ok: false, error: "allowlistRoot mismatch" };
    }
    if (p.now < expected.policy.now) {
        return { ok: false, error: "stale now signal" };
    }
    if (proof.mode === "algebraic") {
        // Algebraic proofs must not be trusted from remote parties without witness.
        // Self-check path: re-run policy on _debugWitness if present.
        const w = proof._debugWitness;
        if (!w) {
            return {
                ok: false,
                error: "algebraic proof without witness — use honk for remote verify",
            };
        }
        try {
            proveComplianceGateAlgebraic(w, expected.policy);
            return { ok: true };
        }
        catch (e) {
            return { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
    }
    return {
        ok: false,
        error: "honk verify requires @peranto/zk-compliance (Noir + bb)",
    };
}
