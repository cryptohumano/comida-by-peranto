import { type Abi, type Address, type GetContractEventsParameters, type Hex, type Log } from "viem";
type Client = {
    getBlockNumber: () => Promise<bigint>;
    getContractEvents: (args: GetContractEventsParameters) => Promise<Log[]>;
};
export type ChunkedLogsResult = {
    logs: Log[];
    fromBlock: bigint;
    toBlock: bigint;
};
/**
 * Fetch contract events in chunks within a recent lookback window.
 * Avoids `fromBlock: 0` which Hub TestNet eth-rpc rejects as Invalid params.
 *
 * Pass `fromBlock` (absolute) for incremental sync after the first lookback.
 * Chunks run with bounded concurrency (default 8).
 */
export declare function getContractEventsChunked(client: Client, params: {
    address: Address;
    abi: Abi;
    eventName: string;
    args?: any;
    lookback?: bigint;
    chunkSize?: bigint;
    /** Absolute start block (overrides lookback window). */
    fromBlock?: bigint;
    toBlock?: bigint;
    concurrency?: number;
}): Promise<Log[]>;
/** Same as `getContractEventsChunked` but also returns the scanned block range. */
export declare function getContractEventsChunkedDetailed(client: Client, params: {
    address: Address;
    abi: Abi;
    eventName: string;
    args?: any;
    lookback?: bigint;
    chunkSize?: bigint;
    fromBlock?: bigint;
    toBlock?: bigint;
    concurrency?: number;
}): Promise<ChunkedLogsResult>;
/** Default window for plain native transfers (block walk is heavier than getLogs). */
export declare const NATIVE_TRANSFER_LOOKBACK = 2500n;
type BlockClient = {
    getBlockNumber: () => Promise<bigint>;
    getBlock: (args: {
        blockNumber: bigint;
        includeTransactions?: boolean;
    }) => Promise<{
        number: bigint | null;
        transactions: Array<Hex | {
            hash: Hex;
            from: Address;
            to: Address | null;
            value: bigint;
            input?: Hex;
            transactionIndex?: number | null;
        }>;
    }>;
};
/**
 * Scan recent blocks for plain native transfers (empty calldata, value > 0)
 * involving `account` as from (send) or to (receive).
 * Skips contract calls (tips/contribute already covered by event logs).
 */
export declare function scanNativeTransfers(client: BlockClient, account: Address, opts?: {
    fromBlock?: bigint;
    toBlock?: bigint;
    lookback?: bigint;
}): Promise<Array<{
    direction: "send" | "receive";
    txHash: Hex;
    blockNumber: bigint;
    transactionIndex: number;
    counterpart: Address;
    valueWei: bigint;
}>>;
/** Same as NameRegistry._validateAndHash (keccak256 of UTF-8 bytes). */
export declare function labelHashOf(label: string): Hex;
export {};
