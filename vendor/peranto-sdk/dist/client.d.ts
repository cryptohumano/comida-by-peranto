import { type Address, type Hex, getContract, parseEther } from "viem";
export { NATIVE_TOKEN } from "./abi";
import { formatDid, parseDid, schemaIdFromKey, type DidDelegate, type DidDocument, type DidPurposeVm, type DidService, type DidVmRelationship, type PerantoNetwork } from "./did";
import { verifyEcoTestJwt, type EcoTestClaims, type IssuedCredential } from "./vc";
import { type DomainLinkageVerifyResult, type VerifyDomainLinkageOptions } from "./domain-linkage";
import { type PurposeKeys } from "./wallet";
import { type ActivityTx } from "./activity";
export type ContractAddresses = {
    DIDRegistry: Address;
    SchemaRegistry: Address;
    AttesterRegistry: Address;
    CredentialStatusRegistry: Address;
    NameRegistry?: Address;
    ProtocolTreasury?: Address;
    DisCOFactory?: Address;
    PerantoNode?: Address | null;
    EcosystemLabNode?: Address | null;
    ComplianceZkVerifier?: Address;
};
/** Options for log-based DID service reconstruction. */
export type CollectDidServicesOpts = {
    lookback?: bigint;
    chunkSize?: bigint;
    fromBlock?: bigint;
    toBlock?: bigint;
    concurrency?: number;
    /**
     * Prior active services (incremental sync). Merged with new logs in the
     * `[fromBlock, toBlock]` window — use with `fromBlock = lastSynced + 1`.
     */
    seedServices?: DidService[];
    /**
     * Never fall back to `eth_getLogs`. Use for public pages (linktr33):
     * v0.2 storage only — empty Document if the identity has no on-chain attrs.
     */
    storageOnly?: boolean;
};
export type CollectDidServicesResult = {
    services: DidService[];
    purposeVms: DidPurposeVm[];
    alsoKnownAs?: string[];
    syncedToBlock: bigint;
};
export declare class PerantoClient {
    readonly network: PerantoNetwork;
    readonly addresses: ContractAddresses;
    /** Typed loosely to avoid duplicate-viem TS2719 across workspaces. */
    readonly publicClient: any;
    private readonly walletClient?;
    private readonly privateKey?;
    /** BIP39 — used to derive assertion / purpose keys when issuing VCs. */
    private readonly mnemonic?;
    /** Optional override for JWT-VC ES256K (defaults to derived assertion or controller). */
    private readonly assertionPrivateKey?;
    constructor(opts: {
        network: PerantoNetwork;
        addresses: ContractAddresses;
        rpcUrl?: string | readonly string[];
        privateKey?: Hex;
        mnemonic?: string;
        assertionPrivateKey?: Hex;
    });
    /**
     * Hub TestNet eth-rpc often rejects EIP-1559 txs from newly funded accounts
     * (`Invalid Transaction`). Prefer legacy `gasPrice` on paseo.
     */
    private paseoFeeFields;
    private writeContract;
    private sendTransaction;
    get accountAddress(): Address | undefined;
    resolveDid(did: string, opts?: CollectDidServicesOpts): Promise<DidDocument>;
    /** Active delegates from on-chain enumerable list (method v0.2). */
    collectDidDelegates(identity: Address): Promise<DidDelegate[]>;
    /**
     * Prefer on-chain attribute storage (v0.2). Fall back to event lookback when
     * storage is unsupported (legacy registry), unless `storageOnly`.
     */
    collectDidServices(did: string, identity: Address, opts?: CollectDidServicesOpts): Promise<CollectDidServicesResult>;
    private collectDidServicesFromStorage;
    /** Rebuild services from `DIDAttributeChanged` events (legacy / fallback). */
    collectDidServicesFromEvents(did: string, identity: Address, opts?: CollectDidServicesOpts): Promise<CollectDidServicesResult>;
    addDelegate(opts: {
        identity?: Address;
        delegateType: string;
        delegate: Address;
        validitySeconds: bigint;
    }): Promise<any>;
    revokeDelegate(opts: {
        identity?: Address;
        delegateType: string;
        delegate: Address;
    }): Promise<any>;
    validDelegate(identity: Address, delegateType: string, delegate: Address): Promise<boolean>;
    /** Convenience: grant `svc` scope so `delegate` can update did/svc/* attributes. */
    addServiceDelegate(delegate: Address, validitySeconds?: bigint): Promise<any>;
    /**
     * Set a DID attribute. Defaults to the session account as `identity`.
     * A valid `svc` delegate may pass the controller identity to update `did/svc/*`.
     */
    setDidAttribute(name: string | Hex, value: Hex, validitySeconds?: bigint, identity?: Address): Promise<any>;
    /** Publish or refresh a DID Document service endpoint. */
    setDidService(opts: {
        type: string;
        /** Optional slot so several endpoints share the same type (e.g. `github`, `web`). */
        key?: string;
        serviceEndpoint: string | string[] | Record<string, unknown>;
        id?: string;
        /** Display label on public page (defaults to key/slot). */
        name?: string;
        validitySeconds?: bigint;
        /**
         * Target identity (default: session account).
         * Required when a `svc` delegate updates another DID's services.
         */
        identity?: Address;
    }): Promise<any>;
    /** Expire a service attribute (validTo = now). Pass `key` if you used a slot. */
    clearDidService(type: string, key?: string): Promise<any>;
    /** Clear by the stored `attrKey` (`LinkedDomains` or `LinkedDomains.github`). */
    clearDidServiceByAttrKey(attrKey: string): Promise<any>;
    /**
     * Publish purpose verification methods (`did/vm/*`) from derived keys.
     * Owner-only; three sequential `setAttribute` txs (auth, assertion, keyAgreement).
     */
    publishPurposeKeys(keys: PurposeKeys, validitySeconds?: bigint): Promise<{
        hashes: Hex[];
        did: string;
    }>;
    /** Derive purpose keys from mnemonic and publish on-chain. */
    publishPurposeKeysFromMnemonic(mnemonic: string, validitySeconds?: bigint): Promise<{
        hashes: Hex[];
        did: string;
    }>;
    clearPurposeVm(relationship: DidVmRelationship): Promise<any>;
    deactivateDid(identity?: Address): Promise<any>;
    releaseName(label: string): Promise<any>;
    registerSchema(schemaKey: string, schemaBody: string, uri: string): Promise<{
        schemaId: `0x${string}`;
        schemaHash: `0x${string}`;
        txHash: any;
    }>;
    /** Ensure ERC-20 allowance for `spender`; no-op for native token. */
    ensureAllowance(token: Address, spender: Address, amount: bigint): Promise<Hex | undefined>;
    listPaymentTokens(): Promise<Address[]>;
    stakeAndJoin(schemaKey: string, stakeWei?: bigint, token?: Address): Promise<{
        schemaId: `0x${string}`;
        txHash: any;
        stake: any;
        token: `0x${string}`;
    }>;
    /**
     * Link another schema without extra stake (requires min stake already met,
     * including when minStake is 0).
     */
    addSchema(schemaKey: string): Promise<{
        schemaId: `0x${string}`;
        txHash: any;
    }>;
    /** Governance: authorize attester for a schema without stake. */
    authorizeAttester(attester: Address, schemaKey: string): Promise<{
        schemaId: `0x${string}`;
        txHash: any;
        attester: `0x${string}`;
    }>;
    /** Governance: revoke attester authorization for a schema. */
    revokeAttester(attester: Address, schemaKey: string): Promise<{
        schemaId: `0x${string}`;
        txHash: any;
        attester: `0x${string}`;
    }>;
    getMinStake(token?: Address): Promise<bigint>;
    getAttesterStake(attester: Address, token?: Address): Promise<bigint>;
    getUnbondDelay(): Promise<bigint>;
    getUnbondReleaseAt(attester: Address): Promise<bigint>;
    startUnbond(): Promise<{
        txHash: any;
    }>;
    withdrawAttesterStake(token?: Address): Promise<{
        txHash: any;
        token: `0x${string}`;
    }>;
    /**
     * Ensure this wallet can anchor `schemaKey`: no-op if already authorized;
     * otherwise `addSchema` when min stake is met, else `stakeAndJoin`.
     */
    ensureAttesterForSchema(schemaKey: string, stakeWei?: bigint, token?: Address): Promise<{
        schemaKey: string;
        schemaId: Hex;
        skipped: boolean;
        via: "existing" | "addSchema" | "stakeAndJoin";
        txHash?: Hex;
        stake?: bigint;
    }>;
    isAuthorized(attester: Address, schemaKey: string): Promise<boolean>;
    issueAndAnchor(subject: Address, claims: EcoTestClaims, schemaKey?: string): Promise<IssuedCredential & {
        anchorTx: Hex;
    }>;
    /** Emit + anchor any schema (Member, CommonsWork, Care, compliance, custom). */
    issueAndAnchorClaims(subject: Address, claims: Record<string, unknown>, schemaKey: string, credentialType?: string, opts?: {
        paymentToken?: Address;
        /** Unix seconds; with claimsCommitment uses anchorV2 */
        validUntil?: number | bigint;
        claimsCommitment?: Hex;
    }): Promise<IssuedCredential & {
        anchorTx: Hex;
    }>;
    verifyCredential(jwt: string): Promise<{
        jwtValid: boolean;
        onChainStatus: number;
        onChainValid: boolean;
        authorized: boolean;
        details: Awaited<ReturnType<typeof verifyEcoTestJwt>>;
        status: {
            st: number;
            attester: Address;
            schemaId: Hex;
            subject: Address;
            anchoredAt: bigint;
            validUntil: bigint;
            claimsCommitment: Hex;
            revokeReason: string;
        };
    }>;
    isCredentialValid(credHash: Hex): Promise<boolean>;
    getCredentialStatusV2(credHash: Hex): Promise<{
        st: number;
        attester: any;
        schemaId: any;
        subject: any;
        anchoredAt: any;
        validUntil: any;
        claimsCommitment: any;
        revokeReason: any;
    }>;
    /**
     * Verify DIF Well-Known DID Configuration for a page origin
     * (docs/well-known-did-configuration.md). Resolves issuer DID for assertion keys.
     */
    verifyDomainLinkage(pageOrigin: string, opts?: Omit<VerifyDomainLinkageOptions, "resolveDid">): Promise<DomainLinkageVerifyResult>;
    /**
     * Issue DomainLinkageCredential + did-configuration.json for an origin.
     * Operator hosts the JSON at `/.well-known/did-configuration.json`.
     */
    createDidConfigurationForOrigin(params: {
        origin: string;
        expirationDate?: string;
    }): Promise<{
        issued: IssuedCredential & {
            origin: string;
        };
        didConfiguration: import("./domain-linkage").DidConfigurationDocument;
        wellKnownPath: string;
    }>;
    revoke(credHash: Hex, reason: string): Promise<any>;
    registerName(label: string, token?: Address): Promise<{
        label: string;
        owner: `0x${string}`;
        did: string;
        txHash: any;
        token: `0x${string}`;
    }>;
    resolveName(label: string): Promise<{
        label: string;
        address: Address;
        did: string | null;
    }>;
    /**
     * Resolve a human handle (`@alice` / `alice`), a DID, or a raw address
     * into `{ address, did, label? }`.
     */
    resolveIdentityRef(ref: string): Promise<{
        input: string;
        kind: "name" | "did" | "address";
        label?: string;
        address: Address;
        did: string;
    }>;
    createNode(name: string, opts?: {
        seedWei?: bigint;
        reserveFloor?: bigint;
    }): Promise<{
        node: `0x${string}`;
        name: string;
        txHash: `0x${string}`;
        seedWei: bigint;
        reserveFloor: bigint | undefined;
        fundTx: `0x${string}` | undefined;
    }>;
    tip(node: Address, to: Address, valueWei: bigint, token?: Address): Promise<any>;
    contribute(node: Address, valueWei: bigint, token?: Address): Promise<any>;
    harvest(node: Address, periodId: bigint, token?: Address): Promise<any>;
    distribute(periodId: bigint, token?: Address): Promise<any>;
    addMember(node: Address, account: Address): Promise<any>;
    removeMember(node: Address, account: Address): Promise<any>;
    withdrawNode(node: Address, to: Address, amountWei: bigint, token?: Address): Promise<any>;
    /**
     * Dissolve a DisCO node: clears members, sends residual balance, unregisters
     * from ProtocolTreasury. Does **not** revoke credential anchors — pass
     * `revokeCredHashes` to revoke those in the same helper call.
     */
    dissolveNode(node: Address, residualTo?: Address, opts?: {
        revokeCredHashes?: Hex[];
        revokeReason?: string;
    }): Promise<{
        txHash: any;
        residualTo: `0x${string}`;
        revoked: `0x${string}`[];
    }>;
    recordNodeAnchor(node: Address, credHash: Hex): Promise<any>;
    scores(node: Address, account: Address): Promise<{
        love: any;
        care: any;
        livelihood: any;
        currentPeriod: any;
    }>;
    /** Sum Love / Care / Livelihood across nodes where account is a member. */
    aggregateMemberScores(account: Address): Promise<{
        love: bigint;
        care: bigint;
        livelihood: bigint;
        nodes: Array<{
            address: Address;
            name: string;
            love: bigint;
            care: bigint;
            livelihood: bigint;
        }>;
    }>;
    listNodes(): Promise<Address[]>;
    listNodesWithMeta(): Promise<Array<{
        address: Address;
        name: string;
        memberCount: bigint;
    }>>;
    /** DisCO nodes where `account` is currently a member (for tips / Love). */
    listMembershipNodes(account: Address): Promise<Array<{
        address: Address;
        name: string;
        memberCount: bigint;
    }>>;
    getMembers(node: Address): Promise<Address[]>;
    getGovernance(node: Address): Promise<Address>;
    isMember(node: Address, account: Address): Promise<boolean>;
    /**
     * MVP: scan CredentialAnchored logs. Filter by subject and/or attester.
     * Prefer local vault for JWT possession; this lists on-chain anchors only.
     * JWT is NOT required to revoke — only credHash + attester/governance key.
     */
    queryCredentialAnchors(opts?: {
        subject?: Address;
        attester?: Address;
        fromBlock?: bigint;
        toBlock?: bigint | "latest";
    }): Promise<Array<{
        credHash: Hex;
        schemaId: Hex;
        attester: Address;
        subject: Address;
        blockNumber: bigint;
        transactionHash: Hex;
        status?: number;
        revokeReason?: string;
    }>>;
    /**
     * Aggregate on-chain activity for an address (names, VCs, DisCO events).
     * Uses chunked lookback — same limits as other log reads on Paseo.
     * Pass `fromBlock` for incremental sync after the first full lookback.
     */
    queryUserActivity(account: Address, opts?: {
        fromBlock?: bigint;
        lookback?: bigint;
        toBlock?: bigint;
    }): Promise<ActivityTx[]>;
    getCredentialStatus(credHash: Hex): Promise<{
        st: number;
        attester: any;
        schemaId: any;
        subject: any;
        anchoredAt: any;
        revokeReason: any;
    }>;
    getAnchorFee(token?: Address): Promise<bigint>;
    schemaExists(schemaKey: string): Promise<boolean>;
    getSchema(schemaKey: string): Promise<{
        schemaId: Hex;
        schemaHash: Hex;
        uri: string;
        publisher: Address;
        registeredAt: bigint;
        exists: boolean;
    }>;
    isSchemaPublisher(publisher: Address): Promise<boolean>;
    /** Governance: allow/deny an address to register schemas. */
    setSchemaPublisher(publisher: Address, allowed: boolean): Promise<{
        txHash: any;
        publisher: `0x${string}`;
        allowed: boolean;
    }>;
    /**
     * Primary human name for an address (NameRegistry).
     * Prefer `hintLabels` (ej. cache local) — Paseo RPC no permite getLogs desde genesis.
     */
    getPrimaryName(owner: Address, hintLabels?: string[]): Promise<string | null>;
    /** Who owns a label, if anyone. */
    lookupName(label: string): Promise<{
        label: string;
        owner: Address | null;
        available: boolean;
        isMine: boolean;
    }>;
    /**
     * If you already own `label` on-chain, treat it as your display name
     * (no new register tx).
     */
    claimOwnedName(label: string): Promise<{
        label: string;
        alreadyOwned: true;
    }>;
    getProtocolTreasuryStatus(): Promise<{
        address: `0x${string}`;
        balance: any;
        nodeCount: any;
        equalBps: any;
        weightBps: any;
        periodBlocks: any;
        currentPeriod: number | bigint;
        distributedThisPeriod: any;
        incomeWei: bigint;
        egressWei: bigint;
        depositCount: number;
        distributeCount: number;
        blockNumber: any;
    }>;
    getNodeEconomy(node: Address): Promise<{
        address: `0x${string}`;
        name: any;
        balance: any;
        currentPeriod: any;
        periodBlocks: any;
        createdPeriod: any;
        reserveFloor: any;
        memberCount: any;
        sustainBps: any;
        periodLove: bigint;
        periodCare: bigint;
        periodAnchors: bigint;
        periodFederationLinks: bigint;
        periodHarvested: boolean;
        incomeWei: bigint;
        egressWei: bigint;
        tipsInWei: bigint;
        contributeToNodeWei: bigint;
        contributeToProtocolWei: bigint;
        harvestOutWei: bigint;
    }>;
    getHoldings(account: Address): Promise<{
        symbol: string;
        walletWei: bigint;
        managedWei: bigint;
        totalWei: bigint;
        nodes: Array<{
            address: Address;
            name: string;
            balanceWei: bigint;
            role: "governance" | "member";
        }>;
    }>;
    private requireFactory;
    private requireTreasury;
    private requireWallet;
}
export { formatDid, parseDid, schemaIdFromKey, parseEther, getContract };
