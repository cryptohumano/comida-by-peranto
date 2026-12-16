import type { Hex } from "viem";
/** BN254 scalar field (same as Noir Field / Barretenberg Fr). */
export declare const BN254_FR = 21888242871839275222246405745257275088548364400416034343698204167893073703225n;
/** Domain separator for Poseidon-era claims commitments (keccak era was implicit). */
export declare const CLAIMS_COMMIT_VERSION = 2n;
export declare const ALLOWLIST_MAX = 8;
export declare function toField(value: bigint | number | string | Hex): bigint;
export declare function fieldToHex(n: bigint): Hex;
export declare function poseidon7(inputs: readonly bigint[]): bigint;
export declare function poseidon8(inputs: readonly bigint[]): bigint;
