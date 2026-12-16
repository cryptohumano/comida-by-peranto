"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
const domain_linkage_1 = require("./domain-linkage");
const wallet_1 = require("./wallet");
(0, node_test_1.default)("normalizeOrigin strips path and lowercases host", () => {
    strict_1.default.equal((0, domain_linkage_1.normalizeOrigin)("https://Example.COM/foo"), "https://example.com");
    strict_1.default.equal((0, domain_linkage_1.normalizeOrigin)("http://localhost:3000/x"), "http://localhost:3000");
    strict_1.default.equal((0, domain_linkage_1.normalizeOrigin)("not a url"), null);
});
(0, node_test_1.default)("originsMatch requires https for non-localhost", () => {
    strict_1.default.equal((0, domain_linkage_1.originsMatch)("http://evil.com", "http://evil.com"), false);
    strict_1.default.equal((0, domain_linkage_1.originsMatch)("http://evil.com", "http://evil.com", { allowHttp: true }), true);
    strict_1.default.equal((0, domain_linkage_1.originsMatch)("https://app.example", "https://app.example/"), true);
    strict_1.default.equal((0, domain_linkage_1.originsMatch)("http://localhost:5173", "http://localhost:5173"), true);
});
(0, node_test_1.default)("wellKnownDidConfigurationUrls skips origin root on GitHub project Pages", () => {
    const urls = (0, domain_linkage_1.wellKnownDidConfigurationUrls)("https://cryptohumano.github.io", {
        pathname: "/peranto-protocol/",
        pageHref: "https://cryptohumano.github.io/peranto-protocol/#/id",
    });
    strict_1.default.deepEqual(urls, [
        "https://cryptohumano.github.io/peranto-protocol/.well-known/did-configuration.json",
    ]);
});
(0, node_test_1.default)("wellKnownDidConfigurationUrls keeps origin root on a custom domain", () => {
    const urls = (0, domain_linkage_1.wellKnownDidConfigurationUrls)("https://app.peranto.example", {
        pathname: "/",
    });
    strict_1.default.deepEqual(urls, [
        "https://app.peranto.example/.well-known/did-configuration.json",
    ]);
});
(0, node_test_1.default)("issue + verify DomainLinkage against matching origin", async () => {
    const key = (0, accounts_1.generatePrivateKey)();
    const account = (0, accounts_1.privateKeyToAccount)(key);
    const origin = "https://compliance.example";
    const issued = await (0, domain_linkage_1.issueDomainLinkageCredential)({
        issuerPrivateKey: key,
        network: "hardhat",
        origin,
    });
    strict_1.default.equal(issued.origin, origin);
    strict_1.default.equal(issued.issuerDid.toLowerCase(), (0, did_1.formatDid)("hardhat", account.address).toLowerCase());
    strict_1.default.equal(issued.subjectDid.toLowerCase(), issued.issuerDid.toLowerCase());
    const ok = await (0, domain_linkage_1.verifyDomainLinkageJwt)({
        jwt: issued.jwt,
        pageOrigin: origin,
    });
    strict_1.default.equal(ok.ok, true, ok.error);
    const bad = await (0, domain_linkage_1.verifyDomainLinkageJwt)({
        jwt: issued.jwt,
        pageOrigin: "https://phish.example",
    });
    strict_1.default.equal(bad.ok, false);
});
(0, node_test_1.default)("verifyDomainLinkage with did-configuration.json envelope", async () => {
    const { issued, didConfiguration } = await (0, domain_linkage_1.createDidConfigurationForOrigin)({
        issuerPrivateKey: (0, accounts_1.generatePrivateKey)(),
        network: "hardhat",
        origin: "https://lab.example",
        expirationDate: "2031-01-01T00:00:00.000Z",
    });
    const result = await (0, domain_linkage_1.verifyDomainLinkage)("https://lab.example", {
        didConfiguration,
        allowHttp: false,
    });
    strict_1.default.equal(result.ok, true, result.error);
    strict_1.default.equal(result.issuerDid?.toLowerCase(), issued.issuerDid.toLowerCase());
    const expired = (0, domain_linkage_1.buildDidConfiguration)([
        {
            jwt: issued.jwt,
            issuerDid: issued.issuerDid,
            origin: issued.origin,
            expirationDate: "2020-01-01T00:00:00.000Z",
        },
    ]);
    const failExp = await (0, domain_linkage_1.verifyDomainLinkage)("https://lab.example", {
        didConfiguration: expired,
    });
    strict_1.default.equal(failExp.ok, false);
    strict_1.default.match(failExp.error ?? "", /expired/i);
});
(0, node_test_1.default)("DomainLinkage signed with assertion purpose key", async () => {
    const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const keys = await (0, wallet_1.derivePurposeKeys)(mnemonic, "hardhat");
    const origin = "https://attester.example";
    const issued = await (0, domain_linkage_1.issueDomainLinkageCredential)({
        issuerPrivateKey: keys.assertion.privateKey,
        issuerDidAddress: keys.controller.address,
        kid: `${(0, did_1.formatDid)("hardhat", keys.controller.address)}#key-assertion`,
        network: "hardhat",
        origin,
    });
    const doc = (0, did_1.resolveDidDocument)((0, did_1.formatDid)("hardhat", keys.controller.address), false, [
        {
            id: `${(0, did_1.formatDid)("hardhat", keys.controller.address)}#service-LinkedDomain`,
            type: "LinkedDomains",
            serviceEndpoint: origin,
            attrKey: "LinkedDomain",
        },
    ], undefined, [
        {
            relationship: "assertionMethod",
            id: `${(0, did_1.formatDid)("hardhat", keys.controller.address)}#key-assertion`,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            blockchainAccountId: `eip155:31337:${keys.assertion.address}`,
        },
    ]);
    const config = (0, domain_linkage_1.buildDidConfiguration)([
        {
            jwt: issued.jwt,
            issuerDid: issued.issuerDid,
            origin,
        },
    ]);
    const result = await (0, domain_linkage_1.verifyDomainLinkage)(origin, {
        didConfiguration: config,
        resolveDid: async () => doc,
        expectedDid: (0, did_1.formatDid)("hardhat", keys.controller.address),
    });
    strict_1.default.equal(result.ok, true, result.error);
    strict_1.default.equal(result.linkedDomainsMismatch, false);
});
(0, node_test_1.default)("reject expectedDid mismatch", async () => {
    const key = (0, accounts_1.generatePrivateKey)();
    const { didConfiguration } = await (0, domain_linkage_1.createDidConfigurationForOrigin)({
        issuerPrivateKey: key,
        network: "hardhat",
        origin: "https://a.example",
    });
    const other = (0, accounts_1.privateKeyToAccount)((0, accounts_1.generatePrivateKey)()).address;
    const result = await (0, domain_linkage_1.verifyDomainLinkage)("https://a.example", {
        didConfiguration,
        expectedDid: (0, did_1.formatDid)("hardhat", other),
    });
    strict_1.default.equal(result.ok, false);
});
