"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ALLOWLIST_MAX = exports.CLAIMS_COMMIT_VERSION = exports.BN254_FR = void 0;
exports.toField = toField;
exports.fieldToHex = fieldToHex;
exports.poseidon7 = poseidon7;
exports.poseidon8 = poseidon8;
/**
 * Circom/Noir Poseidon-128 (x^5) over BN254 — matches
 * `poseidon::poseidon::bn254::hash_N` (noir-lang/poseidon).
 */
const poseidon_lite_1 = require("poseidon-lite");
/** BN254 scalar field (same as Noir Field / Barretenberg Fr). */
exports.BN254_FR = 21888242871839275222246405745257275088548364400416034343698204167893073703225n;
/** Domain separator for Poseidon-era claims commitments (keccak era was implicit). */
exports.CLAIMS_COMMIT_VERSION = 2n;
exports.ALLOWLIST_MAX = 8;
function toField(value) {
    const n = typeof value === "bigint"
        ? value
        : typeof value === "number"
            ? BigInt(value)
            : BigInt(value);
    const mod = n % exports.BN254_FR;
    return mod < 0n ? mod + exports.BN254_FR : mod;
}
function fieldToHex(n) {
    const f = toField(n);
    return `0x${f.toString(16).padStart(64, "0")}`;
}
function poseidon7(inputs) {
    if (inputs.length !== 7)
        throw new Error("poseidon7: expected 7 fields");
    return BigInt((0, poseidon_lite_1.poseidon7)(inputs.map((x) => toField(x))));
}
function poseidon8(inputs) {
    if (inputs.length !== 8)
        throw new Error("poseidon8: expected 8 fields");
    return BigInt((0, poseidon_lite_1.poseidon8)(inputs.map((x) => toField(x))));
}
