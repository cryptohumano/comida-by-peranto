import { type Address, type Hex } from "viem";
import { type PerantoNetwork } from "./did";
export type EcoTestClaims = {
    sampleId: string;
    testType: string;
    result: string | number;
    unit: string;
    labName: string;
    testedAt: string;
};
export type IssuedCredential = {
    jwt: string;
    credHash: Hex;
    issuerDid: string;
    subjectDid: string;
    schemaKey: string;
    payload: Record<string, unknown>;
};
declare function publicJwkFromPrivate(privateKey: Hex): {
    kty: "EC";
    crv: string;
    x: string;
    y: string;
    alg: string;
};
export type MemberClaims = {
    fullName: string;
    status: string;
    enrolledAt: string;
    channel?: string;
    photoUri?: string;
    photoHash?: string;
    age?: number | string;
    occupation?: string;
    municipality?: string;
    activities?: string | string[];
    phone?: string;
    contributionHint?: string | number;
};
/** Generic JWT-VC (ES256K). Use for Member, CommonsWork, Care, or arbitrary schemas. */
export declare function issueJwtCredential(params: {
    issuerPrivateKey: Hex;
    network: PerantoNetwork;
    subjectAddress: Address;
    claims: Record<string, unknown>;
    schemaKey: string;
    credentialType?: string;
    /**
     * Controller DID address when signing with a purpose assertion key
     * (iss = controller DID; kid = #key-assertion).
     */
    issuerDidAddress?: Address;
    /** JWT `kid` (e.g. `did:…#key-assertion`). */
    kid?: string;
    credentialStatus?: {
        contractAddress: Address;
        chainId: number;
    };
}): Promise<IssuedCredential>;
export declare function issueEcoTestCredential(params: {
    issuerPrivateKey: Hex;
    network: PerantoNetwork;
    subjectAddress: Address;
    claims: EcoTestClaims;
    schemaKey?: string;
    credentialStatus?: {
        contractAddress: Address;
        chainId: number;
    };
}): Promise<IssuedCredential>;
export declare function issueMemberCredential(params: {
    issuerPrivateKey: Hex;
    network: PerantoNetwork;
    subjectAddress: Address;
    claims: MemberClaims;
    credentialStatus?: {
        contractAddress: Address;
        chainId: number;
    };
}): Promise<IssuedCredential>;
export declare function verifyEcoTestJwt(jwt: string, expectedIssuerAddress?: Address, 
/** Extra secp256k1 addresses allowed to sign (e.g. purpose assertion key). */
allowedSignerAddresses?: Address[]): Promise<{
    valid: boolean;
    issuerDid: string;
    subjectDid: string;
    vc: Record<string, unknown>;
    credHash: Hex;
    error?: string;
}>;
/**
 * Decode JWT payload without verifying the signature (for vault UI display).
 * Claims live in `vc.credentialSubject`.
 */
export declare function peekJwtClaims(jwt: string): {
    ok: boolean;
    issuerDid?: string;
    subjectDid?: string;
    schemaKey?: string;
    types?: string[];
    claims: Record<string, unknown>;
    error?: string;
};
export { publicJwkFromPrivate };
