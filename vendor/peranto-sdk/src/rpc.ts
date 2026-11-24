import { fallback, http, type Transport } from "viem";

/**
 * Public Paseo eth-rpc for **browsers**.
 *
 * Do not include `services.polkadothub-rpc.com`: 429 responses omit CORS and
 * viem fallback + getLogs turns that into a console flood.
 */
export const PASEO_BROWSER_RPC_URLS = [
  "https://eth-rpc-testnet.polkadot.io/",
] as const;

const HUB_RPC_HOST = "polkadothub-rpc.com";

/**
 * Batch window. Resolve fans out with `Promise.all` (attributeNameAt × N,
 * delegates, `deactivated`…); same-tick coalescing turns that burst into one
 * POST, which is what keeps the public endpoint from answering 429.
 */
const BATCH_SIZE = 10;

function isHubRpc(url: string): boolean {
  return url.includes(HUB_RPC_HOST);
}

function uniqueUrls(rpcUrl?: string | readonly string[]): string[] {
  const raw = Array.isArray(rpcUrl)
    ? rpcUrl
    : rpcUrl
      ? [rpcUrl]
      : [...PASEO_BROWSER_RPC_URLS];
  const out: string[] = [];
  for (const u of raw) {
    const t = u?.trim();
    if (!t || isHubRpc(t) || out.includes(t)) continue;
    out.push(t);
  }
  return out.length ? out : [...PASEO_BROWSER_RPC_URLS];
}

/**
 * Viem transport: Parity only in browser, batched JSON-RPC, bounded retries.
 *
 * Retries are per batched POST rather than per `eth_call`, so backing off on a
 * 429 costs at most a few requests for a whole resolve.
 */
export function createRpcTransport(
  rpcUrl?: string | readonly string[]
): Transport {
  const urls = uniqueUrls(rpcUrl);
  const transports = urls.map((url) =>
    http(url, {
      timeout: 20_000,
      batch: { batchSize: BATCH_SIZE, wait: 0 },
      retryCount: 2,
      retryDelay: 300,
    })
  );
  if (transports.length === 1) return transports[0];
  return fallback(transports, { retryCount: 0 });
}
