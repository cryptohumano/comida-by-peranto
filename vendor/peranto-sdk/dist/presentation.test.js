"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
const vc_1 = require("./vc");
const presentation_1 = require("./presentation");
(0, node_test_1.describe)("presentation", () => {
    (0, node_test_1.it)("verifies full credential presentation", async () => {
        const issuerKey = (0, accounts_1.generatePrivateKey)();
        const holderKey = (0, accounts_1.generatePrivateKey)();
        const holder = (0, accounts_1.privateKeyToAccount)(holderKey);
        const network = "paseo";
        const issued = await (0, vc_1.issueJwtCredential)({
            issuerPrivateKey: issuerKey,
            network,
            subjectAddress: holder.address,
            schemaKey: "peranto:LivenessCheck:v1",
            credentialType: "LivenessCheck",
            claims: { provider: "test", livenessScore: 0.9 },
        });
        const challenge = "chal-1";
        const pres = await (0, presentation_1.createCredentialPresentation)({
            holderPrivateKey: holderKey,
            holderDid: (0, did_1.formatDid)(network, holder.address),
            challenge,
            credential: {
                jwt: issued.jwt,
                credHash: issued.credHash,
                schemaKey: issued.schemaKey,
                issuerDid: issued.issuerDid,
                subjectDid: issued.subjectDid,
            },
        });
        const v = await (0, presentation_1.verifyPresentation)(pres, { expectedChallenge: challenge });
        strict_1.default.equal(v.ok, true);
        strict_1.default.equal(v.mode, "credential");
        strict_1.default.equal(v.jwtValid, true);
        strict_1.default.equal(v.claims?.livenessScore, 0.9);
    });
    (0, node_test_1.it)("verifies selective claims without JWT", async () => {
        const issuerKey = (0, accounts_1.generatePrivateKey)();
        const holderKey = (0, accounts_1.generatePrivateKey)();
        const holder = (0, accounts_1.privateKeyToAccount)(holderKey);
        const network = "paseo";
        const issued = await (0, vc_1.issueJwtCredential)({
            issuerPrivateKey: issuerKey,
            network,
            subjectAddress: holder.address,
            schemaKey: "peranto:ProofOfResidence:v1",
            credentialType: "ProofOfResidence",
            claims: { country: "MX", region: "CDMX", docType: "utility" },
        });
        const challenge = "chal-2";
        const pres = await (0, presentation_1.createClaimsPresentation)({
            holderPrivateKey: holderKey,
            holderDid: (0, did_1.formatDid)(network, holder.address),
            challenge,
            jwt: issued.jwt,
            credHash: issued.credHash,
            schemaKey: issued.schemaKey,
            issuerDid: issued.issuerDid,
            subjectDid: issued.subjectDid,
            disclose: ["country"],
        });
        strict_1.default.equal("jwt" in pres, false);
        strict_1.default.deepEqual(pres.disclosedClaims, { country: "MX" });
        const v = await (0, presentation_1.verifyPresentation)(pres, { expectedChallenge: challenge });
        strict_1.default.equal(v.ok, true);
        strict_1.default.equal(v.mode, "claims");
        strict_1.default.deepEqual(v.claims, { country: "MX" });
        strict_1.default.equal(v.jwtValid, undefined);
    });
});
