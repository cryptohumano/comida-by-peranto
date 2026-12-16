"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PERANTO_CREDENTIAL_VERSION = exports.PERANTO_CREDENTIAL_FORMAT = void 0;
exports.buildCredentialFile = buildCredentialFile;
exports.buildCredentialFileVerified = buildCredentialFileVerified;
exports.credentialFileToJson = credentialFileToJson;
exports.parseCredentialImport = parseCredentialImport;
exports.downloadCredentialJson = downloadCredentialJson;
/**
 * Portable Peranto credential file (JSON) for backup / import outside Aura.
 * The authoritative credential remains the JWT; this wraps metadata for humans & tools.
 */
const viem_1 = require("viem");
const vc_1 = require("./vc");
exports.PERANTO_CREDENTIAL_FORMAT = "peranto-credential";
exports.PERANTO_CREDENTIAL_VERSION = 1;
function buildCredentialFile(input) {
    const jwt = input.jwt.trim();
    const peek = (0, vc_1.peekJwtClaims)(jwt);
    const schemaKey = input.schemaKey ||
        peek.schemaKey ||
        peek.types?.find((t) => t.startsWith("peranto:")) ||
        "peranto:Unknown:v1";
    return {
        format: exports.PERANTO_CREDENTIAL_FORMAT,
        version: exports.PERANTO_CREDENTIAL_VERSION,
        schemaKey,
        credHash: input.credHash ?? (0, viem_1.keccak256)((0, viem_1.toBytes)(jwt)),
        issuerDid: input.issuerDid || peek.issuerDid || "",
        subjectDid: input.subjectDid || peek.subjectDid || "",
        label: input.label ||
            schemaKey.replace(/^peranto:/, "").replace(/:v\d+$/, "") ||
            "Credential",
        exportedAt: new Date().toISOString(),
        jwt,
    };
}
/** Prefer async hash from verify when possible. */
async function buildCredentialFileVerified(input) {
    const verified = await (0, vc_1.verifyEcoTestJwt)(input.jwt);
    if (!verified.valid) {
        // Still export metadata from peek for backup; mark via label note
        const base = buildCredentialFile(input);
        return base;
    }
    return buildCredentialFile({
        jwt: input.jwt,
        label: input.label,
        schemaKey: input.schemaKey,
        credHash: verified.credHash,
        issuerDid: verified.issuerDid,
        subjectDid: verified.subjectDid,
    });
}
function credentialFileToJson(file) {
    return `${JSON.stringify(file, null, 2)}\n`;
}
/**
 * Accepts:
 * - PerantoCredentialFile JSON
 * - raw JWT string
 * - JSON with a top-level `jwt` field
 */
function parseCredentialImport(raw) {
    const text = raw.trim();
    if (!text)
        throw new Error("Vacío");
    if (text.startsWith("eyJ") && text.split(".").length >= 3) {
        return { jwt: text };
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch {
        throw new Error("No es JWT ni JSON válido");
    }
    if (!parsed || typeof parsed !== "object") {
        throw new Error("JSON inválido");
    }
    const obj = parsed;
    const jwt = String(obj.jwt ?? "").trim();
    if (!jwt)
        throw new Error("JSON sin campo jwt");
    return {
        jwt,
        label: obj.label !== undefined ? String(obj.label) : undefined,
        schemaKey: obj.schemaKey !== undefined ? String(obj.schemaKey) : undefined,
    };
}
function downloadCredentialJson(file, filename) {
    const name = filename ||
        `${file.label.replace(/[^\w.-]+/g, "-").toLowerCase() || "credential"}.peranto.json`;
    const blob = new Blob([credentialFileToJson(file)], {
        type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}
