"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CREDENTIAL_REQUEST_TYPE = exports.JOIN_REQUEST_TYPE = void 0;
exports.parseOffchainRequest = parseOffchainRequest;
exports.buildJoinRequest = buildJoinRequest;
exports.isMemberSchemaKey = isMemberSchemaKey;
const viem_1 = require("viem");
const schemas_1 = require("./schemas");
exports.JOIN_REQUEST_TYPE = "peranto.joinRequest";
exports.CREDENTIAL_REQUEST_TYPE = "peranto.credentialRequest";
function asRecord(value) {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : null;
}
function optionalString(value) {
    return typeof value === "string" && value.trim() ? value : undefined;
}
function parseDisco(value) {
    const disco = asRecord(value);
    if (!disco)
        return null;
    const addr = optionalString(disco.address);
    if (addr && !(0, viem_1.isAddress)(addr)) {
        throw new Error("disco.address no es una address válida (0x…)");
    }
    return {
        name: optionalString(disco.name),
        address: addr ? (0, viem_1.getAddress)(addr) : undefined,
    };
}
/** Parse `peranto.joinRequest` or `peranto.credentialRequest` JSON. */
function parseOffchainRequest(raw) {
    let data;
    try {
        data = JSON.parse(raw);
    }
    catch {
        throw new Error("JSON inválido — pega el cuerpo completo de la solicitud");
    }
    const o = asRecord(data);
    if (!o)
        throw new Error("La solicitud no es un objeto JSON");
    const type = optionalString(o.type);
    const schemaKey = optionalString(o.schemaKey) ||
        optionalString(o.schema) ||
        (type === exports.JOIN_REQUEST_TYPE ? schemas_1.SCHEMA_KEYS.Member : "") ||
        "";
    if (!schemaKey)
        throw new Error("Falta schemaKey en la solicitud");
    const subject = asRecord(o.subject) ?? {};
    const subjectRaw = optionalString(subject.address) ||
        optionalString(o.subjectAddress) ||
        (typeof o.subject === "string" ? o.subject : undefined) ||
        "";
    if (!subjectRaw || !(0, viem_1.isAddress)(subjectRaw)) {
        throw new Error("Subject sin address válida (0x…)");
    }
    const claimsHint = asRecord(o.claimsHint);
    const claimsBody = asRecord(o.claims);
    const claims = { ...(claimsHint ?? claimsBody ?? {}) };
    return {
        type,
        schemaKey,
        subjectAddress: (0, viem_1.getAddress)(subjectRaw),
        subjectDid: optionalString(subject.did),
        subjectName: optionalString(subject.name),
        note: optionalString(o.note),
        claims,
        disco: parseDisco(o.disco),
        createdAt: optionalString(o.createdAt),
    };
}
function buildJoinRequest(opts) {
    return {
        type: exports.JOIN_REQUEST_TYPE,
        disco: { name: opts.disco.name, address: (0, viem_1.getAddress)(opts.disco.address) },
        subject: {
            did: opts.subject.did,
            address: (0, viem_1.getAddress)(opts.subject.address),
            ...(opts.subject.name ? { name: opts.subject.name } : {}),
        },
        schemaKey: opts.schemaKey ?? schemas_1.SCHEMA_KEYS.Member,
        createdAt: opts.createdAt ?? new Date().toISOString(),
        ...(opts.note ? { note: opts.note } : {}),
    };
}
function isMemberSchemaKey(schemaKey) {
    return schemaKey.includes("Member");
}
