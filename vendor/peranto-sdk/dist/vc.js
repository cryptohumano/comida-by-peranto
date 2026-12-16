"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.issueJwtCredential = issueJwtCredential;
exports.issueEcoTestCredential = issueEcoTestCredential;
exports.issueMemberCredential = issueMemberCredential;
exports.verifyEcoTestJwt = verifyEcoTestJwt;
exports.peekJwtClaims = peekJwtClaims;
exports.publicJwkFromPrivate = publicJwkFromPrivate;
const viem_1 = require("viem");
const accounts_1 = require("viem/accounts");
const secp256k1_1 = require("@noble/curves/secp256k1");
const sha256_1 = require("@noble/hashes/sha256");
const did_1 = require("./did");
/** RFC 4648 base64url — no usar Buffer("base64url"): el polyfill del browser no lo soporta. */
function bytesToBase64Url(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    const b64 = typeof btoa === "function"
        ? btoa(binary)
        : Buffer.from(bytes).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function base64UrlToBytes(s) {
    const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
    if (typeof atob === "function") {
        const binary = atob(padded);
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            out[i] = binary.charCodeAt(i);
        }
        return out;
    }
    return new Uint8Array(Buffer.from(padded, "base64"));
}
function utf8ToBase64Url(obj) {
    return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}
/**
 * JWT ES256K sin `jose` — WebCrypto/extension no soporta secp256k1.
 * Firma SHA-256(header.payload) con secp256k1 compact (r||s).
 */
function signEs256kJwt(privateKey, payload, kid) {
    const header = { alg: "ES256K", typ: "JWT" };
    if (kid)
        header.kid = kid;
    const h = utf8ToBase64Url(header);
    const p = utf8ToBase64Url(payload);
    const signingInput = new TextEncoder().encode(`${h}.${p}`);
    const msgHash = (0, sha256_1.sha256)(signingInput);
    const sig = secp256k1_1.secp256k1.sign(msgHash, (0, viem_1.hexToBytes)(privateKey)).normalizeS();
    const compact = sig.toCompactRawBytes();
    return `${h}.${p}.${bytesToBase64Url(compact)}`;
}
function publicJwkFromPrivate(privateKey) {
    const priv = (0, viem_1.hexToBytes)(privateKey);
    const pub = secp256k1_1.secp256k1.getPublicKey(priv, false);
    return {
        kty: "EC",
        crv: "secp256k1",
        x: bytesToBase64Url(pub.slice(1, 33)),
        y: bytesToBase64Url(pub.slice(33, 65)),
        alg: "ES256K",
    };
}
/** Generic JWT-VC (ES256K). Use for Member, CommonsWork, Care, or arbitrary schemas. */
async function issueJwtCredential(params) {
    const schemaKey = params.schemaKey;
    const typeName = params.credentialType ??
        (schemaKey.includes(":") ? schemaKey.split(":")[1] : "Credential");
    const signer = (0, accounts_1.privateKeyToAccount)(params.issuerPrivateKey);
    const didAddress = params.issuerDidAddress ?? signer.address;
    const issuerDid = (0, did_1.formatDid)(params.network, didAddress);
    const subjectDid = (0, did_1.formatDid)(params.network, params.subjectAddress);
    const vc = {
        "@context": ["https://www.w3.org/2018/credentials/v1"],
        type: ["VerifiableCredential", typeName],
        issuer: issuerDid,
        issuanceDate: new Date().toISOString(),
        credentialSubject: {
            id: subjectDid,
            ...params.claims,
        },
        credentialSchema: {
            id: schemaKey,
            type: "JsonSchema",
        },
    };
    if (params.credentialStatus) {
        vc.credentialStatus = {
            id: `${params.credentialStatus.contractAddress}#${schemaKey}`,
            type: "PerantoCredentialStatus2026",
            chainId: params.credentialStatus.chainId,
            contractAddress: params.credentialStatus.contractAddress,
        };
    }
    const now = Math.floor(Date.now() / 1000);
    const jwtPayload = {
        iss: issuerDid,
        sub: subjectDid,
        iat: now,
        vc,
    };
    const jwt = signEs256kJwt(params.issuerPrivateKey, jwtPayload, params.kid);
    const credHash = (0, viem_1.keccak256)((0, viem_1.toBytes)(jwt));
    return {
        jwt,
        credHash,
        issuerDid,
        subjectDid,
        schemaKey,
        payload: vc,
    };
}
async function issueEcoTestCredential(params) {
    return issueJwtCredential({
        ...params,
        claims: params.claims,
        schemaKey: params.schemaKey ?? "peranto:EcoTestResult:v1",
        credentialType: "EcoTestResult",
    });
}
async function issueMemberCredential(params) {
    return issueJwtCredential({
        ...params,
        claims: params.claims,
        schemaKey: "peranto:Member:v1",
        credentialType: "Member",
    });
}
async function verifyEcoTestJwt(jwt, expectedIssuerAddress, 
/** Extra secp256k1 addresses allowed to sign (e.g. purpose assertion key). */
allowedSignerAddresses) {
    try {
        const [headerB64, payloadB64] = jwt.split(".");
        const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
        if (header.alg !== "ES256K") {
            return {
                valid: false,
                issuerDid: "",
                subjectDid: "",
                vc: {},
                credHash: (0, viem_1.toHex)(new Uint8Array(32)),
                error: "Unsupported alg",
            };
        }
        const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
        if (!payload.iss || !isLikelyDid(payload.iss)) {
            return emptyFail("Missing issuer");
        }
        const { address: issuerAddress } = (0, did_1.parseDid)(payload.iss);
        if (expectedIssuerAddress &&
            issuerAddress.toLowerCase() !== expectedIssuerAddress.toLowerCase()) {
            return emptyFail("Issuer address mismatch");
        }
        const candidates = [
            issuerAddress,
            ...(allowedSignerAddresses ?? []),
        ];
        const verified = candidates.some((addr) => verifyEs256kAgainstAddress(jwt, addr));
        if (!verified) {
            return {
                valid: false,
                issuerDid: payload.iss,
                subjectDid: payload.sub ?? "",
                vc: payload.vc ?? {},
                credHash: (0, viem_1.keccak256)((0, viem_1.toBytes)(jwt)),
                error: "Signature verification failed",
            };
        }
        return {
            valid: true,
            issuerDid: payload.iss,
            subjectDid: payload.sub ?? "",
            vc: payload.vc ?? {},
            credHash: (0, viem_1.keccak256)((0, viem_1.toBytes)(jwt)),
        };
    }
    catch (e) {
        return emptyFail(e instanceof Error ? e.message : String(e));
    }
}
function isLikelyDid(s) {
    return s.startsWith("did:peranto:");
}
/**
 * Decode JWT payload without verifying the signature (for vault UI display).
 * Claims live in `vc.credentialSubject`.
 */
function peekJwtClaims(jwt) {
    try {
        const parts = jwt.split(".");
        if (parts.length < 2)
            return { ok: false, claims: {}, error: "JWT malformado" };
        const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
        const subject = { ...(payload.vc?.credentialSubject ?? {}) };
        delete subject.id;
        return {
            ok: true,
            issuerDid: payload.iss,
            subjectDid: payload.sub,
            schemaKey: payload.vc?.credentialSchema?.id,
            types: payload.vc?.type,
            claims: subject,
        };
    }
    catch (e) {
        return {
            ok: false,
            claims: {},
            error: e instanceof Error ? e.message : String(e),
        };
    }
}
function emptyFail(error) {
    return {
        valid: false,
        issuerDid: "",
        subjectDid: "",
        vc: {},
        credHash: ("0x" + "00".repeat(32)),
        error,
    };
}
/**
 * Verifica ES256K recuperando la pubkey desde (r,s) y comprobando la address del issuer.
 * No usa jose/WebCrypto (incompatibles con secp256k1 en extensión).
 */
function verifyEs256kAgainstAddress(jwt, expected) {
    const [h, p, s] = jwt.split(".");
    if (!h || !p || !s)
        return false;
    const signingInput = new TextEncoder().encode(`${h}.${p}`);
    const msgHash = (0, sha256_1.sha256)(signingInput);
    const sigBytes = base64UrlToBytes(s);
    if (sigBytes.length !== 64)
        return false;
    const compact = sigBytes;
    for (const recovery of [0, 1]) {
        try {
            const sig = secp256k1_1.secp256k1.Signature.fromCompact(compact).addRecoveryBit(recovery);
            const pub = sig.recoverPublicKey(msgHash).toRawBytes(false);
            const addrHash = (0, viem_1.keccak256)(pub.slice(1));
            const addr = ("0x" + addrHash.slice(-40));
            if (addr.toLowerCase() === expected.toLowerCase()) {
                // También valida que la firma verifica contra esa pubkey
                if (secp256k1_1.secp256k1.verify(compact, msgHash, pub)) {
                    return true;
                }
            }
        }
        catch {
            // try next recovery id
        }
    }
    return false;
}
