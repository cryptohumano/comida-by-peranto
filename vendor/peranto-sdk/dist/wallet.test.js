"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = require("node:test");
const strict_1 = __importDefault(require("node:assert/strict"));
const wallet_1 = require("./wallet");
(0, node_test_1.describe)("multi-key wallet", () => {
    (0, node_test_1.it)("derives evm + sr25519 + ed25519 from one mnemonic", async () => {
        const id = await (0, wallet_1.createMultiKeyIdentity)("hardhat");
        strict_1.default.equal(id.mnemonic.split(" ").length, 12);
        strict_1.default.match(id.evm.address, /^0x[a-fA-F0-9]{40}$/);
        strict_1.default.match(id.evm.did, /^did:peranto:hardhat:0x/);
        strict_1.default.ok(id.substrate.sr25519Address.startsWith("5"));
        strict_1.default.ok(id.substrate.ed25519Address.startsWith("5"));
        strict_1.default.equal(id.evmMappedAccountId32.length, 66);
        strict_1.default.equal(id.evmMappedAccountId32, (0, wallet_1.ethAddressToAccountId32)(id.evm.address));
    });
    (0, node_test_1.it)("signs and verifies secp256k1 + sr25519", async () => {
        const id = await (0, wallet_1.createMultiKeyIdentity)("paseo");
        const msg = "aura-pvm-substrate-test";
        const evmSig = await (0, wallet_1.signPayload)({
            scheme: "secp256k1",
            message: msg,
            evmPrivateKey: id.evm.privateKey,
        });
        strict_1.default.equal(evmSig.recoveredAddress?.toLowerCase(), id.evm.address.toLowerCase());
        const evmOk = await (0, wallet_1.verifyPayload)({
            scheme: "secp256k1",
            message: msg,
            signature: evmSig.signature,
            addressOrPublicKey: id.evm.address,
        });
        strict_1.default.equal(evmOk.valid, true);
        const srSig = await (0, wallet_1.signPayload)({
            scheme: "sr25519",
            message: msg,
            mnemonic: id.mnemonic,
        });
        const srOk = await (0, wallet_1.verifyPayload)({
            scheme: "sr25519",
            message: msg,
            signature: srSig.signature,
            addressOrPublicKey: id.substrate.sr25519Address,
        });
        strict_1.default.equal(srOk.valid, true);
        const edSig = await (0, wallet_1.signPayload)({
            scheme: "ed25519",
            message: msg,
            encoding: "hex",
            mnemonic: id.mnemonic,
        });
        // hex message of utf8 — use utf8 for ed too
        void edSig;
        const edSig2 = await (0, wallet_1.signPayload)({
            scheme: "ed25519",
            message: msg,
            mnemonic: id.mnemonic,
        });
        const edOk = await (0, wallet_1.verifyPayload)({
            scheme: "ed25519",
            message: msg,
            signature: edSig2.signature,
            addressOrPublicKey: id.substrate.ed25519Address,
        });
        strict_1.default.equal(edOk.valid, true);
    });
});
