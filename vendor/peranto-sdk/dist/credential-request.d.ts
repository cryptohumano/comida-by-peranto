import { type Address } from "viem";
export declare const JOIN_REQUEST_TYPE = "peranto.joinRequest";
export declare const CREDENTIAL_REQUEST_TYPE = "peranto.credentialRequest";
export type OffchainRequestType = typeof JOIN_REQUEST_TYPE | typeof CREDENTIAL_REQUEST_TYPE;
export type ParsedOffchainRequest = {
    type?: string;
    schemaKey: string;
    subjectAddress: Address;
    subjectDid?: string;
    subjectName?: string;
    note?: string;
    claims: Record<string, unknown>;
    disco?: {
        name?: string;
        address?: Address;
    } | null;
    createdAt?: string;
};
/** Parse `peranto.joinRequest` or `peranto.credentialRequest` JSON. */
export declare function parseOffchainRequest(raw: string): ParsedOffchainRequest;
export declare function buildJoinRequest(opts: {
    disco: {
        name: string;
        address: Address;
    };
    subject: {
        did: string;
        address: Address;
        name?: string;
    };
    schemaKey?: string;
    note?: string;
    createdAt?: string;
}): Record<string, unknown>;
export declare function isMemberSchemaKey(schemaKey: string): boolean;
