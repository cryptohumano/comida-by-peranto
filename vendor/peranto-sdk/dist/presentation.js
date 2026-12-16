"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.canonicalizeClaims = canonicalizeClaims;
exports.buildCredentialShareMessage = buildCredentialShareMessage;
exports.buildClaimsShareMessage = buildClaimsShareMessage;
exports.claimsFromJwt = claimsFromJwt;
exports.pickDisclosedClaims = pickDisclosedClaims;
exports.createCredentialPresentation = createCredentialPresentation;
exports.createClaimsPresentation = createClaimsPresentation;
exports.verifyPresentation = verifyPresentation;
const viem_1 = require("viem");
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
const vc_1 = require("./vc");
/** Stable JSON for signing (sorted keys, no spaces). */
function canonicalizeClaims(claims) {
    const keys = Object.keys(claims).sort();
    const ordered = {};
    for (const k of keys)
        ordered[k] = claims[k];
    return JSON.stringify(ordered);
}
function buildCredentialShareMessage(challenge, credHash) {
    return `peranto:share:${challenge}:${credHash.toLowerCase()}`;
}
function buildClaimsShareMessage(challenge, credHash, disclosedClaims) {
    return `peranto:disclose:${challenge}:${credHash.toLowerCase()}:${canonicalizeClaims(disclosedClaims)}`;
}
function claimsFromJwt(jwt) {
    const peek = (0, vc_1.peekJwtClaims)(jwt);
    return { ...peek.claims };
}
function pickDisclosedClaims(all, keys) {
    const out = {};
    for (const k of keys) {
        if (k === "id")
            continue;
        if (Object.prototype.hasOwnProperty.call(all, k)) {
            out[k] = all[k];
        }
    }
    return out;
}
async function createCredentialPresentation(params) {
    const account = (0, accounts_1.privateKeyToAccount)(params.holderPrivateKey);
    const message = buildCredentialShareMessage(params.challenge, params.credential.credHash);
    const proofValue = await account.signMessage({ message });
    return {
        type: "PerantoCredentialPresentation",
        mode: "credential",
        holderDid: params.holderDid,
        holderAddress: account.address,
        challenge: params.challenge,
        origin: params.origin,
        credential: params.credential,
        proof: {
            type: "EcdsaSecp256k1Signature2019",
            created: new Date().toISOString(),
            verificationMethod: `${params.holderDid}#controller`,
            challenge: params.challenge,
            proofValue,
            message,
        },
    };
}
async function createClaimsPresentation(params) {
    if (!params.disclose.length) {
        throw new Error("disclose[] vacío — indica qué claims revelar");
    }
    const all = claimsFromJwt(params.jwt);
    const disclosedClaims = pickDisclosedClaims(all, params.disclose);
    const missing = params.disclose.filter((k) => k !== "id" && !Object.prototype.hasOwnProperty.call(disclosedClaims, k));
    if (missing.length) {
        throw new Error(`Claims no disponibles en la VC: ${missing.join(", ")}`);
    }
    const account = (0, accounts_1.privateKeyToAccount)(params.holderPrivateKey);
    const message = buildClaimsShareMessage(params.challenge, params.credHash, disclosedClaims);
    const proofValue = await account.signMessage({ message });
    return {
        type: "PerantoClaimsPresentation",
        mode: "claims",
        holderDid: params.holderDid,
        holderAddress: account.address,
        challenge: params.challenge,
        origin: params.origin,
        credHash: params.credHash,
        schemaKey: params.schemaKey,
        issuerDid: params.issuerDid,
        subjectDid: params.subjectDid,
        label: params.label,
        disclosedClaims,
        proof: {
            type: "EcdsaSecp256k1Signature2019",
            created: new Date().toISOString(),
            verificationMethod: `${params.holderDid}#controller`,
            challenge: params.challenge,
            proofValue,
            message,
        },
    };
}
async function verifyPresentation(presentation, opts = {}) {
    if (!presentation || typeof presentation !== "object") {
        return { ok: false, error: "Presentation inválida" };
    }
    const p = presentation;
    const mode = p.mode ??
        (p.type === "PerantoClaimsPresentation" ? "claims" : "credential");
    const holderDid = String(p.holderDid ?? "");
    const challenge = String(p.challenge ?? "");
    const proof = p.proof;
    if (!holderDid || !challenge || !proof?.proofValue || !proof.message) {
        return { ok: false, error: "Faltan holderDid / challenge / proof" };
    }
    if (opts.expectedChallenge && opts.expectedChallenge !== challenge) {
        return { ok: false, error: "Challenge no coincide", challenge };
    }
    if (opts.expectedOrigin &&
        p.origin &&
        String(p.origin) !== opts.expectedOrigin) {
        return { ok: false, error: "Origin no coincide", challenge };
    }
    if (opts.expectedHolderDid &&
        opts.expectedHolderDid.toLowerCase() !== holderDid.toLowerCase()) {
        return { ok: false, error: "Holder DID no esperado", holderDid, challenge };
    }
    let expectedMessage;
    let claims = {};
    let schemaKey = "";
    let credHash = "";
    let jwtValid;
    if (mode === "claims") {
        const disclosed = (p.disclosedClaims ?? {});
        credHash = String(p.credHash ?? "");
        schemaKey = String(p.schemaKey ?? "");
        if (!credHash)
            return { ok: false, error: "claims presentation sin credHash" };
        expectedMessage = buildClaimsShareMessage(challenge, credHash, disclosed);
        claims = disclosed;
    }
    else {
        const cred = p.credential;
        if (!cred?.jwt || !cred.credHash) {
            return { ok: false, error: "credential presentation sin jwt/credHash" };
        }
        credHash = cred.credHash;
        schemaKey = String(cred.schemaKey ?? "");
        expectedMessage = buildCredentialShareMessage(challenge, cred.credHash);
        const jwtCheck = await (0, vc_1.verifyEcoTestJwt)(cred.jwt);
        jwtValid = jwtCheck.valid;
        if (!jwtCheck.valid) {
            return {
                ok: false,
                mode,
                error: jwtCheck.error ?? "JWT inválido",
                challenge,
                holderDid,
            };
        }
        claims = claimsFromJwt(cred.jwt);
        if (jwtCheck.subjectDid.toLowerCase() !== holderDid.toLowerCase()) {
            // Allow if subject matches holder — otherwise warn
            if (jwtCheck.subjectDid.toLowerCase() !==
                String(p.credential?.subjectDid ?? "").toLowerCase()) {
                /* keep */
            }
        }
    }
    if (proof.message !== expectedMessage) {
        return {
            ok: false,
            mode,
            error: "proof.message no coincide con el payload canónico",
            challenge,
            holderDid,
        };
    }
    let recovered;
    try {
        recovered = await (0, viem_1.recoverMessageAddress)({
            message: expectedMessage,
            signature: proof.proofValue,
        });
    }
    catch (e) {
        return {
            ok: false,
            mode,
            error: e instanceof Error ? e.message : "Firma inválida",
            challenge,
            holderDid,
        };
    }
    const { address: holderAddr } = (0, did_1.parseDid)(holderDid);
    if (recovered.toLowerCase() !== holderAddr.toLowerCase()) {
        return {
            ok: false,
            mode,
            error: "La firma no corresponde al holderDid",
            holderDid,
            holderAddress: recovered,
            challenge,
        };
    }
    if (p.holderAddress) {
        const ha = String(p.holderAddress).toLowerCase();
        if (ha !== recovered.toLowerCase()) {
            return {
                ok: false,
                mode,
                error: "holderAddress no coincide con la firma",
                challenge,
            };
        }
    }
    return {
        ok: true,
        mode,
        holderDid,
        holderAddress: recovered,
        challenge,
        schemaKey,
        credHash,
        claims,
        jwtValid,
    };
}
