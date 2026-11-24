import { SCHEMA_KEYS } from "@peranto/sdk";
import { createHash } from "node:crypto";
import { secp256k1 } from "@noble/curves/secp256k1";
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodeFunctionData,
  formatUnits,
  getAddress,
  hexToBytes,
  http,
  keccak256,
  pad,
  toBytes,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AppError } from "./errors.ts";
import { canonicalDid, parseDid } from "./peranto.ts";

/** Fábrica y registro que usa el escritorio de CiGo en Paseo. */
const FACTORY = "0x5639B2E79C09e0412c35589F4A7FDF68Cc0A1123";
const MXNZ = "0xCE5D6D586a155Cad8f450A4c91c7b98434Ac2CeB";
const REGISTRY = "0xb321Ae1E98476752867a6191F74AeD2353c0c534";
const ATTESTER = "0x963eA758320e5273885EEF53bE99c608d5C555AB";
const ZERO = "0x0000000000000000000000000000000000000000";
const SCHEMA = SCHEMA_KEYS.Member;

const paseo = {
  id: 420420417,
  name: "Polkadot Hub TestNet",
  nativeCurrency: { name: "PAS", symbol: "PAS", decimals: 18 },
  rpcUrls: { default: { http: ["https://eth-rpc-testnet.polkadot.io/"] } },
} as const;

const factoryAbi = [
  {
    name: "createNode",
    type: "function",
    stateMutability: "payable",
    inputs: [{ type: "string" }],
    outputs: [{ type: "address" }],
  },
  {
    type: "event",
    name: "NodeCreated",
    inputs: [
      { name: "node", type: "address", indexed: true },
      { name: "creator", type: "address", indexed: true },
      { name: "name", type: "string", indexed: false },
    ],
  },
] as const;

const mxnzAbi = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

const nodeAbi = [
  {
    name: "addMember",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ type: "address" }],
    outputs: [],
  },
  {
    name: "name",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "string" }],
  },
] as const;

const attesterAbi = [
  {
    name: "isAuthorized",
    type: "function",
    stateMutability: "view",
    inputs: [{ type: "address" }, { type: "bytes32" }],
    outputs: [{ type: "bool" }],
  },
  {
    name: "stakeAndJoin",
    type: "function",
    stateMutability: "payable",
    inputs: [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }],
    outputs: [],
  },
] as const;

const revokeAbi = [
  {
    name: "revoke",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "credHash", type: "bytes32" },
      { name: "reason", type: "string" },
    ],
    outputs: [],
  },
] as const;

const statusAbi = [
  {
    name: "statusV2",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "credHash", type: "bytes32" }],
    outputs: [
      { name: "st", type: "uint8" },
      { name: "attester", type: "address" },
      { name: "schemaId", type: "bytes32" },
      { name: "subject", type: "address" },
      { name: "anchoredAt", type: "uint64" },
      { name: "validUntil", type: "uint64" },
      { name: "claimsCommitment", type: "bytes32" },
      { name: "revokeReason", type: "string" },
    ],
  },
] as const;

const anchorAbi = [
  {
    name: "anchorV2",
    type: "function",
    stateMutability: "payable",
    inputs: [
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "address" },
      { type: "uint64" },
      { type: "bytes32" },
      { type: "address" },
      { type: "uint256" },
    ],
    outputs: [],
  },
] as const;

function transport() {
  return http(paseo.rpcUrls.default.http[0], {
    timeout: 12_000,
    fetchOptions: { headers: { "user-agent": "el-irlandes" } },
  });
}

export function serviceKey(): Hex {
  const key = process.env.PERANTO_SERVICE_KEY?.trim() ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new AppError("Falta la llave de servicio para emitir");
  }
  return key as Hex;
}

export function serviceDid() {
  return `did:peranto:paseo:${getAddress(privateKeyToAccount(serviceKey()).address)}`;
}

function nodeName(name: string) {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 64) throw new AppError("El nodo necesita un nombre");
  return clean;
}

export async function prepareNode(name: string, payer: string) {
  const clean = nodeName(name);
  const who = getAddress(payer);
  const data = encodeFunctionData({ abi: factoryAbi, functionName: "createNode", args: [clean] });
  const client = createPublicClient({ chain: paseo, transport: transport() });
  let gas = 3_000_000n;
  try {
    const estimate = await client.estimateGas({ account: who, to: FACTORY, data, value: 0n });
    gas = (estimate * 12n) / 10n;
  } catch (error) {
    throw new AppError(chainMessage(error));
  }
  return { to: FACTORY, data, gas: `0x${gas.toString(16)}`, chainId: paseo.id, name: clean };
}

export async function nodeFromReceipt(hash: string) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new AppError("La transacción no tiene el formato esperado");
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const receipt = await client.waitForTransactionReceipt({ hash: hash as Hex, timeout: 40_000 });
  if (receipt.status !== "success") throw new AppError("La red rechazó el nodo");
  for (const log of receipt.logs) {
    try {
      const parsed = decodeEventLog({ abi: factoryAbi, data: log.data, topics: log.topics });
      if (parsed.eventName === "NodeCreated") {
        return { address: getAddress(parsed.args.node), name: parsed.args.name, tx: hash };
      }
    } catch {
      /* otros registros del recibo */
    }
  }
  throw new AppError("El nodo no apareció en la transacción");
}

export async function createNode(name: string) {
  const clean = nodeName(name);
  const account = privateKeyToAccount(serviceKey());
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const wallet = createWalletClient({ account, chain: paseo, transport: transport() });
  const data = encodeFunctionData({ abi: factoryAbi, functionName: "createNode", args: [clean] });
  const gasPrice = 1_000_000_000_000n + BigInt(Date.now() % 1_000_000);
  let hash: Hex;
  try {
    hash = await wallet.sendTransaction({
      to: FACTORY,
      data,
      value: 0n,
      gasPrice,
      type: "legacy",
      gas: 3_000_000n,
    });
  } catch (error) {
    throw new AppError(chainMessage(error));
  }
  const created = await nodeFromReceipt(hash);
  return { ...created, name: created.name || clean };
}

function amount(value: bigint, decimals: number, places: number) {
  const text = formatUnits(value, decimals);
  const [whole, frac = ""] = text.split(".");
  const cut = frac.slice(0, places).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
}

/** Cuenta del atestador del well-known, con saldo nativo y MXNZ. */
export async function serviceTreasury() {
  const account = privateKeyToAccount(serviceKey());
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const [native, token] = await Promise.all([
    client.getBalance({ address: account.address }),
    client.readContract({
      address: MXNZ,
      abi: mxnzAbi,
      functionName: "balanceOf",
      args: [account.address],
    }),
  ]);
  return {
    did: `did:peranto:paseo:${account.address}`,
    address: account.address,
    pas: amount(native, 18, 4),
    mxnz: amount(token, 6, 2),
  };
}

const nodeCreatedAbi = [
  {
    type: "event",
    name: "NodeCreated",
    inputs: [
      { name: "node", type: "address", indexed: true },
      { name: "creator", type: "address", indexed: true },
      { name: "name", type: "string", indexed: false },
    ],
  },
] as const;

/** Nodos que esta cuenta ya publicó en la fábrica. */
export async function discoveredNodes() {
  const account = privateKeyToAccount(serviceKey());
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const latest = await client.getBlockNumber();
  const from = latest > 2_000_000n ? latest - 2_000_000n : 0n;
  const topic0 = keccak256(toBytes("NodeCreated(address,address,string)"));
  const logs = (await client.getLogs({
    address: FACTORY,
    topics: [topic0, null, pad(account.address, { size: 32 })],
    fromBlock: from,
    toBlock: latest,
  } as never)) as unknown as { data: Hex; topics: Hex[]; transactionHash: Hex | null }[];
  return logs.flatMap((log) => {
    if (log.topics.length < 3) return [];
    const parsed = decodeEventLog({
      abi: nodeCreatedAbi,
      data: log.data,
      topics: [log.topics[0], log.topics[1], log.topics[2]] as [Hex, Hex, Hex],
    });
    const address = parsed.args.node;
    const name = String(parsed.args.name ?? "").trim();
    if (!address || !name || !log.transactionHash) return [];
    return [{ address: getAddress(address), name, tx: log.transactionHash }];
  });
}

export const SHOP_NAME = "El Irlandés";

export function shopName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) throw new AppError("El local necesita un nombre de 2 a 40 caracteres");
  if (/[\u0000-\u001f]/.test(name)) throw new AppError("El nombre tiene un carácter que no se puede mostrar");
  return name;
}

export function pageLogo(value: string) {
  const clean = value.replace(/^data:image\/jpeg;base64,/i, "").replace(/\s/g, "");
  if (!clean) return null;
  const bytes = Buffer.from(clean, "base64");
  if (bytes.length < 32 || bytes.length > 120_000) throw new AppError("El logo de la página tiene que ser un JPEG de menos de 120 KB");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new AppError("El logo de la página tiene que ser JPEG");
  return bytes.toString("base64");
}

export function credentialLogo(value: string) {
  const clean = value.replace(/^data:image\/jpeg;base64,/i, "").replace(/\s/g, "");
  if (!clean) return null;
  const bytes = Buffer.from(clean, "base64");
  if (bytes.length < 32 || bytes.length > 18_000) throw new AppError("El logo tiene que ser un JPEG pequeño");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new AppError("El logo tiene que ser JPEG");
  return bytes.toString("base64");
}

export function brandColor(value: string) {
  const color = value.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new AppError("Elige los dos colores");
  return color.toUpperCase();
}

export function buildMemberCredential(input: {
  issuerKey: Hex;
  subjectDid: string;
  fullName: string;
  phone?: string;
  nodeAddress?: string;
  nodeName?: string;
  logo?: string;
  brandInk?: string;
  brandAccent?: string;
  place?: string;
}) {
  const subject = parseDid(canonicalDid(input.subjectDid));
  if (subject.network !== "paseo") {
    throw new AppError("La credencial de lealtad se emite en did:peranto:paseo");
  }
  const issuer = privateKeyToAccount(input.issuerKey);
  const issuerDid = `did:peranto:paseo:${issuer.address}`;
  const subjectDid = `did:peranto:paseo:${subject.address}`;
  const now = new Date();
  const until = new Date(now);
  until.setUTCFullYear(until.getUTCFullYear() + 1);
  const enrolledAt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const claims: Record<string, string> = {
    id: subjectDid,
    fullName: input.fullName.trim(),
    place: input.place?.trim() || SHOP_NAME,
    status: "active",
    enrolledAt,
    channel: "cigo",
    issuedAt: now.toISOString(),
    expiresAt: until.toISOString(),
  };
  if (input.phone) claims.phone = input.phone;
  if (!claims.fullName || claims.fullName.length < 2) throw new AppError("El cliente necesita un nombre");
  if (input.nodeAddress) {
    claims.node = getAddress(input.nodeAddress);
    if (input.nodeName) claims.nodeName = input.nodeName;
  }
  if (input.logo) claims.logo = input.logo;
  if (input.brandInk && input.brandAccent) {
    claims.brandInk = input.brandInk;
    claims.brandAccent = input.brandAccent;
  }
  const payload = {
    iss: issuerDid,
    sub: subjectDid,
    iat: Math.floor(now.getTime() / 1000),
    vc: {
      "@context": ["https://www.w3.org/2018/credentials/v1"],
      type: ["VerifiableCredential", "Member"],
      issuer: issuerDid,
      issuanceDate: now.toISOString(),
      credentialSubject: claims,
      credentialSchema: { id: SCHEMA, type: "JsonSchema" },
      credentialStatus: {
        id: `${REGISTRY}#${SCHEMA}`,
        type: "PerantoCredentialStatus2026",
        chainId: paseo.id,
        contractAddress: REGISTRY,
      },
    },
  };
  const header = Buffer.from(JSON.stringify({ alg: "ES256K", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const digest = createHash("sha256").update(`${header}.${body}`).digest();
  const compact = secp256k1.sign(digest, hexToBytes(input.issuerKey)).normalizeS().toCompactRawBytes();
  const jwt = `${header}.${body}.${Buffer.from(compact).toString("base64url")}`;
  const credHash = keccak256(toBytes(jwt));
  return {
    jwt,
    credHash,
    schemaKey: SCHEMA,
    subjectDid,
    subject: subject.address,
    validUntil: Math.floor(until.getTime() / 1000),
    link: `https://peranto.app/cigo#${jwt}`,
  };
}

/** Ancla la credencial y, si hay nodo, registra al cliente. Un fallo de red no invalida el JWT. */
export async function publishCredential(
  issuerKey: Hex,
  issued: { credHash: Hex; schemaKey: string; subject: `0x${string}`; validUntil: number },
  nodeAddress?: string,
) {
  const notes: string[] = [];
  let tx = "";
  try {
    tx = await anchor(issuerKey, issued);
    notes.push("Quedó anclada en Paseo.");
  } catch (error) {
    notes.push(chainMessage(error));
  }
  if (nodeAddress) {
    try {
      await addMember(issuerKey, nodeAddress, issued.subject);
      notes.push("También quedó en el nodo.");
    } catch (error) {
      notes.push(chainMessage(error));
    }
  }
  return { tx, note: notes.join(" ") };
}

async function anchor(
  issuerKey: Hex,
  issued: { credHash: Hex; schemaKey: string; subject: `0x${string}`; validUntil: number },
) {
  const account = privateKeyToAccount(issuerKey);
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const wallet = createWalletClient({ account, chain: paseo, transport: transport() });
  const gasPrice = 1_000_000_000_000n + BigInt(Date.now() % 1_000_000);
  const schema = keccak256(toBytes(issued.schemaKey));
  const authorized = await client.readContract({
    address: ATTESTER,
    abi: attesterAbi,
    functionName: "isAuthorized",
    args: [account.address, schema],
  });
  if (!authorized) {
    const join = await wallet.sendTransaction({
      to: ATTESTER,
      data: encodeFunctionData({
        abi: attesterAbi,
        functionName: "stakeAndJoin",
        args: [schema, ZERO, 0n],
      }),
      gasPrice,
      type: "legacy",
      gas: 400_000n,
    });
    const joined = await client.waitForTransactionReceipt({ hash: join, timeout: 40_000 });
    if (joined.status !== "success") throw new AppError("No pude autorizar al emisor");
  }
  const hash = await wallet.sendTransaction({
    to: REGISTRY,
    data: encodeFunctionData({
      abi: anchorAbi,
      functionName: "anchorV2",
      args: [issued.credHash, schema, issued.subject, BigInt(issued.validUntil), issued.credHash, ZERO, 0n],
    }),
    gasPrice,
    type: "legacy",
    gas: 500_000n,
  });
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 40_000 });
  if (receipt.status !== "success") throw new AppError("La red rechazó el anclaje");
  return hash;
}

async function addMember(issuerKey: Hex, nodeAddress: string, subject: `0x${string}`) {
  const account = privateKeyToAccount(issuerKey);
  const wallet = createWalletClient({ account, chain: paseo, transport: transport() });
  const gasPrice = 1_000_000_000_000n + BigInt(Date.now() % 1_000_000);
  const hash = await wallet.sendTransaction({
    to: getAddress(nodeAddress),
    data: encodeFunctionData({ abi: nodeAbi, functionName: "addMember", args: [subject] }),
    gasPrice,
    type: "legacy",
    gas: 400_000n,
  });
  const client = createPublicClient({ chain: paseo, transport: transport() });
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 40_000 });
  if (receipt.status !== "success") throw new AppError("El nodo no registró al cliente");
}

/** Revoca en el registro de Paseo. Si la red no la tiene, el puesto igual deja de aceptarla. */
export async function revokeOnChain(issuerKey: Hex, credHash: Hex, reason: string) {
  const account = privateKeyToAccount(issuerKey);
  const client = createPublicClient({ chain: paseo, transport: transport() });
  try {
    const row = await client.readContract({
      address: REGISTRY,
      abi: statusAbi,
      functionName: "statusV2",
      args: [credHash],
    });
    const status = Number(row[0]);
    if (status === 2) return { tx: "", note: "En la red ya estaba revocada." };
    if (status !== 1) return { tx: "", note: "En la red no estaba anclada. El puesto ya no la acepta." };
    if (getAddress(row[1]) !== getAddress(account.address)) {
      return { tx: "", note: "En la red la atestiguó otra llave. El puesto ya no la acepta." };
    }
    const wallet = createWalletClient({ account, chain: paseo, transport: transport() });
    const gasPrice = 1_000_000_000_000n + BigInt(Date.now() % 1_000_000);
    const hash = await wallet.sendTransaction({
      to: REGISTRY,
      data: encodeFunctionData({ abi: revokeAbi, functionName: "revoke", args: [credHash, reason] }),
      gasPrice,
      type: "legacy",
      gas: 300_000n,
    });
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 40_000 });
    if (receipt.status !== "success") return { tx: "", note: "La red no completó la revocación. El puesto ya no la acepta." };
    return { tx: hash, note: "Quedó revocada en Paseo." };
  } catch (error) {
    return { tx: "", note: chainMessage(error) };
  }
}

export async function readNodeName(address: string) {
  const client = createPublicClient({ chain: paseo, transport: transport() });
  return client.readContract({
    address: getAddress(address),
    abi: nodeAbi,
    functionName: "name",
  });
}

function chainMessage(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  if (/insufficient funds/i.test(text)) return "El atestador no tiene PAS suficiente.";
  if (/RPC Request failed|fetch failed|timeout|ETIMEDOUT/i.test(text)) {
    return "La credencial está firmada. La red no respondió para anclarla.";
  }
  const first = text.split("\n").map((line) => line.trim()).find(Boolean) ?? "La red no completó la operación";
  return first.slice(0, 240);
}
