import { type Transport } from "viem";
/**
 * Public Paseo eth-rpc for **browsers**.
 *
 * Do not include `services.polkadothub-rpc.com`: 429 responses omit CORS and
 * viem fallback + getLogs turns that into a console flood.
 */
export declare const PASEO_BROWSER_RPC_URLS: readonly ["https://eth-rpc-testnet.polkadot.io/"];
/**
 * Viem transport: Parity only in browser, batched JSON-RPC, bounded retries.
 *
 * Retries are per batched POST rather than per `eth_call`, so backing off on a
 * 429 costs at most a few requests for a whole resolve.
 */
export declare function createRpcTransport(rpcUrl?: string | readonly string[]): Transport;
