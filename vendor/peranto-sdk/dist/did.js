"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DELEGATE_TYPE_VERI_KEY = exports.DELEGATE_TYPE_SIG_AUTH = exports.DELEGATE_TYPE_SVC = exports.DID_SERVICE_DEFAULT_VALIDITY = exports.DID_VM_PREFIX = exports.DID_SVC_PREFIX = exports.CHAIN_ID_NETWORK = exports.NETWORK_CHAIN_ID = void 0;
exports.createIdentity = createIdentity;
exports.formatDid = formatDid;
exports.parseDid = parseDid;
exports.isPerantoDid = isPerantoDid;
exports.delegateTypeToBytes32 = delegateTypeToBytes32;
exports.delegateTypeFromBytes32 = delegateTypeFromBytes32;
exports.attributeNameToBytes32 = attributeNameToBytes32;
exports.attributeNameFromBytes32 = attributeNameFromBytes32;
exports.serviceAttributeName = serviceAttributeName;
exports.isServiceAttributeName = isServiceAttributeName;
exports.serviceAttrKeyFromAttributeName = serviceAttrKeyFromAttributeName;
exports.serviceTypeFromAttributeName = serviceTypeFromAttributeName;
exports.serviceSlotFromAttributeName = serviceSlotFromAttributeName;
exports.vmAttributeName = vmAttributeName;
exports.isVmAttributeName = isVmAttributeName;
exports.vmRelationshipFromAttributeName = vmRelationshipFromAttributeName;
exports.encodeDidPurposeVmValue = encodeDidPurposeVmValue;
exports.decodeDidPurposeVmValue = decodeDidPurposeVmValue;
exports.encodeDidServiceValue = encodeDidServiceValue;
exports.decodeDidServiceValue = decodeDidServiceValue;
exports.displayNameFromAttribute = displayNameFromAttribute;
exports.resolveDidDocument = resolveDidDocument;
exports.resolveDidMinimal = resolveDidMinimal;
exports.schemaIdFromKey = schemaIdFromKey;
exports.assertAddress = assertAddress;
const viem_1 = require("viem");
const accounts_1 = require("viem/accounts");
exports.NETWORK_CHAIN_ID = {
    hardhat: 31337,
    localhost: 31337,
    paseo: 420420417,
    base: 8453,
    baseSepolia: 84532,
    arbitrum: 42161,
    arbitrumSepolia: 421614,
};
exports.CHAIN_ID_NETWORK = {
    31337: "hardhat",
    420420417: "paseo",
    8453: "base",
    84532: "baseSepolia",
    42161: "arbitrum",
    421614: "arbitrumSepolia",
};
const DID_RE = /^did:peranto:(hardhat|localhost|paseo|base|baseSepolia|arbitrum|arbitrumSepolia):(0x[a-fA-F0-9]{40})$/;
/** Attribute name prefix for DID Document services (ERC-1056 / ethr-did style). */
exports.DID_SVC_PREFIX = "did/svc/";
/** Attribute name prefix for purpose verification methods (method v0.2.1). */
exports.DID_VM_PREFIX = "did/vm/";
/** Default validity for services (~100 years). Use 0 to expire immediately (clear). */
exports.DID_SERVICE_DEFAULT_VALIDITY = 60n * 60n * 24n * 365n * 100n;
function createIdentity(network = "hardhat") {
    const privateKey = (0, accounts_1.generatePrivateKey)();
    const account = (0, accounts_1.privateKeyToAccount)(privateKey);
    return {
        privateKey,
        address: account.address,
        did: formatDid(network, account.address),
    };
}
function formatDid(network, address) {
    return `did:peranto:${network}:${(0, viem_1.getAddress)(address)}`;
}
function parseDid(did) {
    const m = DID_RE.exec(did);
    if (!m) {
        throw new Error(`Invalid did:peranto: ${did}`);
    }
    return {
        network: m[1],
        address: (0, viem_1.getAddress)(m[2]),
    };
}
function isPerantoDid(did) {
    return DID_RE.test(did);
}
/** On-chain delegate type bytes32 (UTF-8 left-aligned). */
exports.DELEGATE_TYPE_SVC = "svc";
exports.DELEGATE_TYPE_SIG_AUTH = "sigAuth";
exports.DELEGATE_TYPE_VERI_KEY = "veriKey";
function delegateTypeToBytes32(type) {
    return attributeNameToBytes32(type.trim());
}
function delegateTypeFromBytes32(name) {
    return attributeNameFromBytes32(name);
}
/**
 * Encode a short ASCII attribute name as bytes32 (right-padded), ERC-1056 style.
 * Max 32 bytes UTF-8.
 */
function attributeNameToBytes32(name) {
    const bytes = (0, viem_1.stringToBytes)(name);
    if (bytes.length === 0 || bytes.length > 32) {
        throw new Error(`Attribute name length must be 1..32 bytes (got ${bytes.length})`);
    }
    const padded = new Uint8Array(32);
    padded.set(bytes);
    return (0, viem_1.bytesToHex)(padded);
}
function attributeNameFromBytes32(name) {
    const raw = (0, viem_1.hexToBytes)(name);
    let end = raw.length;
    while (end > 0 && raw[end - 1] === 0)
        end--;
    return new TextDecoder().decode(raw.slice(0, end));
}
/**
 * Attribute key for a DID service.
 * - `LinkedDomains` → `did/svc/LinkedDomains`
 * - type + key `github` → `did/svc/LinkedDomains.github` (varios del mismo tipo)
 */
function serviceAttributeName(serviceType, key) {
    const t = serviceType.trim().replace(/[./]/g, "");
    if (!t)
        throw new Error("serviceType requerido");
    const k = (key ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
    const full = k ? `${exports.DID_SVC_PREFIX}${t}.${k}` : `${exports.DID_SVC_PREFIX}${t}`;
    return attributeNameToBytes32(full);
}
function isServiceAttributeName(name) {
    return name.startsWith(exports.DID_SVC_PREFIX) && name.length > exports.DID_SVC_PREFIX.length;
}
/** Returns the attrKey after `did/svc/` (may include `.slot`). */
function serviceAttrKeyFromAttributeName(name) {
    return name.slice(exports.DID_SVC_PREFIX.length);
}
/** Public type label (strips `.slot`). */
function serviceTypeFromAttributeName(name) {
    const key = serviceAttrKeyFromAttributeName(name);
    const dot = key.indexOf(".");
    return dot === -1 ? key : key.slice(0, dot);
}
function serviceSlotFromAttributeName(name) {
    const key = serviceAttrKeyFromAttributeName(name);
    const dot = key.indexOf(".");
    return dot === -1 ? undefined : key.slice(dot + 1);
}
const VM_RELATIONSHIPS = [
    "authentication",
    "assertionMethod",
    "keyAgreement",
];
function vmAttributeName(relationship) {
    return attributeNameToBytes32(`${exports.DID_VM_PREFIX}${relationship}`);
}
function isVmAttributeName(name) {
    return name.startsWith(exports.DID_VM_PREFIX) && name.length > exports.DID_VM_PREFIX.length;
}
function vmRelationshipFromAttributeName(name) {
    const rel = name.slice(exports.DID_VM_PREFIX.length);
    return VM_RELATIONSHIPS.includes(rel)
        ? rel
        : null;
}
function encodeDidPurposeVmValue(vm) {
    const body = {
        id: vm.id,
        type: vm.type,
    };
    if (vm.blockchainAccountId)
        body.blockchainAccountId = vm.blockchainAccountId;
    if (vm.publicKeyJwk)
        body.publicKeyJwk = vm.publicKeyJwk;
    if (vm.publicKeyMultibase)
        body.publicKeyMultibase = vm.publicKeyMultibase;
    return (0, viem_1.bytesToHex)((0, viem_1.stringToBytes)(JSON.stringify(body)));
}
function decodeDidPurposeVmValue(value, relationship, did) {
    if (!value || value === "0x")
        return null;
    try {
        const text = (0, viem_1.hexToString)(value);
        const parsed = JSON.parse(text);
        const id = typeof parsed.id === "string" && parsed.id
            ? parsed.id
            : `${did}#key-${relationship === "assertionMethod" ? "assertion" : relationship === "authentication" ? "authentication" : "agreement"}`;
        const type = typeof parsed.type === "string" && parsed.type
            ? parsed.type
            : relationship === "keyAgreement"
                ? "X25519KeyAgreementKey2020"
                : "EcdsaSecp256k1RecoveryMethod2020";
        const out = { relationship, id, type };
        if (typeof parsed.blockchainAccountId === "string") {
            out.blockchainAccountId = parsed.blockchainAccountId;
        }
        if (parsed.publicKeyJwk && typeof parsed.publicKeyJwk === "object") {
            out.publicKeyJwk = parsed.publicKeyJwk;
        }
        if (typeof parsed.publicKeyMultibase === "string") {
            out.publicKeyMultibase = parsed.publicKeyMultibase;
        }
        if (!out.blockchainAccountId && !out.publicKeyJwk && !out.publicKeyMultibase) {
            return null;
        }
        return out;
    }
    catch {
        return null;
    }
}
/** Encode service payload for `DIDRegistry.setAttribute` value. */
function encodeDidServiceValue(service) {
    const body = {
        id: service.id,
        type: service.type,
        serviceEndpoint: service.serviceEndpoint,
    };
    if (service.name?.trim())
        body.name = service.name.trim().slice(0, 48);
    return (0, viem_1.bytesToHex)((0, viem_1.stringToBytes)(JSON.stringify(body)));
}
function decodeDidServiceValue(value, fallbackType, did) {
    if (!value || value === "0x")
        return null;
    try {
        const text = (0, viem_1.hexToString)(value);
        const parsed = JSON.parse(text);
        if (!parsed.serviceEndpoint)
            return null;
        return {
            id: parsed.id ?? `${did}#service-${fallbackType}`,
            type: parsed.type ?? fallbackType,
            serviceEndpoint: parsed.serviceEndpoint,
            name: typeof parsed.name === "string" && parsed.name.trim()
                ? parsed.name.trim().slice(0, 48)
                : undefined,
        };
    }
    catch {
        // Plain UTF-8 endpoint string
        try {
            const endpoint = (0, viem_1.hexToString)(value);
            if (!endpoint)
                return null;
            return {
                id: `${did}#service-${fallbackType}`,
                type: fallbackType,
                serviceEndpoint: endpoint,
            };
        }
        catch {
            return null;
        }
    }
}
function displayNameFromAttribute(value) {
    try {
        const text = (0, viem_1.hexToString)(value).replace(/\0/g, "").trim();
        return text.length > 80 ? "" : text;
    }
    catch {
        return "";
    }
}
/** Minimal / implicit resolve (no chain reads). Enriched resolve is via PerantoClient.resolveDid. */
/**
 * Build a DID Document from controller + optional services, delegates, and purpose VMs.
 * Method v0.2: `sigAuth` → authentication, `veriKey` → assertionMethod,
 * `svc` → capabilityInvocation.
 * Method v0.2.1: `did/vm/*` purpose keys override/enrich authentication, assertionMethod, keyAgreement.
 * `did/name` becomes `alsoKnownAs`.
 */
function resolveDidDocument(did, deactivated = false, services, delegates, purposeVms, alsoKnownAs) {
    const { network, address } = parseDid(did);
    const chainId = exports.NETWORK_CHAIN_ID[network];
    const vmId = `${did}#controller`;
    const verificationMethod = [
        {
            id: vmId,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            controller: did,
            blockchainAccountId: `eip155:${chainId}:${(0, viem_1.checksumAddress)(address)}`,
        },
    ];
    const authentication = [vmId];
    let assertionMethod = [vmId];
    const capabilityInvocation = [];
    const keyAgreement = [];
    const now = Math.floor(Date.now() / 1000);
    for (const d of delegates ?? []) {
        if (d.validTo <= now)
            continue;
        const type = d.delegateType.trim();
        const frag = type === exports.DELEGATE_TYPE_SIG_AUTH
            ? "sigAuth"
            : type === exports.DELEGATE_TYPE_VERI_KEY
                ? "veriKey"
                : type === exports.DELEGATE_TYPE_SVC
                    ? "svc"
                    : type.replace(/[^a-zA-Z0-9_-]/g, "") || "delegate";
        const id = `${did}#delegate-${frag}-${d.address.toLowerCase().slice(2, 10)}`;
        if (!verificationMethod.some((vm) => vm.id === id)) {
            verificationMethod.push({
                id,
                type: "EcdsaSecp256k1RecoveryMethod2020",
                controller: did,
                blockchainAccountId: `eip155:${chainId}:${(0, viem_1.checksumAddress)(d.address)}`,
            });
        }
        if (type === exports.DELEGATE_TYPE_SIG_AUTH && !authentication.includes(id)) {
            authentication.push(id);
        }
        if (type === exports.DELEGATE_TYPE_VERI_KEY && !assertionMethod.includes(id)) {
            assertionMethod.push(id);
        }
        if (type === exports.DELEGATE_TYPE_SVC && !capabilityInvocation.includes(id)) {
            capabilityInvocation.push(id);
        }
    }
    let hasAssertionPurpose = false;
    for (const p of purposeVms ?? []) {
        const entry = {
            id: p.id,
            type: p.type,
            controller: did,
        };
        if (p.blockchainAccountId)
            entry.blockchainAccountId = p.blockchainAccountId;
        if (p.publicKeyJwk)
            entry.publicKeyJwk = p.publicKeyJwk;
        if (p.publicKeyMultibase)
            entry.publicKeyMultibase = p.publicKeyMultibase;
        if (!verificationMethod.some((vm) => vm.id === p.id)) {
            verificationMethod.push(entry);
        }
        if (p.relationship === "authentication" && !authentication.includes(p.id)) {
            authentication.push(p.id);
        }
        if (p.relationship === "assertionMethod") {
            hasAssertionPurpose = true;
            if (!assertionMethod.includes(p.id))
                assertionMethod.push(p.id);
        }
        if (p.relationship === "keyAgreement" && !keyAgreement.includes(p.id)) {
            keyAgreement.push(p.id);
        }
    }
    if (hasAssertionPurpose) {
        assertionMethod = assertionMethod.filter((id) => id !== vmId);
        if (!assertionMethod.length) {
            const assertVm = purposeVms?.find((p) => p.relationship === "assertionMethod");
            if (assertVm)
                assertionMethod = [assertVm.id];
        }
    }
    const doc = {
        "@context": ["https://www.w3.org/ns/did/v1"],
        id: did,
        controller: did,
        verificationMethod,
        authentication,
        assertionMethod,
    };
    if (keyAgreement.length) {
        doc.keyAgreement = keyAgreement;
    }
    if (capabilityInvocation.length) {
        doc.capabilityInvocation = capabilityInvocation;
    }
    if (services && services.length > 0) {
        doc.service = services;
    }
    const names = (alsoKnownAs ?? []).map((name) => name.trim()).filter(Boolean);
    if (names.length > 0) {
        doc.alsoKnownAs = names;
    }
    if (deactivated) {
        doc.deactivated = true;
    }
    return doc;
}
/** @deprecated Prefer `resolveDidDocument` (v0.2). */
function resolveDidMinimal(did, deactivated = false, services) {
    return resolveDidDocument(did, deactivated, services);
}
function schemaIdFromKey(key) {
    return (0, viem_1.keccak256)((0, viem_1.toBytes)(key));
}
function assertAddress(value) {
    if (!(0, viem_1.isAddress)(value)) {
        throw new Error(`Invalid address: ${value}`);
    }
    return (0, viem_1.getAddress)(value);
}
