import { type Address, type Hex } from "viem";
import { type PerantoNetwork } from "./did";
export type SignatureScheme = "secp256k1" | "sr25519" | "ed25519";
export type MultiKeyIdentity = {
    /** BIP39 — root común EVM + Substrate. */
    mnemonic: string;
    /** secp256k1 — EVM, PVM eth-rpc, JWT ES256K / did:peranto */
    evm: {
        privateKey: Hex;
        address: Address;
        did: string;
    };
    /** Substrate nativo (SS58, format 42 = generic substrate). */
    substrate: {
        sr25519Address: string;
        ed25519Address: string;
        sr25519PublicKey: Hex;
        ed25519PublicKey: Hex;
    };
    /**
     * AccountId32 desde H160 (suffix 0xee × 12) —
     * mapeo eth→substrate en Hub / pallet-revive.
     */
    evmMappedAccountId32: Hex;
};
/** BIP44 ETH — controller / DID id / gas (method v0.2.1). */
export declare const ETH_PATH_CONTROLLER = "m/44'/60'/0'/0/0";
/** BIP44 ETH — authentication (login / SIWE). */
export declare const ETH_PATH_AUTHENTICATION = "m/44'/60'/0'/0/1";
/** BIP44 ETH — assertionMethod (JWT-VC ES256K). */
export declare const ETH_PATH_ASSERTION = "m/44'/60'/0'/0/2";
/** Substrate hard URI — Ed25519 seed → X25519 keyAgreement. */
export declare const KEY_AGREEMENT_URI_SUFFIX = "//did//keyAgreement//0";
export type PurposeSecpKey = {
    path: string;
    privateKey: Hex;
    address: Address;
    fragment: string;
};
export type PurposeKeyAgreement = {
    uriSuffix: string;
    /** Ed25519 public key (hex) before Montgomery conversion. */
    ed25519PublicKey: Hex;
    /** X25519 public key (32 bytes hex). */
    x25519PublicKey: Hex;
    /** JWK for DID Document (`X25519KeyAgreementKey2020`). */
    publicKeyJwk: {
        kty: "OKP";
        crv: "X25519";
        x: string;
    };
    fragment: string;
};
/** Derived purpose keys (v0.2.1). Controller = index 0 = DID address. */
export type PurposeKeys = {
    controller: PurposeSecpKey;
    authentication: PurposeSecpKey;
    assertion: PurposeSecpKey;
    keyAgreement: PurposeKeyAgreement;
};
export declare function ensureCryptoReady(): Promise<boolean>;
/** H160 → AccountId32 con padding `0xee` (eth-mapped accounts). */
export declare function ethAddressToAccountId32(address: Address): Hex;
/**
 * Derive purpose keys from BIP39 mnemonic (hard paths, method v0.2.1).
 * - secp256k1: BIP44 `m/44'/60'/0'/0/{0,1,2}`
 * - keyAgreement: `{mnemonic}//did//keyAgreement//0` → Ed25519 → X25519
 */
export declare function derivePurposeKeys(mnemonic: string, _network?: PerantoNetwork): Promise<PurposeKeys>;
export declare function createMultiKeyIdentity(network?: PerantoNetwork, words?: 12 | 24): Promise<MultiKeyIdentity>;
export declare function importMultiKeyFromMnemonic(mnemonic: string, network?: PerantoNetwork): Promise<MultiKeyIdentity>;
/** Solo EVM (importación de clave suelta). Sin Substrate hasta vincular mnemonic. */
export declare function importEvmOnlyIdentity(privateKey: Hex, network?: PerantoNetwork): {
    evm: MultiKeyIdentity["evm"];
    evmMappedAccountId32: Hex;
};
export declare function createEvmOnlyIdentity(network?: PerantoNetwork): {
    evm: MultiKeyIdentity["evm"];
    evmMappedAccountId32: Hex;
};
export type SignResult = {
    scheme: SignatureScheme;
    messageEncoding: "utf8" | "hex";
    message: string;
    signature: Hex;
    address: string;
    publicKey?: Hex;
    recoveredAddress?: Address;
};
/**
 * Firma multi-cadena:
 * - secp256k1 → EIP-191 personal_sign (EVM + PVM vía eth-rpc)
 * - sr25519 / ed25519 → firma raw Substrate
 */
export declare function signPayload(params: {
    scheme: SignatureScheme;
    message: string;
    encoding?: "utf8" | "hex";
    evmPrivateKey?: Hex;
    mnemonic?: string;
}): Promise<SignResult>;
/** Firma payload hex de un extrinsic Substrate (txwrapper / dApp construye bytes). */
export declare function signSubstrateExtrinsicPayload(params: {
    scheme: "sr25519" | "ed25519";
    payloadHex: Hex;
    mnemonic: string;
}): Promise<SignResult>;
export declare function verifyPayload(params: {
    scheme: SignatureScheme;
    message: string;
    encoding?: "utf8" | "hex";
    signature: Hex;
    addressOrPublicKey: string;
}): Promise<{
    valid: boolean;
}>;
