"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const viem_1 = require("viem");
const credential_request_1 = require("./credential-request");
const schemas_1 = require("./schemas");
const disco = {
    name: "EcosystemLab",
    address: "0x00000000000000000000000000000000000000aa",
};
const subject = {
    did: "did:peranto:paseo:0x00000000000000000000000000000000000000bb",
    address: "0x00000000000000000000000000000000000000bb",
};
(0, node_test_1.default)("buildJoinRequest + parse round-trip", () => {
    const body = (0, credential_request_1.buildJoinRequest)({ disco, subject, note: "hola" });
    const parsed = (0, credential_request_1.parseOffchainRequest)(JSON.stringify(body));
    strict_1.default.equal(parsed.type, credential_request_1.JOIN_REQUEST_TYPE);
    strict_1.default.equal(parsed.schemaKey, schemas_1.SCHEMA_KEYS.Member);
    strict_1.default.equal(parsed.subjectAddress, (0, viem_1.getAddress)(subject.address));
    strict_1.default.equal(parsed.disco?.address, (0, viem_1.getAddress)(disco.address));
    strict_1.default.equal(parsed.note, "hola");
});
(0, node_test_1.default)("parseOffchainRequest accepts credentialRequest with claimsHint", () => {
    const raw = JSON.stringify({
        type: credential_request_1.CREDENTIAL_REQUEST_TYPE,
        schemaKey: schemas_1.SCHEMA_KEYS.Member,
        subject: { address: subject.address, did: subject.did, name: "@bob" },
        disco: { name: disco.name, address: disco.address },
        claimsHint: { fullName: "Bob", status: "active" },
        note: "quiero unirme",
    });
    const parsed = (0, credential_request_1.parseOffchainRequest)(raw);
    strict_1.default.equal(parsed.type, credential_request_1.CREDENTIAL_REQUEST_TYPE);
    strict_1.default.equal(parsed.subjectName, "@bob");
    strict_1.default.equal(parsed.claims.fullName, "Bob");
    strict_1.default.equal(parsed.note, "quiero unirme");
});
(0, node_test_1.default)("joinRequest without schemaKey defaults to Member", () => {
    const parsed = (0, credential_request_1.parseOffchainRequest)(JSON.stringify({
        type: credential_request_1.JOIN_REQUEST_TYPE,
        subject: { address: subject.address },
        disco: { address: disco.address },
    }));
    strict_1.default.equal(parsed.schemaKey, schemas_1.SCHEMA_KEYS.Member);
});
(0, node_test_1.default)("parseOffchainRequest rejects invalid JSON and missing subject", () => {
    strict_1.default.throws(() => (0, credential_request_1.parseOffchainRequest)("{"), /JSON inválido/);
    strict_1.default.throws(() => (0, credential_request_1.parseOffchainRequest)(JSON.stringify({ type: credential_request_1.JOIN_REQUEST_TYPE, schemaKey: schemas_1.SCHEMA_KEYS.Member })), /Subject sin address/);
});
