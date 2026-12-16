import { type Address, type Hex } from "viem";
export type PerantoNetwork = "hardhat" | "localhost" | "paseo" | "base" | "baseSepolia" | "arbitrum" | "arbitrumSepolia";
export declare const NETWORK_CHAIN_ID: Record<PerantoNetwork, number>;
export declare const CHAIN_ID_NETWORK: Record<number, PerantoNetwork>;
/** Attribute name prefix for DID Document services (ERC-1056 / ethr-did style). */
export declare const DID_SVC_PREFIX = "did/svc/";
/** Attribute name prefix for purpose verification methods (method v0.2.1). */
export declare const DID_VM_PREFIX = "did/vm/";
/** Default validity for services (~100 years). Use 0 to expire immediately (clear). */
export declare const DID_SERVICE_DEFAULT_VALIDITY: bigint;
export declare function createIdentity(network?: PerantoNetwork): {
    privateKey: Hex;
    address: Address;
    did: string;
};
export declare function formatDid(network: PerantoNetwork, address: Address): string;
export declare function parseDid(did: string): {
    network: PerantoNetwork;
    address: Address;
};
export declare function isPerantoDid(did: string): boolean;
export type DidService = {
    id: string;
    type: string;
    serviceEndpoint: string | string[] | Record<string, unknown>;
    /**
     * Suffix after `did/svc/` used as on-chain attribute name
     * (e.g. `LinkedDomains` or `LinkedDomains.github`).
     */
    attrKey?: string;
    /** Optional display label (linktr33 tag). */
    name?: string;
};
export type DidDocument = {
    "@context": string[];
    id: string;
    controller: string;
    verificationMethod: Array<{
        id: string;
        type: string;
        controller: string;
        blockchainAccountId?: string;
        publicKeyJwk?: {
            kty: string;
            crv?: string;
            x?: string;
            y?: string;
            [k: string]: unknown;
        };
        publicKeyMultibase?: string;
    }>;
    authentication: string[];
    assertionMethod: string[];
    /** Peranto v0.2.1: X25519 purpose key when published. */
    keyAgreement?: string[];
    /** Peranto v0.2: `svc` delegates (may update did/svc/* on-chain). */
    capabilityInvocation?: string[];
    service?: DidService[];
    /** Nombre publicado en el atributo `did/name`. */
    alsoKnownAs?: string[];
    deactivated?: boolean;
};
/** On-chain delegate type bytes32 (UTF-8 left-aligned). */
export declare const DELEGATE_TYPE_SVC = "svc";
export declare const DELEGATE_TYPE_SIG_AUTH = "sigAuth";
export declare const DELEGATE_TYPE_VERI_KEY = "veriKey";
export type DidDelegate = {
    delegateType: string;
    address: Address;
    validTo: number;
};
export declare function delegateTypeToBytes32(type: string): Hex;
export declare function delegateTypeFromBytes32(name: Hex): string;
/**
 * Encode a short ASCII attribute name as bytes32 (right-padded), ERC-1056 style.
 * Max 32 bytes UTF-8.
 */
export declare function attributeNameToBytes32(name: string): Hex;
export declare function attributeNameFromBytes32(name: Hex): string;
/**
 * Attribute key for a DID service.
 * - `LinkedDomains` → `did/svc/LinkedDomains`
 * - type + key `github` → `did/svc/LinkedDomains.github` (varios del mismo tipo)
 */
export declare function serviceAttributeName(serviceType: string, key?: string): Hex;
export declare function isServiceAttributeName(name: string): boolean;
/** Returns the attrKey after `did/svc/` (may include `.slot`). */
export declare function serviceAttrKeyFromAttributeName(name: string): string;
/** Public type label (strips `.slot`). */
export declare function serviceTypeFromAttributeName(name: string): string;
export declare function serviceSlotFromAttributeName(name: string): string | undefined;
export type DidVmRelationship = "authentication" | "assertionMethod" | "keyAgreement";
/** On-chain purpose VM decoded from `did/vm/*` attributes. */
export type DidPurposeVm = {
    relationship: DidVmRelationship;
    id: string;
    type: string;
    blockchainAccountId?: string;
    publicKeyJwk?: DidDocument["verificationMethod"][number]["publicKeyJwk"];
    publicKeyMultibase?: string;
};
export declare function vmAttributeName(relationship: DidVmRelationship): Hex;
export declare function isVmAttributeName(name: string): boolean;
export declare function vmRelationshipFromAttributeName(name: string): DidVmRelationship | null;
export declare function encodeDidPurposeVmValue(vm: {
    id: string;
    type: string;
    blockchainAccountId?: string;
    publicKeyJwk?: DidPurposeVm["publicKeyJwk"];
    publicKeyMultibase?: string;
}): Hex;
export declare function decodeDidPurposeVmValue(value: Hex, relationship: DidVmRelationship, did: string): DidPurposeVm | null;
/** Encode service payload for `DIDRegistry.setAttribute` value. */
export declare function encodeDidServiceValue(service: {
    id?: string;
    type: string;
    serviceEndpoint: string | string[] | Record<string, unknown>;
    name?: string;
}): Hex;
export declare function decodeDidServiceValue(value: Hex, fallbackType: string, did: string): DidService | null;
export declare function displayNameFromAttribute(value: Hex): string;
/** Minimal / implicit resolve (no chain reads). Enriched resolve is via PerantoClient.resolveDid. */
/**
 * Build a DID Document from controller + optional services, delegates, and purpose VMs.
 * Method v0.2: `sigAuth` → authentication, `veriKey` → assertionMethod,
 * `svc` → capabilityInvocation.
 * Method v0.2.1: `did/vm/*` purpose keys override/enrich authentication, assertionMethod, keyAgreement.
 * `did/name` becomes `alsoKnownAs`.
 */
export declare function resolveDidDocument(did: string, deactivated?: boolean, services?: DidService[], delegates?: DidDelegate[], purposeVms?: DidPurposeVm[], alsoKnownAs?: string[]): DidDocument;
/** @deprecated Prefer `resolveDidDocument` (v0.2). */
export declare function resolveDidMinimal(did: string, deactivated?: boolean, services?: DidService[]): DidDocument;
export declare function schemaIdFromKey(key: string): Hex;
export declare function assertAddress(value: string): Address;
