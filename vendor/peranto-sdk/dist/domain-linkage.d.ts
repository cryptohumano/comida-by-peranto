/**
 * DIF Well-Known DID Configuration — Peranto profile.
 * Spec: docs/well-known-did-configuration.md
 */
import type { Address, Hex } from "viem";
import { type DidDocument, type PerantoNetwork } from "./did";
import { type IssuedCredential } from "./vc";
export type DidConfigurationDocument = {
    "@context": string | string[];
    linked_dids: Array<string | DomainLinkageEntry>;
};
export type DomainLinkageEntry = {
    "@context"?: string | string[];
    type?: string | string[];
    issuer?: string;
    issuanceDate?: string;
    expirationDate?: string;
    credentialSubject?: {
        id?: string;
        origin?: string;
    };
    proof?: {
        type?: string;
        jwt?: string;
    };
};
export type DomainLinkageVerifyResult = {
    ok: boolean;
    pageOrigin: string;
    issuerDid?: string;
    origin?: string;
    jwt?: string;
    linkedDomainsOnDid?: string[];
    /** True when on-chain LinkedDomains exists but does not list this origin (hint mismatch). */
    linkedDomainsMismatch?: boolean;
    error?: string;
};
/** Normalize to `scheme://host[:port]` (URL.origin). Rejects non-http(s). */
export declare function normalizeOrigin(input: string): string | null;
export declare function isLocalhostOrigin(origin: string): boolean;
/**
 * Strict origin equality after normalize.
 * Non-localhost MUST use https unless `allowHttp` is true.
 */
export declare function originsMatch(a: string, b: string, opts?: {
    allowHttp?: boolean;
}): boolean;
/** Extract secp256k1 addresses from assertionMethod VMs (+ controller). */
export declare function assertionSignerAddressesFromDidDocument(doc: DidDocument): Address[];
/** Origins listed on LinkedDomains services in the DID Document. */
export declare function linkedDomainOriginsFromDidDocument(doc: DidDocument): string[];
/**
 * Self-issued DomainLinkageCredential (JWT-VC ES256K).
 * Subject DID = issuer DID. Claim: `origin`.
 */
export declare function issueDomainLinkageCredential(params: {
    issuerPrivateKey: Hex;
    network: PerantoNetwork;
    origin: string;
    /** Controller DID address when signing with a purpose assertion key. */
    issuerDidAddress?: Address;
    kid?: string;
}): Promise<IssuedCredential & {
    origin: string;
}>;
/** Build DIF `did-configuration.json` body from linkage JWT(s). */
export declare function buildDidConfiguration(entries: Array<{
    jwt: string;
    issuerDid: string;
    origin: string;
    issuanceDate?: string;
    expirationDate?: string;
}>): DidConfigurationDocument;
export declare function extractLinkageJwts(doc: DidConfigurationDocument): Array<{
    jwt: string;
    entry?: DomainLinkageEntry;
}>;
/**
 * Verify a single DomainLinkage JWT against the page origin (no network).
 */
export declare function verifyDomainLinkageJwt(params: {
    jwt: string;
    pageOrigin: string;
    allowedSignerAddresses?: Address[];
    entryExpirationDate?: string;
    allowHttp?: boolean;
}): Promise<DomainLinkageVerifyResult>;
export type VerifyDomainLinkageOptions = {
    /** Pre-fetched did-configuration.json */
    didConfiguration?: DidConfigurationDocument | string;
    /** Override fetch (tests / Aura). Default: global fetch to well-known URL. */
    fetchDidConfiguration?: (wellKnownUrl: string) => Promise<DidConfigurationDocument>;
    /** Resolve issuer DID for assertion keys + LinkedDomains hint. */
    resolveDid?: (did: string) => Promise<DidDocument>;
    /** Expected service DID (session). If set, must match issuer. */
    expectedDid?: string;
    allowHttp?: boolean;
    /**
     * Subpath prefix when the app is not at the origin root (GitHub Pages project
     * sites, Vite `base`, etc.). Example: `/peranto-protocol`.
     */
    wellKnownBasePath?: string;
    /** Browser pathname used to infer a project-site prefix (content scripts). */
    pathname?: string;
    /** Full page URL (hash stripped internally) for GitHub Pages / Vite base. */
    pageHref?: string;
};
/** Candidate URLs for DIF well-known, including subpath deployments. */
export declare function wellKnownDidConfigurationUrls(pageOrigin: string, opts?: {
    basePath?: string;
    pathname?: string;
    pageHref?: string;
}): string[];
/**
 * Full wallet check: load well-known for pageOrigin, verify DomainLinkageCredential.
 */
export declare function verifyDomainLinkage(pageOriginInput: string, opts?: VerifyDomainLinkageOptions): Promise<DomainLinkageVerifyResult>;
/** Convenience: issue + wrap as did-configuration.json */
export declare function createDidConfigurationForOrigin(params: {
    issuerPrivateKey: Hex;
    network: PerantoNetwork;
    origin: string;
    issuerDidAddress?: Address;
    kid?: string;
    expirationDate?: string;
}): Promise<{
    issued: IssuedCredential & {
        origin: string;
    };
    didConfiguration: DidConfigurationDocument;
    wellKnownPath: string;
}>;
