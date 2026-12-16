"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const commitment_ts_1 = require("./commitment.ts");
const compliance_zk_ts_1 = require("./compliance-zk.ts");
const subject = "0x1234567890123456789012345678901234567890";
(0, node_test_1.describe)("claims commitment", () => {
    (0, node_test_1.it)("is deterministic", () => {
        const salt = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        const a = (0, commitment_ts_1.buildLivenessCommitment)({
            score: 0.95,
            expiresAt: 1_700_000_000,
            subject,
            salt,
        });
        const b = (0, commitment_ts_1.computeClaimsCommitment)({
            schemaKind: commitment_ts_1.CLAIMS_SCHEMA_KIND.Liveness,
            countryCode: 0,
            scoreBps: 9500,
            expiresAtUnix: 1_700_000_000,
            subject,
            salt,
        });
        strict_1.default.equal(a.commitment, b);
        strict_1.default.equal(a.scoreBps, 9500);
        strict_1.default.match(a.commitment, /^0x[0-9a-f]{64}$/i);
        strict_1.default.notEqual(a.commitment, "0x0000000000000000000000000000000000000000000000000000000000000000");
    });
    (0, node_test_1.it)("encodes country MX", () => {
        strict_1.default.equal((0, commitment_ts_1.countryToCode)("MX"), 1324);
    });
});
(0, node_test_1.describe)("compliance algebraic gate", () => {
    (0, node_test_1.it)("proves and verifies allowlisted residence + liveness", () => {
        const now = 1_700_000_000;
        const live = (0, commitment_ts_1.buildLivenessCommitment)({
            score: 0.97,
            expiresAt: now + 86400,
            subject,
        });
        const res = (0, commitment_ts_1.buildResidenceCommitment)({
            country: "MX",
            expiresAt: now + 86400 * 30,
            subject,
        });
        const witness = {
            live: {
                scoreBps: live.scoreBps,
                expiresAtUnix: live.expiresAtUnix,
                subject,
                salt: live.salt,
                commitment: live.commitment,
                credHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
            },
            residence: {
                country: "MX",
                expiresAtUnix: res.expiresAtUnix,
                subject,
                salt: res.salt,
                commitment: res.commitment,
                credHash: "0x2222222222222222222222222222222222222222222222222222222222222222",
            },
        };
        const policy = {
            minScoreBps: 9000,
            allowlist: ["MX", "CO", "AR"],
            now,
        };
        const proof = (0, compliance_zk_ts_1.proveComplianceGateAlgebraic)(witness, policy);
        strict_1.default.equal(proof.mode, "algebraic");
        strict_1.default.equal(proof.publicSignals.allowlistRoot, (0, compliance_zk_ts_1.computeAllowlistRoot)(policy.allowlist));
        const v = (0, compliance_zk_ts_1.verifyComplianceGatePublic)(proof, {
            liveCommitment: live.commitment,
            resCommitment: res.commitment,
            policy,
        });
        strict_1.default.equal(v.ok, true);
    });
    (0, node_test_1.it)("rejects country outside allowlist", () => {
        const now = 1_700_000_000;
        const live = (0, commitment_ts_1.buildLivenessCommitment)({
            score: 0.99,
            expiresAt: now + 100,
            subject,
        });
        const res = (0, commitment_ts_1.buildResidenceCommitment)({
            country: "RU",
            expiresAt: now + 100,
            subject,
        });
        strict_1.default.throws(() => (0, compliance_zk_ts_1.proveComplianceGateAlgebraic)({
            live: {
                scoreBps: live.scoreBps,
                expiresAtUnix: live.expiresAtUnix,
                subject,
                salt: live.salt,
                commitment: live.commitment,
                credHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
            },
            residence: {
                country: "RU",
                expiresAtUnix: res.expiresAtUnix,
                subject,
                salt: res.salt,
                commitment: res.commitment,
                credHash: "0x2222222222222222222222222222222222222222222222222222222222222222",
            },
        }, { minScoreBps: 1, allowlist: ["MX"], now }));
    });
});
