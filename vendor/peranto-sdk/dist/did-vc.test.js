"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
const vc_1 = require("./vc");
const wallet_1 = require("./wallet");
(0, node_test_1.default)("create and parse did:peranto", () => {
    const id = (0, did_1.createIdentity)("hardhat");
    strict_1.default.match(id.did, /^did:peranto:hardhat:0x/);
    const parsed = (0, did_1.parseDid)(id.did);
    strict_1.default.equal(parsed.address.toLowerCase(), id.address.toLowerCase());
});
(0, node_test_1.default)("resolveDidDocument projects svc delegate to capabilityInvocation", () => {
    const id = (0, did_1.createIdentity)("hardhat");
    const delegate = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const doc = (0, did_1.resolveDidDocument)(id.did, false, [
        {
            id: `${id.did}#service-Website.blog`,
            type: "Website",
            serviceEndpoint: "https://blog.example",
            attrKey: "Website.blog",
        },
    ], [
        {
            delegateType: did_1.DELEGATE_TYPE_SVC,
            address: delegate,
            validTo: Math.floor(Date.now() / 1000) + 3600,
        },
    ]);
    strict_1.default.equal(doc.service?.length, 1);
    strict_1.default.ok(doc.capabilityInvocation?.length);
    strict_1.default.ok(doc.verificationMethod.length >= 2);
});
(0, node_test_1.default)("derivePurposeKeys stable hard paths", async () => {
    const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const keys = await (0, wallet_1.derivePurposeKeys)(mnemonic, "hardhat");
    strict_1.default.equal(keys.controller.path, wallet_1.ETH_PATH_CONTROLLER);
    strict_1.default.equal(keys.authentication.path, wallet_1.ETH_PATH_AUTHENTICATION);
    strict_1.default.equal(keys.assertion.path, wallet_1.ETH_PATH_ASSERTION);
    strict_1.default.equal(keys.keyAgreement.uriSuffix, wallet_1.KEY_AGREEMENT_URI_SUFFIX);
    strict_1.default.equal(keys.controller.address.toLowerCase(), "0x9858effd232b4033e47d90003d41ec34ecaeda94");
    strict_1.default.equal(keys.authentication.address.toLowerCase(), "0x6fac4d18c912343bf86fa7049364dd4e424ab9c0");
    strict_1.default.equal(keys.assertion.address.toLowerCase(), "0xb6716976a3ebe8d39aceb04372f22ff8e6802d7a");
    strict_1.default.equal(keys.keyAgreement.x25519PublicKey.toLowerCase(), "0xea3ce51f63b05228f16529dd665066b33f54a820426dab0aa49c0f429a7f1c10");
    strict_1.default.equal(keys.keyAgreement.publicKeyJwk.crv, "X25519");
});
(0, node_test_1.default)("resolveDidDocument projects purpose VMs", () => {
    const id = (0, did_1.createIdentity)("hardhat");
    const auth = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const assertAddr = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const doc = (0, did_1.resolveDidDocument)(id.did, false, undefined, undefined, [
        {
            relationship: "authentication",
            id: `${id.did}#key-authentication`,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            blockchainAccountId: `eip155:31337:${auth}`,
        },
        {
            relationship: "assertionMethod",
            id: `${id.did}#key-assertion`,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            blockchainAccountId: `eip155:31337:${assertAddr}`,
        },
        {
            relationship: "keyAgreement",
            id: `${id.did}#key-agreement`,
            type: "X25519KeyAgreementKey2020",
            publicKeyJwk: { kty: "OKP", crv: "X25519", x: "dGVzdA" },
        },
    ]);
    strict_1.default.ok(doc.authentication.includes(`${id.did}#controller`));
    strict_1.default.ok(doc.authentication.includes(`${id.did}#key-authentication`));
    strict_1.default.ok(doc.assertionMethod.includes(`${id.did}#key-assertion`));
    strict_1.default.ok(!doc.assertionMethod.includes(`${id.did}#controller`));
    strict_1.default.ok(doc.keyAgreement?.includes(`${id.did}#key-agreement`));
});
(0, node_test_1.default)("issue JWT-VC with assertion purpose key", async () => {
    const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const keys = await (0, wallet_1.derivePurposeKeys)(mnemonic, "hardhat");
    const subject = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const issued = await (0, vc_1.issueJwtCredential)({
        issuerPrivateKey: keys.assertion.privateKey,
        issuerDidAddress: keys.controller.address,
        kid: `did:peranto:hardhat:${keys.controller.address}#key-assertion`,
        network: "hardhat",
        subjectAddress: subject,
        claims: { sampleId: "S-assert", result: "ok" },
        schemaKey: "peranto:EcoTestResult:v1",
        credentialType: "EcoTestResult",
    });
    strict_1.default.equal(issued.issuerDid.toLowerCase(), (0, did_1.formatDid)("hardhat", keys.controller.address).toLowerCase());
    const failCtrl = await (0, vc_1.verifyEcoTestJwt)(issued.jwt);
    strict_1.default.equal(failCtrl.valid, false);
    const ok = await (0, vc_1.verifyEcoTestJwt)(issued.jwt, undefined, [
        keys.assertion.address,
    ]);
    strict_1.default.equal(ok.valid, true, ok.error);
});
(0, node_test_1.default)("issue and verify EcoTest JWT-VC", async () => {
    const issuerKey = (0, accounts_1.generatePrivateKey)();
    const issuer = (0, accounts_1.privateKeyToAccount)(issuerKey);
    const subject = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const issued = await (0, vc_1.issueEcoTestCredential)({
        issuerPrivateKey: issuerKey,
        network: "hardhat",
        subjectAddress: subject,
        claims: {
            sampleId: "S-1",
            testType: "pH",
            result: "7.1",
            unit: "pH",
            labName: "Lab",
            testedAt: new Date().toISOString(),
        },
    });
    strict_1.default.equal(issued.issuerDid, (0, did_1.formatDid)("hardhat", issuer.address));
    const verified = await (0, vc_1.verifyEcoTestJwt)(issued.jwt);
    strict_1.default.equal(verified.valid, true, verified.error);
    strict_1.default.equal(verified.issuerDid, issued.issuerDid);
});
