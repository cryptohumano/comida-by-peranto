/**
 * Canonical schema keys and claim shapes for Peranto VCs.
 * On-chain registration uses keccak256(schemaKey) as schemaId.
 */
export declare const SCHEMA_KEYS: {
    readonly EcoTestResult: "peranto:EcoTestResult:v1";
    readonly TipReceipt: "peranto:TipReceipt:v1";
    readonly Member: "peranto:Member:v1";
    readonly CommonsWork: "peranto:CommonsWork:v1";
    readonly CareContribution: "peranto:CareContribution:v1";
    readonly LivenessCheck: "peranto:LivenessCheck:v1";
    readonly ProofOfResidence: "peranto:ProofOfResidence:v1";
    /** Off-chain catalog id for DomainLinkageCredential tooling (see docs/well-known-did-configuration.md). */
    readonly DomainLinkage: "peranto:DomainLinkage:v1";
    /** Elegibilidad electoral de laboratorio (attester = MockINE; producción = INE). */
    readonly Elector: "peranto:Elector:v1";
    /** Posesión de FIEL o FIREL ligada al did:peranto. La emite key.peranto.app. */
    readonly KeyPossession: "peranto:KeyPossession:v1";
};
export type SchemaKey = (typeof SCHEMA_KEYS)[keyof typeof SCHEMA_KEYS];
export type LivenessCheckClaims = {
    provider: string;
    score: number | string;
    checkedAt: string;
    expiresAt: string;
    subjectDid?: string;
    sessionId?: string;
};
export type ProofOfResidenceDocType = "utility" | "lease" | "tax_notice" | "bank_statement" | "other";
export type ProofOfResidenceClaims = {
    country: string;
    docType: ProofOfResidenceDocType | string;
    issuedWithinDays: number | string;
    checkedAt: string;
    expiresAt: string;
    provider: string;
    region?: string;
    subjectDid?: string;
};
/** Claims for DIF DomainLinkageCredential (well-known did-configuration). */
export type DomainLinkageClaims = {
    origin: string;
};
export type ElectorClaims = {
    status: "active" | "suspended" | "revoked" | string;
    sectionId: string;
    entity: string;
    credentialedAt: string;
    expiresAt: string;
    municipality?: string;
    districtId?: string;
    jurisdictionIds?: string[];
};
/** CredentialStatus enum on CredentialStatusRegistry */
export declare const CREDENTIAL_STATUS: {
    readonly None: 0;
    readonly Active: 1;
    readonly Revoked: 2;
};
export type CredentialStatusCode = (typeof CREDENTIAL_STATUS)[keyof typeof CREDENTIAL_STATUS];
