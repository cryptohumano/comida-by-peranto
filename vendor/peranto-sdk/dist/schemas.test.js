"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const did_1 = require("./did");
const schemas_1 = require("./schemas");
(0, node_test_1.default)("SCHEMA_KEYS are stable keccak ids", () => {
    strict_1.default.equal(schemas_1.SCHEMA_KEYS.LivenessCheck, "peranto:LivenessCheck:v1");
    strict_1.default.equal(schemas_1.SCHEMA_KEYS.ProofOfResidence, "peranto:ProofOfResidence:v1");
    strict_1.default.equal(schemas_1.SCHEMA_KEYS.DomainLinkage, "peranto:DomainLinkage:v1");
    strict_1.default.match((0, did_1.schemaIdFromKey)(schemas_1.SCHEMA_KEYS.LivenessCheck), /^0x[0-9a-f]{64}$/i);
    strict_1.default.notEqual((0, did_1.schemaIdFromKey)(schemas_1.SCHEMA_KEYS.LivenessCheck), (0, did_1.schemaIdFromKey)(schemas_1.SCHEMA_KEYS.ProofOfResidence));
});
(0, node_test_1.default)("CREDENTIAL_STATUS matches on-chain enum", () => {
    strict_1.default.equal(schemas_1.CREDENTIAL_STATUS.None, 0);
    strict_1.default.equal(schemas_1.CREDENTIAL_STATUS.Active, 1);
    strict_1.default.equal(schemas_1.CREDENTIAL_STATUS.Revoked, 2);
});
(0, node_test_1.default)("compliance claim shapes are assignable", () => {
    const live = {
        provider: "didit",
        score: 0.97,
        checkedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400_000).toISOString(),
    };
    const res = {
        country: "MX",
        docType: "utility",
        issuedWithinDays: 12,
        checkedAt: live.checkedAt,
        expiresAt: live.expiresAt,
        provider: "didit",
        region: "JAL",
    };
    strict_1.default.equal(live.provider, "didit");
    strict_1.default.equal(res.country.length, 2);
});
