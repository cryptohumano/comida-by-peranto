import assert from "node:assert/strict";
import test from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  altaLink,
  enrollMessage,
  parseIdentityQr,
  parseShareQr,
  recoverEnroll,
  recoverShare,
  retoLink,
  shareMessage,
} from "./cigo.ts";

test("los enlaces de CiGo llevan el reto de 16 bytes", () => {
  const hex = "ab".repeat(16);
  assert.equal(
    retoLink(hex, "Puerta"),
    "aura://cigo/reto?c=abababababababababababababababab&place=Puerta",
  );
  assert.equal(
    altaLink(hex),
    "aura://cigo/alta?schema=peranto%3AMember%3Av1&c=abababababababababababababababab",
  );
});

test("la respuesta cigo:ok recupera al titular", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const credHash = `0x${"ab".repeat(32)}`;
  const challenge = "cd".repeat(16);
  const signature = await account.signMessage({ message: shareMessage(challenge, credHash) });
  const parsed = parseShareQr(`cigo:ok:${credHash.slice(2)}:${signature.slice(2)}:fullName~Ana%20Lopez`);
  assert.ok(parsed);
  assert.equal(parsed.name, "Ana Lopez");
  const signer = await recoverShare(challenge, parsed.credHash, parsed.signature);
  assert.equal(signer.toLowerCase(), account.address.toLowerCase());
  assert.equal(parseShareQr("cigo:ok:corto"), null);
});

test("la respuesta cigo:id recupera el DID", async () => {
  const account = privateKeyToAccount(generatePrivateKey());
  const challenge = "ef".repeat(16);
  const signature = await account.signMessage({
    message: enrollMessage(challenge, account.address),
  });
  const parsed = parseIdentityQr(`cigo:id:${account.address.slice(2).toLowerCase()}:${signature.slice(2)}`);
  assert.ok(parsed);
  const signer = await recoverEnroll(challenge, parsed.address, parsed.signature);
  assert.equal(signer.toLowerCase(), account.address.toLowerCase());
});
