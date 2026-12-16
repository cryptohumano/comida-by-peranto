"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_TTL_SECONDS = exports.CLAIMS_SCHEMA_KIND = void 0;
exports.countryToCode = countryToCode;
exports.codeToCountry = codeToCountry;
exports.scoreToBps = scoreToBps;
exports.expiresAtToUnix = expiresAtToUnix;
exports.computeClaimsCommitment = computeClaimsCommitment;
exports.randomSalt = randomSalt;
exports.buildLivenessCommitment = buildLivenessCommitment;
exports.buildResidenceCommitment = buildResidenceCommitment;
const poseidon_1 = require("./poseidon");
exports.CLAIMS_SCHEMA_KIND = {
    Liveness: 1n,
    Residence: 2n,
};
/** Encode ISO 3166-1 alpha-2 → uint (MX → 1324). */
function countryToCode(country) {
    const c = country.trim().toUpperCase();
    if (c.length !== 2)
        return 0;
    const a = c.charCodeAt(0) - 64; // A=1
    const b = c.charCodeAt(1) - 64;
    if (a < 1 || a > 26 || b < 1 || b > 26)
        return 0;
    return a * 100 + b;
}
function codeToCountry(code) {
    if (code <= 0)
        return "";
    const a = Math.floor(code / 100);
    const b = code % 100;
    if (a < 1 || a > 26 || b < 1 || b > 26)
        return "";
    return String.fromCharCode(64 + a, 64 + b);
}
function scoreToBps(score) {
    const n = typeof score === "string" ? Number(score) : score;
    if (!Number.isFinite(n))
        return 0;
    // Accept already-bps (>= 1 and integer-ish > 1) or 0..1 fraction
    if (n > 1)
        return Math.round(n);
    return Math.round(n * 10_000);
}
function expiresAtToUnix(expiresAt) {
    if (typeof expiresAt === "number")
        return Math.floor(expiresAt);
    const t = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(expiresAt);
    if (!Number.isFinite(t))
        throw new Error("invalid expiresAt");
    return Math.floor(t / 1000);
}
function computeClaimsCommitment(input) {
    return (0, poseidon_1.fieldToHex)((0, poseidon_1.poseidon7)([
        poseidon_1.CLAIMS_COMMIT_VERSION,
        (0, poseidon_1.toField)(input.schemaKind),
        (0, poseidon_1.toField)(input.countryCode),
        (0, poseidon_1.toField)(input.scoreBps),
        (0, poseidon_1.toField)(input.expiresAtUnix),
        (0, poseidon_1.toField)(input.subject),
        (0, poseidon_1.toField)(input.salt),
    ]));
}
function randomSalt() {
    const bytes = new Uint8Array(32);
    if (typeof globalThis.crypto?.getRandomValues === "function") {
        globalThis.crypto.getRandomValues(bytes);
    }
    else {
        for (let i = 0; i < 32; i++)
            bytes[i] = Math.floor(Math.random() * 256);
    }
    // Keep salt inside BN254 Fr so it is a valid Noir Field witness.
    bytes[0] = 0;
    return (`0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`);
}
exports.DEFAULT_TTL_SECONDS = {
    liveness: 30 * 24 * 60 * 60,
    residence: 90 * 24 * 60 * 60,
};
function buildLivenessCommitment(params) {
    const salt = params.salt ?? randomSalt();
    const expiresAtUnix = expiresAtToUnix(params.expiresAt);
    const scoreBps = scoreToBps(params.score);
    const commitment = computeClaimsCommitment({
        schemaKind: exports.CLAIMS_SCHEMA_KIND.Liveness,
        countryCode: 0,
        scoreBps,
        expiresAtUnix,
        subject: params.subject,
        salt,
    });
    return { commitment, salt, expiresAtUnix, scoreBps };
}
function buildResidenceCommitment(params) {
    const salt = params.salt ?? randomSalt();
    const expiresAtUnix = expiresAtToUnix(params.expiresAt);
    const countryCode = countryToCode(params.country);
    const commitment = computeClaimsCommitment({
        schemaKind: exports.CLAIMS_SCHEMA_KIND.Residence,
        countryCode,
        scoreBps: 0,
        expiresAtUnix,
        subject: params.subject,
        salt,
    });
    return { commitment, salt, expiresAtUnix, countryCode };
}
