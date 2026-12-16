"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeOrigin = normalizeOrigin;
exports.isLocalhostOrigin = isLocalhostOrigin;
exports.originsMatch = originsMatch;
exports.assertionSignerAddressesFromDidDocument = assertionSignerAddressesFromDidDocument;
exports.linkedDomainOriginsFromDidDocument = linkedDomainOriginsFromDidDocument;
exports.issueDomainLinkageCredential = issueDomainLinkageCredential;
exports.buildDidConfiguration = buildDidConfiguration;
exports.extractLinkageJwts = extractLinkageJwts;
exports.verifyDomainLinkageJwt = verifyDomainLinkageJwt;
exports.wellKnownDidConfigurationUrls = wellKnownDidConfigurationUrls;
exports.verifyDomainLinkage = verifyDomainLinkage;
exports.createDidConfigurationForOrigin = createDidConfigurationForOrigin;
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
const schemas_1 = require("./schemas");
const vc_1 = require("./vc");
const DIF_WK_CONTEXT = "https://identity.foundation/.well-known/did-configuration/v1";
const VC_CONTEXT = "https://www.w3.org/2018/credentials/v1";
/** Normalize to `scheme://host[:port]` (URL.origin). Rejects non-http(s). */
function normalizeOrigin(input) {
    try {
        const trimmed = input.trim();
        if (!trimmed)
            return null;
        const u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
        if (u.protocol !== "https:" && u.protocol !== "http:")
            return null;
        if (u.username || u.password)
            return null;
        return u.origin;
    }
    catch {
        return null;
    }
}
function isLocalhostOrigin(origin) {
    try {
        const host = new URL(origin).hostname;
        return (host === "localhost" ||
            host === "127.0.0.1" ||
            host === "[::1]" ||
            host === "::1");
    }
    catch {
        return false;
    }
}
/**
 * Strict origin equality after normalize.
 * Non-localhost MUST use https unless `allowHttp` is true.
 */
function originsMatch(a, b, opts) {
    const na = normalizeOrigin(a);
    const nb = normalizeOrigin(b);
    if (!na || !nb)
        return false;
    if (na !== nb)
        return false;
    const allowHttp = opts?.allowHttp === true;
    if (!allowHttp && !isLocalhostOrigin(na)) {
        try {
            if (new URL(na).protocol !== "https:")
                return false;
        }
        catch {
            return false;
        }
    }
    return true;
}
/** Extract secp256k1 addresses from assertionMethod VMs (+ controller). */
function assertionSignerAddressesFromDidDocument(doc) {
    const out = new Set();
    try {
        out.add((0, did_1.parseDid)(doc.id).address.toLowerCase());
    }
    catch {
        /* ignore */
    }
    for (const vmId of doc.assertionMethod ?? []) {
        const vm = doc.verificationMethod.find((v) => v.id === vmId);
        const m = vm?.blockchainAccountId
            ? /eip155:\d+:(0x[a-fA-F0-9]{40})/i.exec(vm.blockchainAccountId)
            : null;
        if (m?.[1])
            out.add(m[1].toLowerCase());
    }
    return [...out];
}
/** Origins listed on LinkedDomains services in the DID Document. */
function linkedDomainOriginsFromDidDocument(doc) {
    const origins = [];
    for (const svc of doc.service ?? []) {
        const t = String(svc.type ?? "");
        if (t !== "LinkedDomains" && t !== "LinkedDomain")
            continue;
        const ep = svc.serviceEndpoint;
        const list = Array.isArray(ep) ? ep : [ep];
        for (const item of list) {
            if (typeof item !== "string")
                continue;
            const n = normalizeOrigin(item);
            if (n)
                origins.push(n);
        }
    }
    return origins;
}
/**
 * Self-issued DomainLinkageCredential (JWT-VC ES256K).
 * Subject DID = issuer DID. Claim: `origin`.
 */
async function issueDomainLinkageCredential(params) {
    const origin = normalizeOrigin(params.origin);
    if (!origin) {
        throw new Error("Invalid origin for DomainLinkageCredential");
    }
    const signer = (0, accounts_1.privateKeyToAccount)(params.issuerPrivateKey);
    const didAddress = params.issuerDidAddress ?? signer.address;
    const issued = await (0, vc_1.issueJwtCredential)({
        issuerPrivateKey: params.issuerPrivateKey,
        issuerDidAddress: didAddress,
        kid: params.kid,
        network: params.network,
        subjectAddress: didAddress,
        claims: { origin },
        schemaKey: schemas_1.SCHEMA_KEYS.DomainLinkage,
        credentialType: "DomainLinkageCredential",
    });
    return { ...issued, origin };
}
/** Build DIF `did-configuration.json` body from linkage JWT(s). */
function buildDidConfiguration(entries) {
    return {
        "@context": DIF_WK_CONTEXT,
        linked_dids: entries.map((e) => ({
            "@context": [VC_CONTEXT, DIF_WK_CONTEXT],
            type: ["VerifiableCredential", "DomainLinkageCredential"],
            issuer: e.issuerDid,
            issuanceDate: e.issuanceDate ?? new Date().toISOString(),
            ...(e.expirationDate ? { expirationDate: e.expirationDate } : {}),
            credentialSubject: {
                id: e.issuerDid,
                origin: e.origin,
            },
            proof: {
                type: "JwtProof2020",
                jwt: e.jwt,
            },
        })),
    };
}
function extractLinkageJwts(doc) {
    const out = [];
    for (const item of doc.linked_dids ?? []) {
        if (typeof item === "string") {
            out.push({ jwt: item });
            continue;
        }
        const jwt = item.proof?.jwt;
        if (typeof jwt === "string" && jwt.split(".").length === 3) {
            out.push({ jwt, entry: item });
        }
    }
    return out;
}
function typesIncludeDomainLinkage(types) {
    if (!types)
        return false;
    const arr = Array.isArray(types) ? types : [types];
    return arr.some((t) => t === "DomainLinkageCredential");
}
function isExpired(expirationDate, jwtExp) {
    const now = Date.now();
    if (typeof jwtExp === "number" && jwtExp * 1000 < now)
        return true;
    if (expirationDate) {
        const t = Date.parse(expirationDate);
        if (!Number.isNaN(t) && t < now)
            return true;
    }
    return false;
}
function readJwtExp(jwt) {
    try {
        const payloadB64 = jwt.split(".")[1];
        const padded = payloadB64.replace(/-/g, "+").replace(/_/g, "/") +
            "===".slice((payloadB64.length + 3) % 4);
        const json = typeof atob === "function"
            ? atob(padded)
            : Buffer.from(padded, "base64").toString("utf8");
        const payload = JSON.parse(json);
        return typeof payload.exp === "number" ? payload.exp : undefined;
    }
    catch {
        return undefined;
    }
}
/**
 * Verify a single DomainLinkage JWT against the page origin (no network).
 */
async function verifyDomainLinkageJwt(params) {
    const pageOrigin = normalizeOrigin(params.pageOrigin);
    if (!pageOrigin) {
        return {
            ok: false,
            pageOrigin: params.pageOrigin,
            error: "Invalid page origin",
        };
    }
    if (!params.allowHttp &&
        !isLocalhostOrigin(pageOrigin) &&
        new URL(pageOrigin).protocol !== "https:") {
        return {
            ok: false,
            pageOrigin,
            error: "Non-localhost origin must use https",
        };
    }
    const peeked = (0, vc_1.peekJwtClaims)(params.jwt);
    if (!peeked.ok) {
        return { ok: false, pageOrigin, error: peeked.error ?? "Invalid JWT" };
    }
    if (!typesIncludeDomainLinkage(peeked.types)) {
        return {
            ok: false,
            pageOrigin,
            error: "VC type must include DomainLinkageCredential",
        };
    }
    const claimOrigin = peeked.claims.origin;
    if (typeof claimOrigin !== "string") {
        return {
            ok: false,
            pageOrigin,
            error: "Missing credentialSubject.origin",
        };
    }
    if (!originsMatch(claimOrigin, pageOrigin, { allowHttp: params.allowHttp })) {
        return {
            ok: false,
            pageOrigin,
            origin: normalizeOrigin(claimOrigin) ?? claimOrigin,
            issuerDid: peeked.issuerDid,
            error: "credentialSubject.origin does not match page origin",
        };
    }
    if (!peeked.issuerDid || !peeked.subjectDid) {
        return { ok: false, pageOrigin, error: "Missing iss/sub" };
    }
    if (peeked.issuerDid.toLowerCase() !== peeked.subjectDid.toLowerCase()) {
        return {
            ok: false,
            pageOrigin,
            issuerDid: peeked.issuerDid,
            error: "issuer must equal credentialSubject.id (self-issued)",
        };
    }
    if (isExpired(params.entryExpirationDate, readJwtExp(params.jwt))) {
        return {
            ok: false,
            pageOrigin,
            issuerDid: peeked.issuerDid,
            error: "DomainLinkageCredential expired",
        };
    }
    const sig = await (0, vc_1.verifyEcoTestJwt)(params.jwt, undefined, params.allowedSignerAddresses);
    if (!sig.valid) {
        return {
            ok: false,
            pageOrigin,
            issuerDid: peeked.issuerDid,
            origin: pageOrigin,
            jwt: params.jwt,
            error: sig.error ?? "Signature verification failed",
        };
    }
    return {
        ok: true,
        pageOrigin,
        issuerDid: peeked.issuerDid,
        origin: pageOrigin,
        jwt: params.jwt,
    };
}
/** Candidate URLs for DIF well-known, including subpath deployments. */
function wellKnownDidConfigurationUrls(pageOrigin, opts) {
    const urls = [];
    const add = (prefix) => {
        const base = prefix.replace(/\/+$/, "");
        const url = base
            ? `${pageOrigin}${base}/.well-known/did-configuration.json`
            : `${pageOrigin}/.well-known/did-configuration.json`;
        if (!urls.includes(url))
            urls.push(url);
    };
    const basePath = opts?.basePath?.trim();
    if (basePath)
        add(basePath.startsWith("/") ? basePath : `/${basePath}`);
    if (opts?.pageHref) {
        try {
            const u = new URL(opts.pageHref);
            u.hash = "";
            u.search = "";
            const dir = u.pathname.endsWith("/")
                ? u.pathname
                : u.pathname.replace(/[^/]*$/, "");
            if (dir && dir !== "/")
                add(dir);
        }
        catch {
            /* ignore */
        }
    }
    const pathSegs = (opts?.pathname ?? "").split("/").filter(Boolean);
    if (pathSegs[0] && !pathSegs[0].includes("."))
        add(`/${pathSegs[0]}`);
    // GitHub project Pages cannot serve origin-root `/.well-known` (404).
    const githubProject = /\.github\.io$/i.test(new URL(pageOrigin).hostname) && pathSegs.length > 0;
    if (!githubProject)
        add("");
    return urls;
}
async function loadDidConfigurationFromWellKnown(pageOrigin, opts) {
    const urls = wellKnownDidConfigurationUrls(pageOrigin, {
        basePath: opts.wellKnownBasePath,
        pathname: opts.pathname,
        pageHref: opts.pageHref,
    });
    const fetchOne = opts.fetchDidConfiguration ??
        (async (url) => {
            const res = await fetch(url, {
                headers: { Accept: "application/json" },
            });
            if (!res.ok) {
                throw new Error(`well-known HTTP ${res.status} (${url})`);
            }
            return (await res.json());
        });
    let lastError = new Error("well-known not found");
    for (const url of urls) {
        try {
            return await fetchOne(url);
        }
        catch (e) {
            lastError = e;
        }
    }
    throw lastError instanceof Error
        ? lastError
        : new Error(String(lastError));
}
/**
 * Full wallet check: load well-known for pageOrigin, verify DomainLinkageCredential.
 */
async function verifyDomainLinkage(pageOriginInput, opts = {}) {
    const pageOrigin = normalizeOrigin(pageOriginInput);
    if (!pageOrigin) {
        return {
            ok: false,
            pageOrigin: pageOriginInput,
            error: "Invalid page origin",
        };
    }
    let config;
    try {
        if (opts.didConfiguration !== undefined) {
            config =
                typeof opts.didConfiguration === "string"
                    ? JSON.parse(opts.didConfiguration)
                    : opts.didConfiguration;
        }
        else {
            config = await loadDidConfigurationFromWellKnown(pageOrigin, opts);
        }
    }
    catch (e) {
        return {
            ok: false,
            pageOrigin,
            error: e instanceof Error ? e.message : String(e),
        };
    }
    if (!Array.isArray(config.linked_dids) || config.linked_dids.length === 0) {
        return {
            ok: false,
            pageOrigin,
            error: "did-configuration.json missing linked_dids",
        };
    }
    const jwts = extractLinkageJwts(config);
    if (!jwts.length) {
        return {
            ok: false,
            pageOrigin,
            error: "No DomainLinkage JWT found in linked_dids",
        };
    }
    let lastError = "No matching DomainLinkageCredential";
    for (const { jwt, entry } of jwts) {
        let allowedSigners;
        let linkedDomainsOnDid;
        let deactivated = false;
        const peek = (0, vc_1.peekJwtClaims)(jwt);
        if (peek.issuerDid && opts.resolveDid) {
            try {
                const doc = await opts.resolveDid(peek.issuerDid);
                if (doc.deactivated)
                    deactivated = true;
                allowedSigners = assertionSignerAddressesFromDidDocument(doc);
                linkedDomainsOnDid = linkedDomainOriginsFromDidDocument(doc);
            }
            catch (e) {
                // Unpublished / unresolvable DID: still verify JWT against controller iss address.
                lastError =
                    e instanceof Error ? e.message : "resolveDid failed for issuer";
            }
        }
        if (deactivated) {
            lastError = "Issuer DID is deactivated";
            continue;
        }
        const result = await verifyDomainLinkageJwt({
            jwt,
            pageOrigin,
            allowedSignerAddresses: allowedSigners,
            entryExpirationDate: entry?.expirationDate,
            allowHttp: opts.allowHttp,
        });
        if (!result.ok) {
            lastError = result.error ?? lastError;
            continue;
        }
        if (opts.expectedDid &&
            result.issuerDid &&
            opts.expectedDid.toLowerCase() !== result.issuerDid.toLowerCase()) {
            lastError = "Issuer DID does not match expected session DID";
            continue;
        }
        let linkedDomainsMismatch = false;
        if (linkedDomainsOnDid && linkedDomainsOnDid.length > 0) {
            linkedDomainsMismatch = !linkedDomainsOnDid.some((o) => originsMatch(o, pageOrigin, { allowHttp: opts.allowHttp }));
        }
        return {
            ...result,
            linkedDomainsOnDid,
            linkedDomainsMismatch,
        };
    }
    return { ok: false, pageOrigin, error: lastError };
}
/** Convenience: issue + wrap as did-configuration.json */
async function createDidConfigurationForOrigin(params) {
    const issued = await issueDomainLinkageCredential(params);
    const didConfiguration = buildDidConfiguration([
        {
            jwt: issued.jwt,
            issuerDid: issued.issuerDid,
            origin: issued.origin,
            expirationDate: params.expirationDate,
        },
    ]);
    return {
        issued,
        didConfiguration,
        wellKnownPath: "/.well-known/did-configuration.json",
    };
}
