import type { Hex } from "viem";
import type { ContractAddresses } from "./client";
/** Node-only helper — not safe for browser bundles. */
export declare function loadDeployment(chainId: number): ContractAddresses & {
    schemas?: Record<string, Hex>;
};
