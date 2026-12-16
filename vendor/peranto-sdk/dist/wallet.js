"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KEY_AGREEMENT_URI_SUFFIX = exports.ETH_PATH_ASSERTION = exports.ETH_PATH_AUTHENTICATION = exports.ETH_PATH_CONTROLLER = void 0;
exports.ensureCryptoReady = ensureCryptoReady;
exports.ethAddressToAccountId32 = ethAddressToAccountId32;
exports.derivePurposeKeys = derivePurposeKeys;
exports.createMultiKeyIdentity = createMultiKeyIdentity;
exports.importMultiKeyFromMnemonic = importMultiKeyFromMnemonic;
exports.importEvmOnlyIdentity = importEvmOnlyIdentity;
exports.createEvmOnlyIdentity = createEvmOnlyIdentity;
exports.signPayload = signPayload;
exports.signSubstrateExtrinsicPayload = signSubstrateExtrinsicPayload;
exports.verifyPayload = verifyPayload;
const util_crypto_1 = require("@polkadot/util-crypto");
const keyring_1 = require("@polkadot/keyring");
const util_1 = require("@polkadot/util");
const ed25519_1 = require("@noble/curves/ed25519");
const bip32_1 = require("@scure/bip32");
const bip39_1 = require("@scure/bip39");
const viem_1 = require("viem");
const accounts_1 = require("viem/accounts");
const did_1 = require("./did");
/** BIP44 ETH — controller / DID id / gas (method v0.2.1). */
exports.ETH_PATH_CONTROLLER = "m/44'/60'/0'/0/0";
/** BIP44 ETH — authentication (login / SIWE). */
exports.ETH_PATH_AUTHENTICATION = "m/44'/60'/0'/0/1";
/** BIP44 ETH — assertionMethod (JWT-VC ES256K). */
exports.ETH_PATH_ASSERTION = "m/44'/60'/0'/0/2";
/** Substrate hard URI — Ed25519 seed → X25519 keyAgreement. */
exports.KEY_AGREEMENT_URI_SUFFIX = "//did//keyAgreement//0";
const ETH_PATH = exports.ETH_PATH_CONTROLLER;
function bytesToBase64Url(bytes) {
    let bin = "";
    for (const b of bytes)
        bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
let ready = null;
function ensureCryptoReady() {
    if (!ready)
        ready = (0, util_crypto_1.cryptoWaitReady)();
    return ready;
}
/** H160 → AccountId32 con padding `0xee` (eth-mapped accounts). */
function ethAddressToAccountId32(address) {
    const body = address.toLowerCase().replace(/^0x/, "");
    if (body.length !== 40) {
        throw new Error(`Invalid eth address: ${address}`);
    }
    return `0x${body}${"ee".repeat(12)}`;
}
function evmPrivateKeyFromMnemonic(mnemonic, path = ETH_PATH) {
    const seed = (0, bip39_1.mnemonicToSeedSync)(mnemonic);
    const child = bip32_1.HDKey.fromMasterSeed(seed).derive(path);
    if (!child.privateKey) {
        throw new Error(`No se pudo derivar clave EVM del mnemonic (${path})`);
    }
    return (0, util_1.u8aToHex)(child.privateKey);
}
function purposeSecpFromMnemonic(mnemonic, path, fragment) {
    const privateKey = evmPrivateKeyFromMnemonic(mnemonic, path);
    const account = (0, accounts_1.privateKeyToAccount)(privateKey);
    return { path, privateKey, address: account.address, fragment };
}
/**
 * Derive purpose keys from BIP39 mnemonic (hard paths, method v0.2.1).
 * - secp256k1: BIP44 `m/44'/60'/0'/0/{0,1,2}`
 * - keyAgreement: `{mnemonic}//did//keyAgreement//0` → Ed25519 → X25519
 */
async function derivePurposeKeys(mnemonic, _network = "hardhat") {
    await ensureCryptoReady();
    const trimmed = mnemonic.trim().replace(/\s+/g, " ");
    if (!(0, util_crypto_1.mnemonicValidate)(trimmed)) {
        throw new Error("Mnemonic BIP39 inválido");
    }
    const controller = purposeSecpFromMnemonic(trimmed, exports.ETH_PATH_CONTROLLER, "controller");
    const authentication = purposeSecpFromMnemonic(trimmed, exports.ETH_PATH_AUTHENTICATION, "key-authentication");
    const assertion = purposeSecpFromMnemonic(trimmed, exports.ETH_PATH_ASSERTION, "key-assertion");
    const ed = new keyring_1.Keyring({ type: "ed25519", ss58Format: 42 }).addFromUri(`${trimmed}${exports.KEY_AGREEMENT_URI_SUFFIX}`);
    const x25519 = (0, ed25519_1.edwardsToMontgomeryPub)(ed.publicKey);
    const x25519PublicKey = (0, util_1.u8aToHex)(x25519);
    return {
        controller,
        authentication,
        assertion,
        keyAgreement: {
            uriSuffix: exports.KEY_AGREEMENT_URI_SUFFIX,
            ed25519PublicKey: (0, util_1.u8aToHex)(ed.publicKey),
            x25519PublicKey,
            publicKeyJwk: {
                kty: "OKP",
                crv: "X25519",
                x: bytesToBase64Url(x25519),
            },
            fragment: "key-agreement",
        },
    };
}
function deriveFromMnemonic(mnemonic, network) {
    const trimmed = mnemonic.trim().replace(/\s+/g, " ");
    if (!(0, util_crypto_1.mnemonicValidate)(trimmed)) {
        throw new Error("Mnemonic BIP39 inválido");
    }
    const privateKey = evmPrivateKeyFromMnemonic(trimmed);
    const account = (0, accounts_1.privateKeyToAccount)(privateKey);
    const sr = new keyring_1.Keyring({ type: "sr25519", ss58Format: 42 }).addFromUri(trimmed);
    const ed = new keyring_1.Keyring({ type: "ed25519", ss58Format: 42 }).addFromUri(trimmed);
    return {
        mnemonic: trimmed,
        evm: {
            privateKey,
            address: account.address,
            did: (0, did_1.formatDid)(network, account.address),
        },
        substrate: {
            sr25519Address: sr.address,
            ed25519Address: ed.address,
            sr25519PublicKey: (0, util_1.u8aToHex)(sr.publicKey),
            ed25519PublicKey: (0, util_1.u8aToHex)(ed.publicKey),
        },
        evmMappedAccountId32: ethAddressToAccountId32(account.address),
    };
}
async function createMultiKeyIdentity(network = "hardhat", words = 12) {
    await ensureCryptoReady();
    return deriveFromMnemonic((0, util_crypto_1.mnemonicGenerate)(words), network);
}
async function importMultiKeyFromMnemonic(mnemonic, network = "hardhat") {
    await ensureCryptoReady();
    return deriveFromMnemonic(mnemonic, network);
}
/** Solo EVM (importación de clave suelta). Sin Substrate hasta vincular mnemonic. */
function importEvmOnlyIdentity(privateKey, network = "hardhat") {
    const key = (privateKey.startsWith("0x")
        ? privateKey
        : `0x${privateKey}`);
    const account = (0, accounts_1.privateKeyToAccount)(key);
    return {
        evm: {
            privateKey: key,
            address: account.address,
            did: (0, did_1.formatDid)(network, account.address),
        },
        evmMappedAccountId32: ethAddressToAccountId32(account.address),
    };
}
function createEvmOnlyIdentity(network = "hardhat") {
    return importEvmOnlyIdentity((0, accounts_1.generatePrivateKey)(), network);
}
function toBytes(message, encoding) {
    if (encoding === "hex") {
        const h = message.startsWith("0x") ? message : `0x${message}`;
        return (0, util_1.hexToU8a)(h);
    }
    return new TextEncoder().encode(message);
}
/**
 * Firma multi-cadena:
 * - secp256k1 → EIP-191 personal_sign (EVM + PVM vía eth-rpc)
 * - sr25519 / ed25519 → firma raw Substrate
 */
async function signPayload(params) {
    const encoding = params.encoding ?? "utf8";
    const bytes = toBytes(params.message, encoding);
    if (params.scheme === "secp256k1") {
        if (!params.evmPrivateKey)
            throw new Error("evmPrivateKey requerido");
        const account = (0, accounts_1.privateKeyToAccount)(params.evmPrivateKey);
        const message = encoding === "utf8"
            ? params.message
            : { raw: bytes };
        const signature = await (0, accounts_1.signMessage)({
            privateKey: params.evmPrivateKey,
            message: message,
        });
        const recovered = await (0, viem_1.recoverMessageAddress)({
            message: message,
            signature,
        });
        return {
            scheme: "secp256k1",
            messageEncoding: encoding,
            message: params.message,
            signature,
            address: account.address,
            recoveredAddress: recovered,
        };
    }
    await ensureCryptoReady();
    if (!params.mnemonic)
        throw new Error("mnemonic requerido para Substrate");
    const pair = new keyring_1.Keyring({
        type: params.scheme,
        ss58Format: 42,
    }).addFromUri(params.mnemonic.trim());
    const signature = (0, util_1.u8aToHex)(pair.sign(bytes));
    return {
        scheme: params.scheme,
        messageEncoding: encoding,
        message: params.message,
        signature,
        address: pair.address,
        publicKey: (0, util_1.u8aToHex)(pair.publicKey),
    };
}
/** Firma payload hex de un extrinsic Substrate (txwrapper / dApp construye bytes). */
async function signSubstrateExtrinsicPayload(params) {
    return signPayload({
        scheme: params.scheme,
        message: params.payloadHex,
        encoding: "hex",
        mnemonic: params.mnemonic,
    });
}
async function verifyPayload(params) {
    const encoding = params.encoding ?? "utf8";
    const bytes = toBytes(params.message, encoding);
    if (params.scheme === "secp256k1") {
        try {
            const message = encoding === "utf8"
                ? params.message
                : { raw: bytes };
            const recovered = await (0, viem_1.recoverMessageAddress)({
                message: message,
                signature: params.signature,
            });
            return {
                valid: recovered.toLowerCase() === params.addressOrPublicKey.toLowerCase(),
            };
        }
        catch {
            return { valid: false };
        }
    }
    await ensureCryptoReady();
    const kr = new keyring_1.Keyring({ type: params.scheme, ss58Format: 42 });
    const publicKey = params.addressOrPublicKey.startsWith("0x")
        ? (0, util_1.hexToU8a)(params.addressOrPublicKey)
        : kr.decodeAddress(params.addressOrPublicKey);
    const ss58 = params.addressOrPublicKey.startsWith("0x")
        ? kr.encodeAddress(publicKey)
        : params.addressOrPublicKey;
    const pair = kr.addFromAddress(ss58);
    return {
        valid: pair.verify(bytes, (0, util_1.hexToU8a)(params.signature), publicKey),
    };
}
