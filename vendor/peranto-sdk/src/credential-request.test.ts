import assert from "node:assert/strict";
import test from "node:test";
import { getAddress } from "viem";
import {
  JOIN_REQUEST_TYPE,
  CREDENTIAL_REQUEST_TYPE,
  buildJoinRequest,
  parseOffchainRequest,
} from "./credential-request";
import { SCHEMA_KEYS } from "./schemas";

const disco = {
  name: "EcosystemLab",
  address: "0x00000000000000000000000000000000000000aa" as const,
};
const subject = {
  did: "did:peranto:paseo:0x00000000000000000000000000000000000000bb",
  address: "0x00000000000000000000000000000000000000bb" as const,
};

test("buildJoinRequest + parse round-trip", () => {
  const body = buildJoinRequest({ disco, subject, note: "hola" });
  const parsed = parseOffchainRequest(JSON.stringify(body));
  assert.equal(parsed.type, JOIN_REQUEST_TYPE);
  assert.equal(parsed.schemaKey, SCHEMA_KEYS.Member);
  assert.equal(parsed.subjectAddress, getAddress(subject.address));
  assert.equal(parsed.disco?.address, getAddress(disco.address));
  assert.equal(parsed.note, "hola");
});

test("parseOffchainRequest accepts credentialRequest with claimsHint", () => {
  const raw = JSON.stringify({
    type: CREDENTIAL_REQUEST_TYPE,
    schemaKey: SCHEMA_KEYS.Member,
    subject: { address: subject.address, did: subject.did, name: "@bob" },
    disco: { name: disco.name, address: disco.address },
    claimsHint: { fullName: "Bob", status: "active" },
    note: "quiero unirme",
  });
  const parsed = parseOffchainRequest(raw);
  assert.equal(parsed.type, CREDENTIAL_REQUEST_TYPE);
  assert.equal(parsed.subjectName, "@bob");
  assert.equal(parsed.claims.fullName, "Bob");
  assert.equal(parsed.note, "quiero unirme");
});

test("joinRequest without schemaKey defaults to Member", () => {
  const parsed = parseOffchainRequest(
    JSON.stringify({
      type: JOIN_REQUEST_TYPE,
      subject: { address: subject.address },
      disco: { address: disco.address },
    })
  );
  assert.equal(parsed.schemaKey, SCHEMA_KEYS.Member);
});

test("parseOffchainRequest rejects invalid JSON and missing subject", () => {
  assert.throws(() => parseOffchainRequest("{"), /JSON inválido/);
  assert.throws(
    () =>
      parseOffchainRequest(
        JSON.stringify({ type: JOIN_REQUEST_TYPE, schemaKey: SCHEMA_KEYS.Member })
      ),
    /Subject sin address/
  );
});
