"use strict";
/**
 * Canonical schema keys and claim shapes for Peranto VCs.
 * On-chain registration uses keccak256(schemaKey) as schemaId.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CREDENTIAL_STATUS = exports.SCHEMA_KEYS = void 0;
exports.SCHEMA_KEYS = {
    EcoTestResult: "peranto:EcoTestResult:v1",
    TipReceipt: "peranto:TipReceipt:v1",
    Member: "peranto:Member:v1",
    CommonsWork: "peranto:CommonsWork:v1",
    CareContribution: "peranto:CareContribution:v1",
    LivenessCheck: "peranto:LivenessCheck:v1",
    ProofOfResidence: "peranto:ProofOfResidence:v1",
    /** Off-chain catalog id for DomainLinkageCredential tooling (see docs/well-known-did-configuration.md). */
    DomainLinkage: "peranto:DomainLinkage:v1",
    /** Elegibilidad electoral de laboratorio (attester = MockINE; producción = INE). */
    Elector: "peranto:Elector:v1",
    /** Posesión de FIEL o FIREL ligada al did:peranto. La emite key.peranto.app. */
    KeyPossession: "peranto:KeyPossession:v1",
};
/** CredentialStatus enum on CredentialStatusRegistry */
exports.CREDENTIAL_STATUS = {
    None: 0,
    Active: 1,
    Revoked: 2,
};
