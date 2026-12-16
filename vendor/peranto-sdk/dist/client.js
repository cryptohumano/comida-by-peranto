"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getContract = exports.parseEther = exports.schemaIdFromKey = exports.parseDid = exports.formatDid = exports.PerantoClient = exports.NATIVE_TOKEN = void 0;
const viem_1 = require("viem");
Object.defineProperty(exports, "getContract", { enumerable: true, get: function () { return viem_1.getContract; } });
Object.defineProperty(exports, "parseEther", { enumerable: true, get: function () { return viem_1.parseEther; } });
const rpc_1 = require("./rpc");
const accounts_1 = require("viem/accounts");
const chains_1 = require("viem/chains");
const abi_1 = require("./abi");
var abi_2 = require("./abi");
Object.defineProperty(exports, "NATIVE_TOKEN", { enumerable: true, get: function () { return abi_2.NATIVE_TOKEN; } });
const did_1 = require("./did");
Object.defineProperty(exports, "formatDid", { enumerable: true, get: function () { return did_1.formatDid; } });
Object.defineProperty(exports, "parseDid", { enumerable: true, get: function () { return did_1.parseDid; } });
Object.defineProperty(exports, "schemaIdFromKey", { enumerable: true, get: function () { return did_1.schemaIdFromKey; } });
const vc_1 = require("./vc");
const domain_linkage_1 = require("./domain-linkage");
const wallet_1 = require("./wallet");
const logs_1 = require("./logs");
const activity_1 = require("./activity");
const paseoChain = {
    id: 420420417,
    name: "Polkadot Hub TestNet",
    nativeCurrency: { name: "PAS", symbol: "PAS", decimals: 18 },
    rpcUrls: {
        default: { http: [...rpc_1.PASEO_BROWSER_RPC_URLS] },
    },
};
function chainFor(network) {
    switch (network) {
        case "paseo":
            return paseoChain;
        case "base":
            return chains_1.base;
        case "baseSepolia":
            return chains_1.baseSepolia;
        case "arbitrum":
            return chains_1.arbitrum;
        case "arbitrumSepolia":
            return chains_1.arbitrumSepolia;
        case "hardhat":
        case "localhost":
        default:
            return chains_1.hardhat;
    }
}
class PerantoClient {
    network;
    addresses;
    /** Typed loosely to avoid duplicate-viem TS2719 across workspaces. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    publicClient;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    walletClient;
    privateKey;
    /** BIP39 — used to derive assertion / purpose keys when issuing VCs. */
    mnemonic;
    /** Optional override for JWT-VC ES256K (defaults to derived assertion or controller). */
    assertionPrivateKey;
    constructor(opts) {
        this.network = opts.network;
        this.addresses = opts.addresses;
        this.privateKey = opts.privateKey;
        this.mnemonic = opts.mnemonic?.trim();
        this.assertionPrivateKey = opts.assertionPrivateKey;
        const chain = chainFor(opts.network);
        const transport = (0, rpc_1.createRpcTransport)(opts.rpcUrl ??
            (opts.network === "paseo"
                ? rpc_1.PASEO_BROWSER_RPC_URLS
                : "http://127.0.0.1:8545"));
        this.publicClient = (0, viem_1.createPublicClient)({
            chain,
            transport,
        });
        if (opts.privateKey) {
            const account = (0, accounts_1.privateKeyToAccount)(opts.privateKey);
            this.walletClient = (0, viem_1.createWalletClient)({
                account,
                chain,
                transport,
            });
        }
    }
    /**
     * Hub TestNet eth-rpc often rejects EIP-1559 txs from newly funded accounts
     * (`Invalid Transaction`). Prefer legacy `gasPrice` on paseo.
     */
    async paseoFeeFields() {
        if (this.network !== "paseo")
            return {};
        const gasPrice = await this.publicClient.getGasPrice();
        return { type: "legacy", gasPrice };
    }
    async writeContract(params) {
        this.requireWallet();
        const fees = await this.paseoFeeFields();
        const base = { ...params };
        Object.assign(base, fees);
        // Avoid huge fixed gas caps: at ~1000 gwei, oversized gas locks more PAS
        // than a freshly funded demo wallet holds (Invalid Transaction).
        if (this.network === "paseo" && base.gas == null) {
            try {
                const estimated = await this.publicClient.estimateContractGas({
                    ...params,
                    account: this.walletClient.account,
                });
                base.gas = (estimated * 15n) / 10n; // +50% headroom for PVM
            }
            catch {
                /* let viem estimate at send time */
            }
        }
        return this.walletClient.writeContract(base);
    }
    async sendTransaction(params) {
        this.requireWallet();
        const fees = await this.paseoFeeFields();
        const base = { ...params };
        Object.assign(base, fees);
        return this.walletClient.sendTransaction(base);
    }
    get accountAddress() {
        return this.walletClient?.account?.address;
    }
    async resolveDid(did, opts) {
        const { address } = (0, did_1.parseDid)(did);
        const [deactivated, collected, delegates] = await Promise.all([
            this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "deactivated",
                args: [address],
            }),
            this.collectDidServices(did, address, opts),
            this.collectDidDelegates(address),
        ]);
        return (0, did_1.resolveDidDocument)(did, Boolean(deactivated), collected.services, delegates, collected.purposeVms, collected.alsoKnownAs);
    }
    /** Active delegates from on-chain enumerable list (method v0.2). */
    async collectDidDelegates(identity) {
        try {
            const count = (await this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "delegateCount",
                args: [identity],
            }));
            if (count === 0n)
                return [];
            const now = Math.floor(Date.now() / 1000);
            const n = Number(count);
            const rows = await Promise.all(Array.from({ length: n }, (_, i) => this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "delegateAt",
                args: [identity, BigInt(i)],
            })));
            const out = [];
            for (const row of rows) {
                const validTo = Number(row[2]);
                if (validTo <= now)
                    continue;
                out.push({
                    delegateType: (0, did_1.delegateTypeFromBytes32)(row[0]),
                    address: (0, viem_1.getAddress)(row[1]),
                    validTo,
                });
            }
            return out;
        }
        catch {
            // Pre-v0.2 registry without enumerable delegates
            return [];
        }
    }
    /**
     * Prefer on-chain attribute storage (v0.2). Fall back to event lookback when
     * storage is unsupported (legacy registry), unless `storageOnly`.
     */
    async collectDidServices(did, identity, opts) {
        const fromStorage = await this.collectDidServicesFromStorage(did, identity);
        if (fromStorage?.supported) {
            let syncedToBlock = 0n;
            if (!opts?.storageOnly) {
                try {
                    syncedToBlock = await this.publicClient.getBlockNumber();
                }
                catch {
                    syncedToBlock = 0n;
                }
            }
            return {
                services: fromStorage.services,
                purposeVms: fromStorage.purposeVms,
                alsoKnownAs: fromStorage.alsoKnownAs,
                syncedToBlock,
            };
        }
        if (opts?.storageOnly) {
            return { services: [], purposeVms: [], syncedToBlock: 0n };
        }
        return this.collectDidServicesFromEvents(did, identity, opts);
    }
    async collectDidServicesFromStorage(did, identity) {
        try {
            const count = (await this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "attributeCount",
                args: [identity],
            }));
            const now = Math.floor(Date.now() / 1000);
            const out = [];
            const purposeVms = [];
            if (count === 0n) {
                return { services: out, purposeVms, alsoKnownAs: [], supported: true };
            }
            const n = Number(count);
            // Parallel eth_calls (avoids sequential round-trips; no Multicall3 dependency).
            const names = await Promise.all(Array.from({ length: n }, (_, i) => this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "attributeNameAt",
                args: [identity, BigInt(i)],
            })));
            const interesting = [];
            for (const name of names) {
                const nameStr = (0, did_1.attributeNameFromBytes32)(name);
                if (nameStr === "did/name") {
                    interesting.push({ name, nameStr, kind: "name" });
                }
                else if ((0, did_1.isServiceAttributeName)(nameStr)) {
                    interesting.push({ name, nameStr, kind: "svc" });
                }
                else if ((0, did_1.isVmAttributeName)(nameStr)) {
                    interesting.push({ name, nameStr, kind: "vm" });
                }
            }
            if (interesting.length === 0) {
                return { services: out, purposeVms, alsoKnownAs: [], supported: true };
            }
            const rows = await Promise.all(interesting.map((item) => this.publicClient.readContract({
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                functionName: "getAttribute",
                args: [identity, item.name],
            })));
            const alsoKnownAs = [];
            for (let i = 0; i < interesting.length; i++) {
                const item = interesting[i];
                const [value, validTo, active] = rows[i];
                if (!active || Number(validTo) <= now)
                    continue;
                if (item.kind === "name") {
                    const text = (0, did_1.displayNameFromAttribute)(value);
                    if (text)
                        alsoKnownAs.push(text);
                    continue;
                }
                if (item.kind === "svc") {
                    const type = (0, did_1.serviceTypeFromAttributeName)(item.nameStr);
                    const attrKey = (0, did_1.serviceAttrKeyFromAttributeName)(item.nameStr);
                    const svc = (0, did_1.decodeDidServiceValue)(value, type, did);
                    if (svc) {
                        const slot = (0, did_1.serviceSlotFromAttributeName)(item.nameStr);
                        out.push({
                            ...svc,
                            attrKey,
                            name: svc.name?.trim() || slot || undefined,
                        });
                    }
                }
                else {
                    const rel = (0, did_1.vmRelationshipFromAttributeName)(item.nameStr);
                    if (!rel)
                        continue;
                    const vm = (0, did_1.decodeDidPurposeVmValue)(value, rel, did);
                    if (vm)
                        purposeVms.push(vm);
                }
            }
            return { services: out, purposeVms, alsoKnownAs, supported: true };
        }
        catch {
            return null;
        }
    }
    /** Rebuild services from `DIDAttributeChanged` events (legacy / fallback). */
    async collectDidServicesFromEvents(did, identity, opts) {
        const cold = opts?.fromBlock === undefined;
        const { logs, toBlock } = await (0, logs_1.getContractEventsChunkedDetailed)(this.publicClient, {
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            eventName: "DIDAttributeChanged",
            args: { identity },
            lookback: opts?.lookback ?? (cold ? 500000n : undefined),
            chunkSize: opts?.chunkSize ?? 4000n,
            fromBlock: opts?.fromBlock,
            toBlock: opts?.toBlock,
            concurrency: opts?.concurrency ?? 8,
        });
        const ordered = [...logs].sort((a, b) => {
            const ba = a.blockNumber ?? 0n;
            const bb = b.blockNumber ?? 0n;
            if (ba !== bb)
                return ba < bb ? -1 : 1;
            const la = a.logIndex ?? 0;
            const lb = b.logIndex ?? 0;
            return la - lb;
        });
        const now = Math.floor(Date.now() / 1000);
        const latest = new Map();
        if (!cold && opts?.seedServices?.length) {
            for (const s of opts.seedServices) {
                if (!s.attrKey)
                    continue;
                const nameStr = `did/svc/${s.attrKey}`;
                const payload = (0, did_1.encodeDidServiceValue)({
                    id: s.id,
                    type: s.type,
                    serviceEndpoint: s.serviceEndpoint,
                    name: s.name,
                });
                latest.set(nameStr, {
                    value: payload,
                    validTo: now + 60 * 60 * 24 * 365 * 100,
                });
            }
        }
        for (const log of ordered) {
            const args = log
                .args;
            if (!args?.name || args.value === undefined || args.validTo === undefined) {
                continue;
            }
            const nameStr = (0, did_1.attributeNameFromBytes32)(args.name);
            if (nameStr !== "did/name" &&
                !(0, did_1.isServiceAttributeName)(nameStr) &&
                !(0, did_1.isVmAttributeName)(nameStr)) {
                continue;
            }
            latest.set(nameStr, {
                value: args.value,
                validTo: Number(args.validTo),
            });
        }
        const out = [];
        const purposeVms = [];
        const alsoKnownAs = [];
        for (const [nameStr, entry] of latest) {
            if (entry.validTo <= now)
                continue;
            if (nameStr === "did/name") {
                const text = (0, did_1.displayNameFromAttribute)(entry.value);
                if (text)
                    alsoKnownAs.push(text);
                continue;
            }
            if ((0, did_1.isServiceAttributeName)(nameStr)) {
                const type = (0, did_1.serviceTypeFromAttributeName)(nameStr);
                const attrKey = (0, did_1.serviceAttrKeyFromAttributeName)(nameStr);
                const svc = (0, did_1.decodeDidServiceValue)(entry.value, type, did);
                if (svc) {
                    const slot = (0, did_1.serviceSlotFromAttributeName)(nameStr);
                    out.push({
                        ...svc,
                        attrKey,
                        name: svc.name?.trim() || slot || undefined,
                    });
                }
            }
            else {
                const rel = (0, did_1.vmRelationshipFromAttributeName)(nameStr);
                if (!rel)
                    continue;
                const vm = (0, did_1.decodeDidPurposeVmValue)(entry.value, rel, did);
                if (vm)
                    purposeVms.push(vm);
            }
        }
        return { services: out, purposeVms, alsoKnownAs, syncedToBlock: toBlock };
    }
    async addDelegate(opts) {
        this.requireWallet();
        const identity = opts.identity ?? this.accountAddress;
        const hash = await this.writeContract({
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            functionName: "addDelegate",
            args: [
                identity,
                (0, did_1.delegateTypeToBytes32)(opts.delegateType),
                opts.delegate,
                opts.validitySeconds,
            ],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async revokeDelegate(opts) {
        this.requireWallet();
        const identity = opts.identity ?? this.accountAddress;
        const hash = await this.writeContract({
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            functionName: "revokeDelegate",
            args: [
                identity,
                (0, did_1.delegateTypeToBytes32)(opts.delegateType),
                opts.delegate,
            ],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async validDelegate(identity, delegateType, delegate) {
        return (await this.publicClient.readContract({
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            functionName: "validDelegate",
            args: [identity, (0, did_1.delegateTypeToBytes32)(delegateType), delegate],
        }));
    }
    /** Convenience: grant `svc` scope so `delegate` can update did/svc/* attributes. */
    async addServiceDelegate(delegate, validitySeconds = did_1.DID_SERVICE_DEFAULT_VALIDITY) {
        return this.addDelegate({
            delegateType: did_1.DELEGATE_TYPE_SVC,
            delegate,
            validitySeconds,
        });
    }
    /**
     * Set a DID attribute. Defaults to the session account as `identity`.
     * A valid `svc` delegate may pass the controller identity to update `did/svc/*`.
     */
    async setDidAttribute(name, value, validitySeconds = did_1.DID_SERVICE_DEFAULT_VALIDITY, identity) {
        this.requireWallet();
        const id = identity ?? this.accountAddress;
        const nameBytes = typeof name === "string" && !name.startsWith("0x")
            ? (0, did_1.attributeNameToBytes32)(name)
            : name;
        const hash = await this.writeContract({
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            functionName: "setAttribute",
            args: [id, nameBytes, value, validitySeconds],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    /** Publish or refresh a DID Document service endpoint. */
    async setDidService(opts) {
        const target = opts.identity ?? this.accountAddress;
        const did = (0, did_1.formatDid)(this.network, target);
        const attrKey = opts.key?.trim()
            ? `${opts.type.trim()}.${opts.key.trim()}`
            : opts.type.trim();
        const display = opts.name?.trim() || opts.key?.trim() || undefined;
        const payload = (0, did_1.encodeDidServiceValue)({
            id: opts.id ?? `${did}#service-${attrKey}`,
            type: opts.type,
            serviceEndpoint: opts.serviceEndpoint,
            name: display,
        });
        return this.setDidAttribute((0, did_1.serviceAttributeName)(opts.type, opts.key), payload, opts.validitySeconds ?? did_1.DID_SERVICE_DEFAULT_VALIDITY, target);
    }
    /** Expire a service attribute (validTo = now). Pass `key` if you used a slot. */
    async clearDidService(type, key) {
        return this.setDidAttribute((0, did_1.serviceAttributeName)(type, key), "0x", 0n);
    }
    /** Clear by the stored `attrKey` (`LinkedDomains` or `LinkedDomains.github`). */
    async clearDidServiceByAttrKey(attrKey) {
        const dot = attrKey.indexOf(".");
        if (dot === -1)
            return this.clearDidService(attrKey);
        return this.clearDidService(attrKey.slice(0, dot), attrKey.slice(dot + 1));
    }
    /**
     * Publish purpose verification methods (`did/vm/*`) from derived keys.
     * Owner-only; three sequential `setAttribute` txs (auth, assertion, keyAgreement).
     */
    async publishPurposeKeys(keys, validitySeconds = did_1.DID_SERVICE_DEFAULT_VALIDITY) {
        this.requireWallet();
        const did = (0, did_1.formatDid)(this.network, this.accountAddress);
        const chainId = did_1.NETWORK_CHAIN_ID[this.network];
        const hashes = [];
        const authPayload = (0, did_1.encodeDidPurposeVmValue)({
            id: `${did}#${keys.authentication.fragment}`,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            blockchainAccountId: `eip155:${chainId}:${keys.authentication.address}`,
        });
        hashes.push(await this.setDidAttribute((0, did_1.vmAttributeName)("authentication"), authPayload, validitySeconds));
        const assertPayload = (0, did_1.encodeDidPurposeVmValue)({
            id: `${did}#${keys.assertion.fragment}`,
            type: "EcdsaSecp256k1RecoveryMethod2020",
            blockchainAccountId: `eip155:${chainId}:${keys.assertion.address}`,
        });
        hashes.push(await this.setDidAttribute((0, did_1.vmAttributeName)("assertionMethod"), assertPayload, validitySeconds));
        const kaPayload = (0, did_1.encodeDidPurposeVmValue)({
            id: `${did}#${keys.keyAgreement.fragment}`,
            type: "X25519KeyAgreementKey2020",
            publicKeyJwk: keys.keyAgreement.publicKeyJwk,
        });
        hashes.push(await this.setDidAttribute((0, did_1.vmAttributeName)("keyAgreement"), kaPayload, validitySeconds));
        return { hashes, did };
    }
    /** Derive purpose keys from mnemonic and publish on-chain. */
    async publishPurposeKeysFromMnemonic(mnemonic, validitySeconds) {
        const keys = await (0, wallet_1.derivePurposeKeys)(mnemonic, this.network);
        if (keys.controller.address.toLowerCase() !==
            this.accountAddress.toLowerCase()) {
            throw new Error("Mnemonic no corresponde al controller de la sesión (path m/44'/60'/0'/0/0)");
        }
        return this.publishPurposeKeys(keys, validitySeconds);
    }
    async clearPurposeVm(relationship) {
        return this.setDidAttribute((0, did_1.vmAttributeName)(relationship), "0x", 0n);
    }
    async deactivateDid(identity) {
        this.requireWallet();
        const id = identity ?? this.accountAddress;
        const hash = await this.writeContract({
            address: this.addresses.DIDRegistry,
            abi: abi_1.didRegistryAbi,
            functionName: "deactivate",
            args: [id],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async releaseName(label) {
        this.requireWallet();
        if (!this.addresses.NameRegistry) {
            throw new Error("NameRegistry not in deployment");
        }
        const hash = await this.writeContract({
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            functionName: "release",
            args: [label],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async registerSchema(schemaKey, schemaBody, uri) {
        this.requireWallet();
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const schemaHash = (0, did_1.schemaIdFromKey)(schemaBody);
        const hash = await this.writeContract({
            address: this.addresses.SchemaRegistry,
            abi: abi_1.schemaRegistryAbi,
            functionName: "registerSchema",
            args: [schemaId, schemaHash, uri],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { schemaId, schemaHash, txHash: hash };
    }
    /** Ensure ERC-20 allowance for `spender`; no-op for native token. */
    async ensureAllowance(token, spender, amount) {
        if (token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase() || amount === 0n) {
            return undefined;
        }
        this.requireWallet();
        const owner = this.walletClient.account.address;
        const allowance = await this.publicClient.readContract({
            address: token,
            abi: abi_1.erc20PaymentAbi,
            functionName: "allowance",
            args: [owner, spender],
        });
        if (allowance >= amount)
            return undefined;
        const hash = await this.writeContract({
            address: token,
            abi: abi_1.erc20PaymentAbi,
            functionName: "approve",
            args: [spender, amount],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async listPaymentTokens() {
        const treasury = this.requireTreasury();
        return [
            ...(await this.publicClient.readContract({
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                functionName: "getAllowedTokens",
            })),
        ];
    }
    async stakeAndJoin(schemaKey, stakeWei, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const minStake = stakeWei ??
            (await this.publicClient.readContract({
                address: this.addresses.AttesterRegistry,
                abi: abi_1.attesterRegistryAbi,
                functionName: "minStake",
                args: [token],
            }));
        const isNative = token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase();
        if (!isNative) {
            await this.ensureAllowance(token, this.addresses.AttesterRegistry, minStake);
        }
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "stakeAndJoin",
            args: [schemaId, token, minStake],
            value: isNative ? minStake : 0n,
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { schemaId, txHash: hash, stake: minStake, token };
    }
    /**
     * Link another schema without extra stake (requires min stake already met,
     * including when minStake is 0).
     */
    async addSchema(schemaKey) {
        this.requireWallet();
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "addSchema",
            args: [schemaId],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { schemaId, txHash: hash };
    }
    /** Governance: authorize attester for a schema without stake. */
    async authorizeAttester(attester, schemaKey) {
        this.requireWallet();
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "authorizeAttester",
            args: [attester, schemaId],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { schemaId, txHash: hash, attester };
    }
    /** Governance: revoke attester authorization for a schema. */
    async revokeAttester(attester, schemaKey) {
        this.requireWallet();
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "revokeAttester",
            args: [attester, schemaId],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { schemaId, txHash: hash, attester };
    }
    async getMinStake(token = abi_1.NATIVE_TOKEN) {
        return this.publicClient.readContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "minStake",
            args: [token],
        });
    }
    async getAttesterStake(attester, token = abi_1.NATIVE_TOKEN) {
        return this.publicClient.readContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "stakeOf",
            args: [attester, token],
        });
    }
    async getUnbondDelay() {
        return this.publicClient.readContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "unbondDelay",
        });
    }
    async getUnbondReleaseAt(attester) {
        return this.publicClient.readContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "unbondReleaseAt",
            args: [attester],
        });
    }
    async startUnbond() {
        this.requireWallet();
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "startUnbond",
            args: [],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { txHash: hash };
    }
    async withdrawAttesterStake(token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "withdraw",
            args: [token],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { txHash: hash, token };
    }
    /**
     * Ensure this wallet can anchor `schemaKey`: no-op if already authorized;
     * otherwise `addSchema` when min stake is met, else `stakeAndJoin`.
     */
    async ensureAttesterForSchema(schemaKey, stakeWei, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const me = this.accountAddress;
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        if (await this.isAuthorized(me, schemaKey)) {
            return { schemaKey, schemaId, skipped: true, via: "existing" };
        }
        const minStake = stakeWei ?? (await this.getMinStake(token));
        const stake = await this.getAttesterStake(me, token);
        if (stake >= minStake) {
            const res = await this.addSchema(schemaKey);
            return {
                schemaKey,
                schemaId,
                skipped: false,
                via: "addSchema",
                txHash: res.txHash,
                stake,
            };
        }
        const joined = await this.stakeAndJoin(schemaKey, stakeWei, token);
        return {
            schemaKey,
            schemaId,
            skipped: false,
            via: "stakeAndJoin",
            txHash: joined.txHash,
            stake: joined.stake,
        };
    }
    async isAuthorized(attester, schemaKey) {
        return this.publicClient.readContract({
            address: this.addresses.AttesterRegistry,
            abi: abi_1.attesterRegistryAbi,
            functionName: "isAuthorized",
            args: [attester, (0, did_1.schemaIdFromKey)(schemaKey)],
        });
    }
    async issueAndAnchor(subject, claims, schemaKey = "peranto:EcoTestResult:v1") {
        return this.issueAndAnchorClaims(subject, claims, schemaKey, "EcoTestResult");
    }
    /** Emit + anchor any schema (Member, CommonsWork, Care, compliance, custom). */
    async issueAndAnchorClaims(subject, claims, schemaKey, credentialType, opts) {
        this.requireWallet();
        const controller = this.accountAddress;
        let signingKey = this.privateKey;
        let kid;
        let issuerDidAddress;
        if (this.assertionPrivateKey) {
            signingKey = this.assertionPrivateKey;
            issuerDidAddress = controller;
            kid = `${(0, did_1.formatDid)(this.network, controller)}#key-assertion`;
        }
        else if (this.mnemonic) {
            try {
                const doc = await this.resolveDid((0, did_1.formatDid)(this.network, controller));
                const hasAssertVm = doc.assertionMethod.some((id) => id.includes("#key-assertion"));
                if (hasAssertVm) {
                    const keys = await (0, wallet_1.derivePurposeKeys)(this.mnemonic, this.network);
                    signingKey = keys.assertion.privateKey;
                    issuerDidAddress = controller;
                    kid = `${(0, did_1.formatDid)(this.network, controller)}#key-assertion`;
                }
            }
            catch {
                /* fallback controller */
            }
        }
        const issued = await (0, vc_1.issueJwtCredential)({
            issuerPrivateKey: signingKey,
            issuerDidAddress,
            kid,
            network: this.network,
            subjectAddress: subject,
            claims,
            schemaKey,
            credentialType,
            credentialStatus: {
                contractAddress: this.addresses.CredentialStatusRegistry,
                chainId: did_1.NETWORK_CHAIN_ID[this.network],
            },
        });
        const token = (opts?.paymentToken ?? abi_1.NATIVE_TOKEN);
        const fee = await this.getAnchorFee(token);
        const isNative = token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase();
        if (!isNative && fee > 0n) {
            await this.ensureAllowance(token, this.addresses.CredentialStatusRegistry, fee);
        }
        const until = opts?.validUntil != null ? BigInt(opts.validUntil) : 0n;
        const useV2 = until > 0n;
        const commitment = (opts?.claimsCommitment || issued.credHash);
        const hash = useV2
            ? await this.writeContract({
                address: this.addresses.CredentialStatusRegistry,
                abi: abi_1.credentialStatusAbi,
                functionName: "anchorV2",
                args: [
                    issued.credHash,
                    (0, did_1.schemaIdFromKey)(schemaKey),
                    subject,
                    until,
                    commitment,
                    token,
                    fee,
                ],
                value: isNative ? fee : 0n,
                chain: chainFor(this.network),
                account: this.walletClient.account,
            })
            : await this.writeContract({
                address: this.addresses.CredentialStatusRegistry,
                abi: abi_1.credentialStatusAbi,
                functionName: "anchor",
                args: [issued.credHash, (0, did_1.schemaIdFromKey)(schemaKey), subject, token, fee],
                value: isNative ? fee : 0n,
                chain: chainFor(this.network),
                account: this.walletClient.account,
            });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { ...issued, anchorTx: hash };
    }
    async verifyCredential(jwt) {
        let details = await (0, vc_1.verifyEcoTestJwt)(jwt);
        if (!details.valid && details.issuerDid) {
            try {
                const doc = await this.resolveDid(details.issuerDid);
                const allowed = [];
                for (const vmId of doc.assertionMethod) {
                    const vm = doc.verificationMethod.find((v) => v.id === vmId);
                    const m = vm?.blockchainAccountId
                        ? /eip155:\d+:(0x[a-fA-F0-9]{40})/.exec(vm.blockchainAccountId)
                        : null;
                    if (m?.[1])
                        allowed.push((0, viem_1.getAddress)(m[1]));
                }
                if (allowed.length) {
                    details = await (0, vc_1.verifyEcoTestJwt)(jwt, undefined, allowed);
                }
            }
            catch {
                /* keep first failure */
            }
        }
        if (!details.valid) {
            return {
                jwtValid: false,
                onChainStatus: 0,
                onChainValid: false,
                authorized: false,
                details,
                status: {
                    st: 0,
                    attester: "0x0000000000000000000000000000000000000000",
                    schemaId: ("0x" + "00".repeat(32)),
                    subject: "0x0000000000000000000000000000000000000000",
                    anchoredAt: 0n,
                    validUntil: 0n,
                    claimsCommitment: ("0x" + "00".repeat(32)),
                    revokeReason: "",
                },
            };
        }
        const statusTuple = await this.publicClient.readContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "statusV2",
            args: [details.credHash],
        });
        const status = {
            st: Number(statusTuple[0]),
            attester: statusTuple[1],
            schemaId: statusTuple[2],
            subject: statusTuple[3],
            anchoredAt: statusTuple[4],
            validUntil: statusTuple[5],
            claimsCommitment: statusTuple[6],
            revokeReason: statusTuple[7],
        };
        let onChainValid = false;
        try {
            onChainValid = Boolean(await this.publicClient.readContract({
                address: this.addresses.CredentialStatusRegistry,
                abi: abi_1.credentialStatusAbi,
                functionName: "isValid",
                args: [details.credHash],
            }));
        }
        catch {
            onChainValid = status.st === 1;
        }
        const schemaKey = (details.vc.credentialSchema?.id) ??
            "peranto:EcoTestResult:v1";
        const { address: issuer } = (0, did_1.parseDid)(details.issuerDid);
        const authorized = await this.isAuthorized(issuer, schemaKey);
        return {
            jwtValid: true,
            onChainStatus: status.st,
            onChainValid,
            authorized,
            details,
            status,
        };
    }
    async isCredentialValid(credHash) {
        return Boolean(await this.publicClient.readContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "isValid",
            args: [credHash],
        }));
    }
    async getCredentialStatusV2(credHash) {
        const t = await this.publicClient.readContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "statusV2",
            args: [credHash],
        });
        return {
            st: Number(t[0]),
            attester: t[1],
            schemaId: t[2],
            subject: t[3],
            anchoredAt: t[4],
            validUntil: t[5],
            claimsCommitment: t[6],
            revokeReason: t[7],
        };
    }
    /**
     * Verify DIF Well-Known DID Configuration for a page origin
     * (docs/well-known-did-configuration.md). Resolves issuer DID for assertion keys.
     */
    async verifyDomainLinkage(pageOrigin, opts = {}) {
        return (0, domain_linkage_1.verifyDomainLinkage)(pageOrigin, {
            ...opts,
            resolveDid: (did) => this.resolveDid(did),
        });
    }
    /**
     * Issue DomainLinkageCredential + did-configuration.json for an origin.
     * Operator hosts the JSON at `/.well-known/did-configuration.json`.
     */
    async createDidConfigurationForOrigin(params) {
        this.requireWallet();
        const controller = this.accountAddress;
        let signingKey = this.privateKey;
        let kid;
        let issuerDidAddress;
        if (this.assertionPrivateKey) {
            signingKey = this.assertionPrivateKey;
            issuerDidAddress = controller;
            kid = `${(0, did_1.formatDid)(this.network, controller)}#key-assertion`;
        }
        else if (this.mnemonic) {
            try {
                const doc = await this.resolveDid((0, did_1.formatDid)(this.network, controller));
                const hasAssertVm = doc.assertionMethod.some((id) => id.includes("#key-assertion"));
                if (hasAssertVm) {
                    const keys = await (0, wallet_1.derivePurposeKeys)(this.mnemonic, this.network);
                    signingKey = keys.assertion.privateKey;
                    issuerDidAddress = controller;
                    kid = `${(0, did_1.formatDid)(this.network, controller)}#key-assertion`;
                }
            }
            catch {
                /* controller key */
            }
        }
        return (0, domain_linkage_1.createDidConfigurationForOrigin)({
            issuerPrivateKey: signingKey,
            network: this.network,
            origin: params.origin,
            issuerDidAddress,
            kid,
            expirationDate: params.expirationDate,
        });
    }
    async revoke(credHash, reason) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "revoke",
            args: [credHash, reason],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async registerName(label, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        if (!this.addresses.NameRegistry) {
            throw new Error("NameRegistry not in deployment");
        }
        const fee = await this.publicClient.readContract({
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            functionName: "registrationFee",
            args: [token],
        });
        const isNative = token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase();
        if (!isNative && fee > 0n) {
            await this.ensureAllowance(token, this.addresses.NameRegistry, fee);
        }
        const hash = await this.writeContract({
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            functionName: "register",
            args: [label, token, fee],
            value: isNative ? fee : 0n,
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return {
            label,
            owner: this.accountAddress,
            did: (0, did_1.formatDid)(this.network, this.accountAddress),
            txHash: hash,
            token,
        };
    }
    async resolveName(label) {
        if (!this.addresses.NameRegistry) {
            throw new Error("NameRegistry not in deployment");
        }
        const clean = label.trim().replace(/^@+/, "").toLowerCase();
        if (!clean)
            throw new Error("Nombre vacío");
        const address = await this.publicClient.readContract({
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            functionName: "resolve",
            args: [clean],
        });
        const zero = "0x0000000000000000000000000000000000000000";
        return {
            label: clean,
            address,
            did: address.toLowerCase() === zero ? null : (0, did_1.formatDid)(this.network, address),
        };
    }
    /**
     * Resolve a human handle (`@alice` / `alice`), a DID, or a raw address
     * into `{ address, did, label? }`.
     */
    async resolveIdentityRef(ref) {
        const raw = ref.trim();
        if (!raw)
            throw new Error("Referencia vacía");
        if (raw.startsWith("did:peranto:")) {
            const { address } = (0, did_1.parseDid)(raw);
            return { input: raw, kind: "did", address, did: (0, did_1.formatDid)(this.network, address) };
        }
        if ((0, viem_1.isAddress)(raw)) {
            const address = (0, viem_1.getAddress)(raw);
            return {
                input: raw,
                kind: "address",
                address,
                did: (0, did_1.formatDid)(this.network, address),
            };
        }
        const named = await this.resolveName(raw);
        if (!named.did) {
            throw new Error(`@${named.label} no está registrado en este NameRegistry (tras un redespliegue hay que volver a registrar handles)`);
        }
        return {
            input: raw,
            kind: "name",
            label: named.label,
            address: named.address,
            did: named.did,
        };
    }
    async createNode(name, opts) {
        this.requireWallet();
        const factory = this.requireFactory();
        const seed = opts?.seedWei ?? 0n;
        const floor = opts?.reserveFloor;
        const decodeNode = (logs) => {
            for (const log of logs) {
                try {
                    const parsed = (0, viem_1.decodeEventLog)({
                        abi: abi_1.disCOFactoryAbi,
                        data: log.data,
                        topics: log.topics,
                    });
                    if (parsed.eventName === "NodeCreated") {
                        return parsed.args.node;
                    }
                }
                catch {
                    /* skip */
                }
            }
            return undefined;
        };
        let hash;
        let usedAtomicSeed = false;
        const tryAtomic = async () => {
            if (floor !== undefined) {
                return this.writeContract({
                    address: factory,
                    abi: abi_1.disCOFactoryAbi,
                    functionName: "createNodeWithConfig",
                    args: [name, floor],
                    value: seed,
                    chain: chainFor(this.network),
                    account: this.walletClient.account,
                });
            }
            return this.writeContract({
                address: factory,
                abi: abi_1.disCOFactoryAbi,
                functionName: "createNode",
                args: [name],
                value: seed,
                chain: chainFor(this.network),
                account: this.walletClient.account,
            });
        };
        try {
            hash = await tryAtomic();
            usedAtomicSeed = seed > 0n;
        }
        catch (err) {
            // Factory antiguo (Paseo): createNode no payable / sin WithConfig → create + fund.
            if (seed === 0n && floor === undefined)
                throw err;
            hash = await this.writeContract({
                address: factory,
                abi: abi_1.disCOFactoryAbi,
                functionName: "createNode",
                args: [name],
                chain: chainFor(this.network),
                account: this.walletClient.account,
            });
            usedAtomicSeed = false;
        }
        const receipt = await this.publicClient.waitForTransactionReceipt({ hash });
        const node = decodeNode(receipt.logs);
        if (!node)
            throw new Error("NodeCreated event not found");
        let fundTx;
        if (seed > 0n && !usedAtomicSeed) {
            fundTx = await this.sendTransaction({
                to: node,
                value: seed,
                chain: chainFor(this.network),
                account: this.walletClient.account,
            });
            await this.publicClient.waitForTransactionReceipt({ hash: fundTx });
        }
        if (floor !== undefined && !usedAtomicSeed) {
            // Creator is governance of the node — set floor post-create on legacy factory.
            const floorTx = await this.writeContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "setReserveFloor",
                args: [floor],
                chain: chainFor(this.network),
                account: this.walletClient.account,
            });
            await this.publicClient.waitForTransactionReceipt({ hash: floorTx });
        }
        return {
            node,
            name,
            txHash: hash,
            seedWei: seed,
            reserveFloor: floor,
            fundTx,
        };
    }
    async tip(node, to, valueWei, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const from = this.walletClient.account.address;
        if (from.toLowerCase() === to.toLowerCase()) {
            throw new Error("No puedes tiparte a ti mismo (Care/Love requieren otro peer)");
        }
        const isNative = token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase();
        if (!isNative) {
            await this.ensureAllowance(token, node, valueWei);
        }
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "tip",
            args: [to, token, valueWei],
            value: isNative ? valueWei : 0n,
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async contribute(node, valueWei, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const isNative = token.toLowerCase() === abi_1.NATIVE_TOKEN.toLowerCase();
        if (!isNative) {
            await this.ensureAllowance(token, node, valueWei);
        }
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "contribute",
            args: [token, valueWei],
            value: isNative ? valueWei : 0n,
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async harvest(node, periodId, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "harvest",
            args: [periodId, token],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async distribute(periodId, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const treasury = this.requireTreasury();
        const hash = await this.writeContract({
            address: treasury,
            abi: abi_1.protocolTreasuryAbi,
            functionName: "distribute",
            args: [periodId, token],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async addMember(node, account) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "addMember",
            args: [account],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async removeMember(node, account) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "removeMember",
            args: [account],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async withdrawNode(node, to, amountWei, token = abi_1.NATIVE_TOKEN) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "withdraw",
            args: [to, token, amountWei],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    /**
     * Dissolve a DisCO node: clears members, sends residual balance, unregisters
     * from ProtocolTreasury. Does **not** revoke credential anchors — pass
     * `revokeCredHashes` to revoke those in the same helper call.
     */
    async dissolveNode(node, residualTo, opts) {
        this.requireWallet();
        const to = residualTo ?? this.accountAddress;
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "dissolve",
            args: [to],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        const revoked = [];
        if (opts?.revokeCredHashes?.length) {
            const reason = opts.revokeReason ?? "node-dissolved";
            for (const credHash of opts.revokeCredHashes) {
                revoked.push(await this.revoke(credHash, reason));
            }
        }
        return { txHash: hash, residualTo: to, revoked };
    }
    async recordNodeAnchor(node, credHash) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "recordAnchor",
            args: [credHash],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return hash;
    }
    async scores(node, account) {
        const [love, care, livelihood, currentPeriod] = await Promise.all([
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "lovePoints",
                args: [account],
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "carePoints",
                args: [account],
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "livelihoodPoints",
                args: [account],
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "currentPeriod",
            }),
        ]);
        return { love, care, livelihood, currentPeriod };
    }
    /** Sum Love / Care / Livelihood across nodes where account is a member. */
    async aggregateMemberScores(account) {
        const membership = await this.listMembershipNodes(account);
        let love = 0n;
        let care = 0n;
        let livelihood = 0n;
        const nodes = [];
        for (const n of membership) {
            const s = await this.scores(n.address, account);
            love += s.love;
            care += s.care;
            livelihood += s.livelihood;
            nodes.push({
                address: n.address,
                name: n.name,
                love: s.love,
                care: s.care,
                livelihood: s.livelihood,
            });
        }
        return { love, care, livelihood, nodes };
    }
    async listNodes() {
        const treasury = this.requireTreasury();
        const all = [
            ...(await this.publicClient.readContract({
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                functionName: "getNodes",
            })),
        ];
        const flags = await Promise.all(all.map((node) => this.publicClient.readContract({
            address: treasury,
            abi: abi_1.protocolTreasuryAbi,
            functionName: "isNode",
            args: [node],
        })));
        return all.filter((_, i) => flags[i]);
    }
    async listNodesWithMeta() {
        const nodes = await this.listNodes();
        return Promise.all(nodes.map(async (address) => {
            const [name, memberCount] = await Promise.all([
                this.publicClient.readContract({
                    address,
                    abi: abi_1.disCONodeAbi,
                    functionName: "name",
                }),
                this.publicClient.readContract({
                    address,
                    abi: abi_1.disCONodeAbi,
                    functionName: "memberCount",
                }),
            ]);
            return { address, name, memberCount };
        }));
    }
    /** DisCO nodes where `account` is currently a member (for tips / Love). */
    async listMembershipNodes(account) {
        const all = await this.listNodesWithMeta();
        const flags = await Promise.all(all.map((n) => this.isMember(n.address, account)));
        return all.filter((_, i) => flags[i]);
    }
    async getMembers(node) {
        return [
            ...(await this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "members",
            })),
        ];
    }
    async getGovernance(node) {
        return this.publicClient.readContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "governance",
        });
    }
    async isMember(node, account) {
        return this.publicClient.readContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "isMember",
            args: [account],
        });
    }
    /**
     * MVP: scan CredentialAnchored logs. Filter by subject and/or attester.
     * Prefer local vault for JWT possession; this lists on-chain anchors only.
     * JWT is NOT required to revoke — only credHash + attester/governance key.
     */
    async queryCredentialAnchors(opts) {
        const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            eventName: "CredentialAnchored",
            ...(opts?.attester
                ? { args: { attester: opts.attester } }
                : {}),
        });
        const wantSubject = opts?.subject?.toLowerCase();
        const wantAttester = opts?.attester?.toLowerCase();
        const out = [];
        for (const log of logs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const args = log.args;
            const subject = args.subject;
            const attester = args.attester;
            if (wantSubject && subject?.toLowerCase() !== wantSubject)
                continue;
            if (wantAttester && attester?.toLowerCase() !== wantAttester)
                continue;
            out.push({
                credHash: args.credHash,
                schemaId: args.schemaId,
                attester,
                subject,
                blockNumber: log.blockNumber ?? 0n,
                transactionHash: log.transactionHash,
            });
        }
        // Enrich with live status (Active / Revoked) — no JWT needed
        await Promise.all(out.map(async (row) => {
            try {
                const st = await this.getCredentialStatus(row.credHash);
                row.status = st.st;
                row.revokeReason = st.revokeReason;
            }
            catch {
                /* ignore */
            }
        }));
        return out;
    }
    /**
     * Aggregate on-chain activity for an address (names, VCs, DisCO events).
     * Uses chunked lookback — same limits as other log reads on Paseo.
     * Pass `fromBlock` for incremental sync after the first full lookback.
     */
    async queryUserActivity(account, opts) {
        const me = account.toLowerCase();
        const range = {
            fromBlock: opts?.fromBlock,
            lookback: opts?.lookback,
            toBlock: opts?.toBlock,
        };
        const rows = [];
        const push = (type, log, extra = {}) => {
            const txHash = (log.transactionHash ?? "0x");
            const blockNumber = log.blockNumber ?? 0n;
            const logIndex = log.logIndex ?? 0;
            rows.push({
                id: `${txHash}-${logIndex}-${type}`,
                type,
                label: activity_1.ACTIVITY_TX_LABELS[type],
                txHash,
                blockNumber,
                logIndex,
                ...extra,
            });
        };
        const tasks = [];
        if (this.addresses.NameRegistry) {
            const nameReg = this.addresses.NameRegistry;
            tasks.push((async () => {
                const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                    address: nameReg,
                    abi: abi_1.nameRegistryAbi,
                    eventName: "NameRegistered",
                    args: { owner: account },
                    ...range,
                });
                for (const log of logs) {
                    const args = log.args;
                    push("name.register", log, {
                        detail: args?.label ? `@${args.label}` : undefined,
                        role: "owner",
                    });
                }
            })());
            tasks.push((async () => {
                const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                    address: nameReg,
                    abi: abi_1.nameRegistryAbi,
                    eventName: "NameReleased",
                    args: { previousOwner: account },
                    ...range,
                });
                for (const log of logs) {
                    push("name.release", log, { role: "owner" });
                }
            })());
        }
        tasks.push((async () => {
            const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: this.addresses.DIDRegistry,
                abi: abi_1.didRegistryAbi,
                eventName: "DIDAttributeChanged",
                args: { identity: account },
                ...range,
            });
            for (const log of logs) {
                const args = log.args;
                if (!args?.name)
                    continue;
                const nameStr = (0, did_1.attributeNameFromBytes32)(args.name);
                if (!(0, did_1.isServiceAttributeName)(nameStr))
                    continue;
                const key = (0, did_1.serviceAttrKeyFromAttributeName)(nameStr);
                const cleared = !args.value || args.value === "0x";
                push(cleared ? "did.service.clear" : "did.service", log, {
                    detail: key,
                    role: "owner",
                });
            }
        })());
        tasks.push((async () => {
            const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: this.addresses.CredentialStatusRegistry,
                abi: abi_1.credentialStatusAbi,
                eventName: "CredentialAnchored",
                ...range,
            });
            for (const log of logs) {
                const args = log.args;
                const subject = args?.subject?.toLowerCase();
                const attester = args?.attester?.toLowerCase();
                if (subject !== me && attester !== me)
                    continue;
                push("vc.anchor", log, {
                    detail: args?.credHash ? `${args.credHash.slice(0, 12)}…` : undefined,
                    counterpart: subject === me ? args?.attester : args?.subject,
                    role: subject === me ? "subject" : "attester",
                });
            }
        })());
        tasks.push((async () => {
            const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: this.addresses.CredentialStatusRegistry,
                abi: abi_1.credentialStatusAbi,
                eventName: "CredentialRevoked",
                args: { attester: account },
                ...range,
            });
            for (const log of logs) {
                const args = log.args;
                push("vc.revoke", log, {
                    detail: args?.reason || (args?.credHash ? `${args.credHash.slice(0, 12)}…` : undefined),
                    role: "attester",
                });
            }
        })());
        if (this.addresses.DisCOFactory) {
            const factory = this.addresses.DisCOFactory;
            tasks.push((async () => {
                const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
                    address: factory,
                    abi: abi_1.disCOFactoryAbi,
                    eventName: "NodeCreated",
                    args: { creator: account },
                    ...range,
                });
                for (const log of logs) {
                    const args = log.args;
                    push("disco.create", log, {
                        detail: args?.name,
                        node: args?.node,
                        role: "creator",
                    });
                }
            })());
        }
        const nodes = await this.listNodes().catch(() => []);
        for (const node of nodes) {
            const nodeName = await this.publicClient
                .readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "name",
            })
                .catch(() => "nodo");
            tasks.push((async () => {
                const [fromTips, toTips, members, contribs, dissolved] = await Promise.all([
                    (0, logs_1.getContractEventsChunked)(this.publicClient, {
                        address: node,
                        abi: abi_1.disCONodeAbi,
                        eventName: "Tipped",
                        args: { from: account },
                        ...range,
                    }),
                    (0, logs_1.getContractEventsChunked)(this.publicClient, {
                        address: node,
                        abi: abi_1.disCONodeAbi,
                        eventName: "Tipped",
                        args: { to: account },
                        ...range,
                    }),
                    (0, logs_1.getContractEventsChunked)(this.publicClient, {
                        address: node,
                        abi: abi_1.disCONodeAbi,
                        eventName: "MemberUpdated",
                        args: { account },
                        ...range,
                    }),
                    (0, logs_1.getContractEventsChunked)(this.publicClient, {
                        address: node,
                        abi: abi_1.disCONodeAbi,
                        eventName: "ActivityFee",
                        args: { from: account },
                        ...range,
                    }),
                    (0, logs_1.getContractEventsChunked)(this.publicClient, {
                        address: node,
                        abi: abi_1.disCONodeAbi,
                        eventName: "Dissolved",
                        ...range,
                    }),
                ]);
                for (const log of fromTips) {
                    const args = log.args;
                    push("disco.tip", log, {
                        detail: nodeName,
                        node,
                        counterpart: args?.to,
                        valueWei: args?.amount,
                        role: "from",
                    });
                }
                for (const log of toTips) {
                    const args = log.args;
                    // avoid duplicates when tipping self
                    if (args?.from?.toLowerCase() === me)
                        continue;
                    push("disco.tip", log, {
                        detail: nodeName,
                        node,
                        counterpart: args?.from,
                        valueWei: args?.amount,
                        role: "to",
                    });
                }
                for (const log of members) {
                    const args = log.args;
                    push(args?.joined ? "disco.member.join" : "disco.member.leave", log, { detail: nodeName, node });
                }
                for (const log of contribs) {
                    const args = log.args;
                    const valueWei = (args?.toNode ?? 0n) + (args?.toProtocol ?? 0n);
                    push("disco.contribute", log, {
                        detail: nodeName,
                        node,
                        valueWei,
                        role: "from",
                    });
                }
                for (const log of dissolved) {
                    const args = log.args;
                    if (args?.residualTo?.toLowerCase() !== me)
                        continue;
                    push("disco.dissolve", log, {
                        detail: nodeName,
                        node,
                        valueWei: args?.amount,
                        role: "governance",
                    });
                }
            })());
        }
        await Promise.all(tasks);
        // Plain PAS transfers (empty calldata) — recent window only
        try {
            const nativeLookback = opts?.lookback && opts.lookback < 2500n
                ? opts.lookback
                : 2500n;
            const transfers = await (0, logs_1.scanNativeTransfers)(this.publicClient, account, {
                fromBlock: opts?.fromBlock,
                toBlock: opts?.toBlock,
                lookback: nativeLookback,
            });
            for (const t of transfers) {
                const type = t.direction === "send" ? "wallet.send" : "wallet.receive";
                rows.push({
                    id: `${t.txHash}-${t.transactionIndex}-${type}`,
                    type,
                    label: activity_1.ACTIVITY_TX_LABELS[type],
                    txHash: t.txHash,
                    blockNumber: t.blockNumber,
                    logIndex: t.transactionIndex,
                    counterpart: t.counterpart,
                    valueWei: t.valueWei,
                    detail: t.direction === "send"
                        ? `Egreso → ${t.counterpart.slice(0, 10)}…`
                        : `Ingreso ← ${t.counterpart.slice(0, 10)}…`,
                    role: t.direction === "send" ? "from" : "to",
                });
            }
        }
        catch {
            /* native scan optional — RPC may throttle */
        }
        rows.sort((a, b) => {
            if (a.blockNumber === b.blockNumber)
                return b.logIndex - a.logIndex;
            return a.blockNumber > b.blockNumber ? -1 : 1;
        });
        return rows;
    }
    async getCredentialStatus(credHash) {
        const statusTuple = await this.publicClient.readContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "status",
            args: [credHash],
        });
        return {
            st: Number(statusTuple[0]),
            attester: statusTuple[1],
            schemaId: statusTuple[2],
            subject: statusTuple[3],
            anchoredAt: statusTuple[4],
            revokeReason: statusTuple[5],
        };
    }
    async getAnchorFee(token = abi_1.NATIVE_TOKEN) {
        return this.publicClient.readContract({
            address: this.addresses.CredentialStatusRegistry,
            abi: abi_1.credentialStatusAbi,
            functionName: "anchorFee",
            args: [token],
        });
    }
    async schemaExists(schemaKey) {
        return this.publicClient.readContract({
            address: this.addresses.SchemaRegistry,
            abi: abi_1.schemaRegistryAbi,
            functionName: "schemaExists",
            args: [(0, did_1.schemaIdFromKey)(schemaKey)],
        });
    }
    async getSchema(schemaKey) {
        const schemaId = (0, did_1.schemaIdFromKey)(schemaKey);
        const row = await this.publicClient.readContract({
            address: this.addresses.SchemaRegistry,
            abi: abi_1.schemaRegistryAbi,
            functionName: "getSchema",
            args: [schemaId],
        });
        return {
            schemaId,
            schemaHash: row[0],
            uri: row[1],
            publisher: row[2],
            registeredAt: row[3],
            exists: row[4],
        };
    }
    async isSchemaPublisher(publisher) {
        return this.publicClient.readContract({
            address: this.addresses.SchemaRegistry,
            abi: abi_1.schemaRegistryAbi,
            functionName: "publishers",
            args: [publisher],
        });
    }
    /** Governance: allow/deny an address to register schemas. */
    async setSchemaPublisher(publisher, allowed) {
        this.requireWallet();
        const hash = await this.writeContract({
            address: this.addresses.SchemaRegistry,
            abi: abi_1.schemaRegistryAbi,
            functionName: "setPublisher",
            args: [publisher, allowed],
            chain: chainFor(this.network),
            account: this.walletClient.account,
        });
        await this.publicClient.waitForTransactionReceipt({ hash });
        return { txHash: hash, publisher, allowed };
    }
    /**
     * Primary human name for an address (NameRegistry).
     * Prefer `hintLabels` (ej. cache local) — Paseo RPC no permite getLogs desde genesis.
     */
    async getPrimaryName(owner, hintLabels = []) {
        if (!this.addresses.NameRegistry)
            return null;
        const zero = "0x0000000000000000000000000000000000000000000000000000000000000000";
        const primaryHash = await this.publicClient.readContract({
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            functionName: "primaryLabelOf",
            args: [owner],
        });
        if (primaryHash === zero)
            return null;
        for (const label of hintLabels) {
            const t = label.trim().toLowerCase();
            if (!t)
                continue;
            if ((0, logs_1.labelHashOf)(t).toLowerCase() === primaryHash.toLowerCase()) {
                const resolved = await this.resolveName(t);
                if (resolved.address.toLowerCase() === owner.toLowerCase())
                    return t;
            }
        }
        // Logs en ventana reciente (sin fromBlock 0)
        const logs = await (0, logs_1.getContractEventsChunked)(this.publicClient, {
            address: this.addresses.NameRegistry,
            abi: abi_1.nameRegistryAbi,
            eventName: "NameRegistered",
        });
        for (const log of logs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const args = log.args;
            if (!args?.owner || args.owner.toLowerCase() !== owner.toLowerCase()) {
                continue;
            }
            if (args.labelHash &&
                args.labelHash.toLowerCase() === primaryHash.toLowerCase() &&
                args.label) {
                return args.label;
            }
        }
        return null;
    }
    /** Who owns a label, if anyone. */
    async lookupName(label) {
        const resolved = await this.resolveName(label);
        const zero = "0x0000000000000000000000000000000000000000";
        const owner = resolved.address.toLowerCase() === zero.toLowerCase()
            ? null
            : resolved.address;
        const me = this.accountAddress?.toLowerCase();
        return {
            label,
            owner,
            available: owner === null,
            isMine: Boolean(owner && me && owner.toLowerCase() === me),
        };
    }
    /**
     * If you already own `label` on-chain, treat it as your display name
     * (no new register tx).
     */
    async claimOwnedName(label) {
        const info = await this.lookupName(label);
        const me = this.accountAddress;
        if (!me)
            throw new Error("Wallet required");
        if (!info.owner || info.owner.toLowerCase() !== me.toLowerCase()) {
            throw new Error(info.owner
                ? `Nombre tomado por ${info.owner}`
                : "Nombre libre — usa registerName");
        }
        return { label: info.label, alreadyOwned: true };
    }
    async getProtocolTreasuryStatus() {
        const treasury = this.requireTreasury();
        const factory = this.addresses.DisCOFactory;
        const [balance, nodeCount, equalBps, weightBps, periodBlocks, blockNumber, depositLogs, distributeLogs,] = await Promise.all([
            this.publicClient.getBalance({ address: treasury }),
            this.publicClient.readContract({
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                functionName: "nodeCount",
            }),
            this.publicClient.readContract({
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                functionName: "equalBps",
            }),
            this.publicClient.readContract({
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                functionName: "weightBps",
            }),
            factory
                ? this.publicClient.readContract({
                    address: factory,
                    abi: abi_1.disCOFactoryAbi,
                    functionName: "periodBlocks",
                })
                : Promise.resolve(0n),
            this.publicClient.getBlockNumber(),
            (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                eventName: "Deposited",
            }),
            (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: treasury,
                abi: abi_1.protocolTreasuryAbi,
                eventName: "Distributed",
            }),
        ]);
        const currentPeriod = periodBlocks > 0n ? blockNumber / periodBlocks : 0n;
        const distributedNow = await this.publicClient.readContract({
            address: treasury,
            abi: abi_1.protocolTreasuryAbi,
            functionName: "distributed",
            args: [currentPeriod, abi_1.NATIVE_TOKEN],
        });
        let incomeWei = 0n;
        for (const log of depositLogs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            incomeWei += log.args?.amount ?? 0n;
        }
        let egressWei = 0n;
        for (const log of distributeLogs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            egressWei += log.args?.total ?? 0n;
        }
        return {
            address: treasury,
            balance,
            nodeCount,
            equalBps,
            weightBps,
            periodBlocks,
            currentPeriod,
            distributedThisPeriod: distributedNow,
            incomeWei,
            egressWei,
            depositCount: depositLogs.length,
            distributeCount: distributeLogs.length,
            blockNumber,
        };
    }
    async getNodeEconomy(node) {
        const [name, balance, currentPeriod, periodBlocks, createdPeriod, reserveFloor, memberCount, tipLogs, feeLogs, harvestLogs,] = await Promise.all([
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "name",
            }),
            this.publicClient.getBalance({ address: node }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "currentPeriod",
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "periodBlocks",
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "createdPeriod",
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "reserveFloor",
                args: [abi_1.NATIVE_TOKEN],
            }),
            this.publicClient.readContract({
                address: node,
                abi: abi_1.disCONodeAbi,
                functionName: "memberCount",
            }),
            (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: node,
                abi: abi_1.disCONodeAbi,
                eventName: "Tipped",
            }),
            (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: node,
                abi: abi_1.disCONodeAbi,
                eventName: "ActivityFee",
            }),
            (0, logs_1.getContractEventsChunked)(this.publicClient, {
                address: node,
                abi: abi_1.disCONodeAbi,
                eventName: "Harvested",
            }),
        ]);
        const statsTuple = await this.publicClient.readContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "periodStats",
            args: [currentPeriod],
        });
        const sustainBps = await this.publicClient.readContract({
            address: node,
            abi: abi_1.disCONodeAbi,
            functionName: "sustainBpsFor",
            args: [currentPeriod],
        });
        let tipsInWei = 0n;
        for (const log of tipLogs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const args = log.args;
            if (args.to?.toLowerCase() === node.toLowerCase()) {
                tipsInWei += args.amount ?? 0n;
            }
        }
        let contributeToNode = 0n;
        let contributeToProtocol = 0n;
        for (const log of feeLogs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const args = log.args;
            contributeToNode += args.toNode ?? 0n;
            contributeToProtocol += args.toProtocol ?? 0n;
        }
        let harvestOut = 0n;
        for (const log of harvestLogs) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            harvestOut += log.args?.amount ?? 0n;
        }
        return {
            address: node,
            name,
            balance,
            currentPeriod,
            periodBlocks,
            createdPeriod,
            reserveFloor,
            memberCount,
            sustainBps,
            periodLove: statsTuple[0],
            periodCare: statsTuple[1],
            periodAnchors: statsTuple[2],
            periodFederationLinks: statsTuple[3],
            periodHarvested: statsTuple[4],
            incomeWei: tipsInWei + contributeToNode,
            egressWei: harvestOut,
            tipsInWei,
            contributeToNodeWei: contributeToNode,
            contributeToProtocolWei: contributeToProtocol,
            harvestOutWei: harvestOut,
        };
    }
    async getHoldings(account) {
        const walletWei = await this.publicClient.getBalance({ address: account });
        const nodes = await this.listNodes();
        const managed = [];
        for (const address of nodes) {
            const [governance, isMem, name, balanceWei] = await Promise.all([
                this.publicClient.readContract({
                    address,
                    abi: abi_1.disCONodeAbi,
                    functionName: "governance",
                }),
                this.publicClient.readContract({
                    address,
                    abi: abi_1.disCONodeAbi,
                    functionName: "isMember",
                    args: [account],
                }),
                this.publicClient.readContract({
                    address,
                    abi: abi_1.disCONodeAbi,
                    functionName: "name",
                }),
                this.publicClient.getBalance({ address }),
            ]);
            const isGov = governance.toLowerCase() === account.toLowerCase();
            if (!isGov && !isMem)
                continue;
            managed.push({
                address,
                name,
                balanceWei,
                role: isGov ? "governance" : "member",
            });
        }
        // Tesoro de nodos que gobiernas (control real del spend)
        const managedWei = managed
            .filter((n) => n.role === "governance")
            .reduce((acc, n) => acc + n.balanceWei, 0n);
        return {
            symbol: "PAS",
            walletWei,
            managedWei,
            totalWei: walletWei + managedWei,
            nodes: managed,
        };
    }
    requireFactory() {
        if (!this.addresses.DisCOFactory) {
            throw new Error("DisCOFactory not in deployment");
        }
        return this.addresses.DisCOFactory;
    }
    requireTreasury() {
        if (!this.addresses.ProtocolTreasury) {
            throw new Error("ProtocolTreasury not in deployment");
        }
        return this.addresses.ProtocolTreasury;
    }
    requireWallet() {
        if (!this.walletClient || !this.privateKey) {
            throw new Error("Wallet private key required for this operation");
        }
    }
}
exports.PerantoClient = PerantoClient;
